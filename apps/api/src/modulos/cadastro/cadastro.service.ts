import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  EmpresaEntrada,
  type GrupoEntrada,
  type JobRecalcularMetricas,
  type JobRecalcularSaude,
  type ResultadoImportacao,
  type ResultadoSyncContatos,
  type ResultadoSyncGrupos,
  type SyncContatosChatwoot,
  type SyncGruposChatwoot,
  UsuarioEntrada,
  type UsuarioLote,
  confirmacaoConfere,
  normalizarNome,
  normalizarTelefone,
} from '@saude/contracts';
import { type Banco, type ParMetrica, SEM_VINCULO } from '@saude/db';
import { diaLocal } from '@saude/score-engine';
import type { Queue } from 'bullmq';
import { sql } from 'kysely';
import { z } from 'zod';
import { CONFIG, type Config } from '../../config/config';
import { BANCO, FILA_METRICAS, FILA_SAUDE } from '../../infra/infra.module';
import { COLUNAS_EMPRESAS, COLUNAS_USUARIOS, lerAtivo, lerCsv, mapearColunas } from './csv';

const LIMITE_LISTA = 500;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function novoResultado(simular: boolean): ResultadoImportacao {
  return {
    simulado: simular,
    criados: 0,
    atualizados: 0,
    ignorados: 0,
    empresas_criadas: 0,
    erros: [],
    total_erros: 0,
    avisos: [],
    total_avisos: 0,
    amostra: [],
  };
}
function erro(res: ResultadoImportacao, linha: number, texto: string) {
  res.total_erros++;
  if (res.erros.length < LIMITE_LISTA) res.erros.push({ linha, erro: texto });
}
function aviso(res: ResultadoImportacao, linha: number, texto: string) {
  res.total_avisos++;
  if (res.avisos.length < LIMITE_LISTA) res.avisos.push({ linha, aviso: texto });
}

function conflito(e: unknown): never {
  const err = e as { code?: string; constraint?: string };
  if (err.code === '23505') {
    const campo = err.constraint?.replace(/^(empresas|usuarios)_|_key$/g, '') ?? 'campo';
    throw new ConflictException({
      erro: 'duplicado',
      campo,
      mensagem: `Já existe um cadastro com esse ${campo}.`,
    });
  }
  throw e;
}

/** Acha a empresa cujo nome aparece dentro do texto (ex.: nome do grupo "Alfa Pay | Suporte"). O nome mais longo vence. */
export function empresaPorNomeContido(
  texto: string,
  empresas: { id: string; nome: string }[],
): string | null {
  const alvo = ` ${normalizarNome(texto)} `;
  let melhor: { id: string; tam: number } | null = null;
  for (const e of empresas) {
    const n = normalizarNome(e.nome);
    if (n.length < 4) continue;
    if (alvo.includes(` ${n} `) && (!melhor || n.length > melhor.tam)) melhor = { id: e.id, tam: n.length };
  }
  return melhor?.id ?? null;
}

@Injectable()
export class CadastroService {
  private readonly log = new Logger(CadastroService.name);

  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(FILA_METRICAS) private readonly filaMetricas: Queue<JobRecalcularMetricas>,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
  ) {}

  // ---------- Exclusão ----------

  /**
   * Exclui o usuário. O histórico bruto fica: mensagens, atendimentos e tickets dele passam a "sem vínculo"
   * na mesma empresa (continuam contando para a empresa). Some o score individual e os ajustes manuais dele.
   */
  async excluirUsuario(id: string, confirmacao: string, por: string) {
    const u = await this.db
      .selectFrom('usuarios')
      .select(['id', 'nome', 'empresa_id'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!u) throw new NotFoundException({ erro: 'usuario_nao_encontrado' });
    if (!confirmacaoConfere(confirmacao, u.nome)) {
      throw new BadRequestException({
        erro: 'confirmacao_nao_confere',
        mensagem: `Digite o nome exatamente como está: ${u.nome}`,
      });
    }
    const dias = await this.db.transaction().execute(async (trx) => {
      const d = await trx.selectFrom('metricas_diarias').select('dia').where('usuario_id', '=', id).execute();
      await trx.updateTable('mensagens').set({ usuario_id: null }).where('usuario_id', '=', id).execute();
      await trx.updateTable('atendimentos').set({ usuario_id: null }).where('usuario_id', '=', id).execute();
      await trx.updateTable('tickets').set({ usuario_id: null }).where('usuario_id', '=', id).execute();
      await trx.updateTable('atritos').set({ usuario_id: null }).where('usuario_id', '=', id).execute();
      await trx.updateTable('notas').set({ usuario_id: null }).where('usuario_id', '=', id).execute();
      await trx.deleteFrom('ajustes_manuais').where('usuario_id', '=', id).execute();
      await trx.deleteFrom('metricas_diarias').where('usuario_id', '=', id).execute();
      await trx
        .deleteFrom('saude_atual')
        .where('entidade_tipo', '=', 'usuario')
        .where('entidade_id', '=', id)
        .execute();
      await trx
        .deleteFrom('saude_snapshots')
        .where('entidade_tipo', '=', 'usuario')
        .where('entidade_id', '=', id)
        .execute();
      await trx.deleteFrom('usuarios').where('id', '=', id).execute();
      return d.map((x) => x.dia);
    });
    if (dias.length) {
      await this.filaMetricas.add('recalcular', {
        pares: dias.map((dia) => ({ empresa_id: u.empresa_id, usuario_id: SEM_VINCULO, dia })),
      });
    } else {
      await this.filaSaude.add('recalcular', { usuarios: [], empresas: [u.empresa_id] });
    }
    this.log.warn(`usuário ${u.id} (${u.nome}) excluído por ${por}`);
    return { ok: true, empresa_id: u.empresa_id };
  }

  /**
   * Junta dois cadastros da mesma pessoa (ex.: mesmo celular com e sem o 9º dígito). Fica o `manter`;
   * o histórico do `remover` (mensagens, atendimentos, tickets, atritos, notas, ajustes) passa para ele,
   * e os campos que faltam no `manter` são completados com os do `remover`.
   */
  async mesclarUsuarios(manterId: string, removerId: string, por: string) {
    if (manterId === removerId) throw new BadRequestException({ erro: 'mesmo_usuario' });
    const [m, r] = await Promise.all(
      [manterId, removerId].map((id) =>
        this.db.selectFrom('usuarios').selectAll().where('id', '=', id).executeTakeFirst(),
      ),
    );
    if (!m || !r) throw new NotFoundException({ erro: 'usuario_nao_encontrado' });
    if (m.empresa_id !== r.empresa_id) {
      throw new BadRequestException({
        erro: 'empresas_diferentes',
        mensagem: 'Os dois cadastros estão em empresas diferentes: edite ou exclua um deles.',
      });
    }
    const dias = await this.db.transaction().execute(async (trx) => {
      const d = await trx
        .selectFrom('metricas_diarias')
        .select('dia')
        .where('usuario_id', '=', r.id)
        .execute();
      for (const t of [
        'mensagens',
        'atendimentos',
        'tickets',
        'atritos',
        'notas',
        'ajustes_manuais',
      ] as const) {
        await trx.updateTable(t).set({ usuario_id: m.id }).where('usuario_id', '=', r.id).execute();
      }
      await trx.deleteFrom('metricas_diarias').where('usuario_id', '=', r.id).execute();
      await trx
        .deleteFrom('saude_atual')
        .where('entidade_tipo', '=', 'usuario')
        .where('entidade_id', '=', r.id)
        .execute();
      await trx
        .deleteFrom('saude_snapshots')
        .where('entidade_tipo', '=', 'usuario')
        .where('entidade_id', '=', r.id)
        .execute();
      await trx.deleteFrom('usuarios').where('id', '=', r.id).execute();
      await trx
        .updateTable('usuarios')
        .set({
          email: m.email ?? r.email,
          area: m.area ?? r.area,
          chatwoot_contact_id: m.chatwoot_contact_id ?? r.chatwoot_contact_id,
          jira_account_id: m.jira_account_id ?? r.jira_account_id,
          telefone: m.telefone ?? r.telefone,
          ativo: m.ativo || r.ativo,
          atualizado_em: new Date(),
        })
        .where('id', '=', m.id)
        .execute();
      return d.map((x) => x.dia);
    });
    if (dias.length) {
      await this.filaMetricas.add('recalcular', {
        pares: dias.map((dia) => ({ empresa_id: m.empresa_id, usuario_id: m.id, dia })),
      });
    } else {
      await this.filaSaude.add('recalcular', { usuarios: [m.id], empresas: [m.empresa_id] });
    }
    this.log.warn(`usuário ${r.id} mesclado em ${m.id} por ${por}`);
    return { ok: true, usuario_id: m.id };
  }

  /**
   * Exclui a empresa e os usuários dela. Mensagens, atendimentos e tickets ficam no banco sem empresa;
   * grupos voltam para "pendentes"; atritos, notas, ajustes, métricas e histórico de score são apagados.
   * Para só tirar do painel mantendo o histórico, prefira inativar.
   */
  async excluirEmpresa(id: string, confirmacao: string, por: string) {
    const e = await this.db
      .selectFrom('empresas')
      .select(['id', 'nome'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!e) throw new NotFoundException({ erro: 'empresa_nao_encontrada' });
    if (!confirmacaoConfere(confirmacao, e.nome)) {
      throw new BadRequestException({
        erro: 'confirmacao_nao_confere',
        mensagem: `Digite o nome exatamente como está: ${e.nome}`,
      });
    }
    const r = await this.db.transaction().execute(async (trx) => {
      const usuarios = (
        await trx.selectFrom('usuarios').select('id').where('empresa_id', '=', id).execute()
      ).map((u) => u.id);
      await trx
        .updateTable('mensagens')
        .set({ empresa_id: null, usuario_id: null })
        .where('empresa_id', '=', id)
        .execute();
      await trx
        .updateTable('atendimentos')
        .set({ empresa_id: null, usuario_id: null })
        .where('empresa_id', '=', id)
        .execute();
      await trx
        .updateTable('tickets')
        .set({ empresa_id: null, usuario_id: null })
        .where('empresa_id', '=', id)
        .execute();
      await trx.updateTable('grupos').set({ empresa_id: null }).where('empresa_id', '=', id).execute();
      await trx.updateTable('sugestoes').set({ empresa_id: null }).where('empresa_id', '=', id).execute();
      await trx.deleteFrom('atritos').where('empresa_id', '=', id).execute();
      await trx.deleteFrom('ajustes_manuais').where('empresa_id', '=', id).execute();
      await trx.deleteFrom('notas').where('empresa_id', '=', id).execute();
      await trx.deleteFrom('metricas_diarias').where('empresa_id', '=', id).execute();
      const ids = [id, ...usuarios];
      await trx.deleteFrom('saude_atual').where('entidade_id', 'in', ids).execute();
      await trx.deleteFrom('saude_snapshots').where('entidade_id', 'in', ids).execute();
      if (usuarios.length) await trx.deleteFrom('usuarios').where('empresa_id', '=', id).execute();
      await trx.deleteFrom('empresas').where('id', '=', id).execute();
      return { usuarios_excluidos: usuarios.length };
    });
    this.log.warn(`empresa ${e.id} (${e.nome}) excluída por ${por}, com ${r.usuarios_excluidos} usuários`);
    return { ok: true, ...r };
  }

  // ---------- Empresas ----------

  listarEmpresas(busca?: string, incluirInativas = false) {
    return this.db
      .selectFrom('empresas as e')
      .select([
        'e.id',
        'e.customer_id',
        'e.nome',
        'e.cnpj',
        'e.responsavel',
        'e.jira_organizacao',
        'e.ativo',
        (eb) =>
          eb
            .selectFrom('usuarios as u')
            .select(sql<number>`count(*)::int`.as('n'))
            .whereRef('u.empresa_id', '=', 'e.id')
            .as('usuarios'),
        (eb) =>
          eb
            .selectFrom('grupos as g')
            .select(sql<number>`count(*)::int`.as('n'))
            .whereRef('g.empresa_id', '=', 'e.id')
            .as('grupos'),
      ])
      .$if(!incluirInativas, (q) => q.where('e.ativo', '=', true))
      .$if(!!busca, (q) =>
        q.where((eb) =>
          eb.or([
            eb('e.nome', 'ilike', `%${busca}%`),
            eb('e.customer_id', '=', busca as string),
            eb('e.cnpj', 'ilike', `%${busca}%`),
          ]),
        ),
      )
      .orderBy('e.nome')
      .limit(1000)
      .execute();
  }

  async criarEmpresa(e: EmpresaEntrada) {
    try {
      return await this.db.insertInto('empresas').values(e).returning('id').executeTakeFirstOrThrow();
    } catch (err) {
      conflito(err);
    }
  }

  async atualizarEmpresa(id: string, e: EmpresaEntrada) {
    try {
      const r = await this.db
        .updateTable('empresas')
        .set({ ...e, atualizado_em: new Date() })
        .where('id', '=', id)
        .returning('id')
        .executeTakeFirst();
      if (!r) throw new NotFoundException({ erro: 'empresa_nao_encontrada' });
      return r;
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      conflito(err);
    }
  }

  // ---------- Usuários ----------

  listarUsuarios(f: { empresa_id?: string; busca?: string; sem_chatwoot?: boolean }) {
    return this.db
      .selectFrom('usuarios as u')
      .innerJoin('empresas as e', 'e.id', 'u.empresa_id')
      .select([
        'u.id',
        'u.empresa_id',
        'e.nome as empresa_nome',
        'u.nome',
        'u.area',
        'u.telefone',
        'u.email',
        'u.jira_account_id',
        'u.chatwoot_contact_id',
        'u.ativo',
        'u.interno',
      ])
      .$if(!!f.empresa_id, (q) => q.where('u.empresa_id', '=', f.empresa_id as string))
      .$if(!!f.sem_chatwoot, (q) => q.where('u.chatwoot_contact_id', 'is', null))
      .$if(!!f.busca, (q) =>
        q.where((eb) =>
          eb.or([
            eb('u.nome', 'ilike', `%${f.busca}%`),
            eb('u.telefone', 'like', `%${(f.busca ?? '').replace(/\D/g, '') || '§'}%`),
            eb('u.email', 'ilike', `%${f.busca}%`),
          ]),
        ),
      )
      .orderBy('e.nome')
      .orderBy('u.nome')
      .limit(2000)
      .execute();
  }

  async criarUsuario(u: UsuarioEntrada) {
    try {
      const r = await this.db.insertInto('usuarios').values(u).returning('id').executeTakeFirstOrThrow();
      if (u.telefone) await this.revincularMensagens([u.telefone]);
      return r;
    } catch (err) {
      conflito(err);
    }
  }

  async atualizarUsuario(id: string, u: UsuarioEntrada) {
    try {
      const r = await this.db
        .updateTable('usuarios')
        .set({ ...u, atualizado_em: new Date() })
        .where('id', '=', id)
        .returning('id')
        .executeTakeFirst();
      if (!r) throw new NotFoundException({ erro: 'usuario_nao_encontrado' });
      if (u.telefone) await this.revincularMensagens([u.telefone]);
      return r;
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      conflito(err);
    }
  }

  /**
   * Mensagens que chegaram antes do cadastro ficaram "sem vínculo". Ao cadastrar o telefone,
   * elas passam para o usuário certo e as métricas dos dias afetados são recalculadas.
   */
  async revincularMensagens(telefones: string[]): Promise<number> {
    if (telefones.length === 0) return 0;
    const r = await sql<{
      empresa_antiga: string | null;
      empresa_id: string;
      usuario_id: string;
      enviada_em: Date;
    }>`
      WITH alvo AS (
        SELECT m.msg_id, m.enviada_em, m.empresa_id AS empresa_antiga, u.id AS usuario_id, u.empresa_id
        FROM mensagens m JOIN usuarios u ON u.telefone = m.telefone
        WHERE m.telefone = ANY(${telefones}::text[]) AND m.usuario_id IS NULL AND m.lado = 'cliente'
      )
      UPDATE mensagens m SET usuario_id = a.usuario_id, empresa_id = a.empresa_id
      FROM alvo a WHERE m.msg_id = a.msg_id AND m.enviada_em = a.enviada_em
      RETURNING a.empresa_antiga, a.empresa_id, a.usuario_id, a.enviada_em`.execute(this.db);

    await sql`
      UPDATE atendimentos t SET usuario_id = m.usuario_id
      FROM (SELECT DISTINCT ON (atendimento_ref) atendimento_ref, usuario_id
            FROM mensagens WHERE telefone = ANY(${telefones}::text[]) AND lado = 'cliente' AND usuario_id IS NOT NULL
            ORDER BY atendimento_ref, enviada_em) m
      WHERE t.atendimento_ref = m.atendimento_ref AND t.usuario_id IS NULL`.execute(this.db);

    const pares = new Map<string, ParMetrica>();
    for (const l of r.rows) {
      const dia = diaLocal(new Date(l.enviada_em), this.config.FUSO);
      pares.set(`${l.empresa_id}|${l.usuario_id}|${dia}`, {
        empresa_id: l.empresa_id,
        usuario_id: l.usuario_id,
        dia,
      });
      if (l.empresa_antiga) {
        pares.set(`${l.empresa_antiga}|${SEM_VINCULO}|${dia}`, {
          empresa_id: l.empresa_antiga,
          usuario_id: SEM_VINCULO,
          dia,
        });
      }
    }
    const lista = [...pares.values()];
    for (let i = 0; i < lista.length; i += 500) {
      await this.filaMetricas.add(
        'recalcular',
        { pares: lista.slice(i, i + 500) },
        { attempts: 5, backoff: { type: 'exponential', delay: 2000 } },
      );
    }
    return r.rows.length;
  }

  // ---------- Grupos ----------

  listarGrupos(pendentes: boolean) {
    return this.db
      .selectFrom('grupos as g')
      .leftJoin('empresas as e', 'e.id', 'g.empresa_id')
      .select([
        'g.jid',
        'g.nome',
        'g.empresa_id',
        'e.nome as empresa_nome',
        'g.chatwoot_conversation_id',
        'g.criado_em',
      ])
      .$if(pendentes, (q) => q.where('g.empresa_id', 'is', null))
      .orderBy('g.nome')
      .limit(2000)
      .execute();
  }

  async salvarGrupo(g: GrupoEntrada) {
    await this.db
      .insertInto('grupos')
      .values({ jid: g.jid, nome: g.nome, empresa_id: g.empresa_id })
      .onConflict((oc) =>
        oc.column('jid').doUpdateSet((eb) => ({
          empresa_id: eb.ref('excluded.empresa_id'),
          nome: eb.fn.coalesce('excluded.nome', 'grupos.nome'),
          atualizado_em: new Date(),
        })),
      )
      .execute();
    if (g.empresa_id) {
      await this.vincularMensagensDoGrupo(g.jid, g.empresa_id);
      await this.db
        .updateTable('pendencias_cadastro')
        .set({ status: 'resolvida', resolucao: 'empresa_definida', resolvida_em: new Date() })
        .where('grupo_jid', '=', g.jid)
        .where('motivo', '=', 'empresa_nao_encontrada')
        .where('status', '=', 'aberta')
        .execute();
    }
    return { ok: true };
  }

  /** Mensagens de números desconhecidos num grupo recém-associado passam a contar para a empresa. */
  async vincularMensagensDoGrupo(jid: string, empresaId: string) {
    const r = await sql<{ enviada_em: Date }>`
      UPDATE mensagens SET empresa_id = ${empresaId}
      WHERE conversa_id = ${jid} AND lado = 'cliente' AND empresa_id IS NULL
      RETURNING enviada_em`.execute(this.db);
    await sql`UPDATE atendimentos SET empresa_id = ${empresaId} WHERE conversa_id = ${jid} AND empresa_id IS NULL`.execute(
      this.db,
    );
    const dias = [...new Set(r.rows.map((l) => diaLocal(new Date(l.enviada_em), this.config.FUSO)))];
    if (dias.length) {
      await this.filaMetricas.add('recalcular', {
        pares: dias.map((dia) => ({ empresa_id: empresaId, usuario_id: SEM_VINCULO, dia })),
      });
    }
  }

  // ---------- Importação por planilha ----------

  async importarEmpresas(csv: string, simular: boolean): Promise<ResultadoImportacao> {
    const { cabecalho, linhas } = lerCsv(csv);
    const { registros, faltando } = mapearColunas(cabecalho, linhas, COLUNAS_EMPRESAS);
    const res = novoResultado(simular);
    if (faltando.includes('nome')) {
      erro(res, 1, 'cabeçalho sem a coluna "nome" (ou empresa / razao_social)');
      return res;
    }

    const existentes = await this.db.selectFrom('empresas').select(['id', 'customer_id', 'nome']).execute();
    const porCustomer = new Map(
      existentes.filter((e) => e.customer_id).map((e) => [e.customer_id as string, e.id]),
    );
    const porNome = new Map(existentes.map((e) => [normalizarNome(e.nome), e.id]));
    const vistos = new Set<string>();
    const operacoes: { id: string | null; dados: EmpresaEntrada }[] = [];

    for (const r of registros) {
      const p = EmpresaEntrada.safeParse({ ...r.valores, ativo: lerAtivo(r.valores.ativo) });
      if (!p.success) {
        erro(res, r.linha, p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
        continue;
      }
      const chave = p.data.customer_id ?? `nome:${normalizarNome(p.data.nome)}`;
      if (vistos.has(chave)) {
        res.ignorados++;
        aviso(res, r.linha, `repetida na planilha (${chave}), ignorada`);
        continue;
      }
      vistos.add(chave);
      const id =
        (p.data.customer_id && porCustomer.get(p.data.customer_id)) ||
        porNome.get(normalizarNome(p.data.nome)) ||
        null;
      operacoes.push({ id, dados: p.data });
      id ? res.atualizados++ : res.criados++;
    }
    res.amostra = operacoes.slice(0, 20).map((o) => ({ acao: o.id ? 'atualizar' : 'criar', ...o.dados }));
    if (simular || operacoes.length === 0) return res;

    await this.db.transaction().execute(async (trx) => {
      for (const o of operacoes) {
        if (o.id)
          await trx
            .updateTable('empresas')
            .set({ ...o.dados, atualizado_em: new Date() })
            .where('id', '=', o.id)
            .execute();
        else await trx.insertInto('empresas').values(o.dados).execute();
      }
    });
    return res;
  }

  /**
   * Importa usuários. Regras:
   * - empresa pela coluna customers_id (ou nome); customers_id desconhecido cria a empresa "Cliente <id>",
   *   que ganha o nome certo quando a planilha de empresas for importada;
   * - ativos são processados antes dos inativos;
   * - o mesmo telefone na mesma empresa é a mesma pessoa (linha repetida é ignorada);
   * - o mesmo telefone em outra empresa: o usuário entra sem telefone e a linha vira aviso
   *   (um telefone só pode apontar para uma empresa);
   * - e-mail inválido é descartado com aviso; campos vazios não apagam dados que já existem.
   */
  async importarUsuarios(csv: string, simular: boolean): Promise<ResultadoImportacao> {
    const { cabecalho, linhas } = lerCsv(csv);
    const { registros, faltando } = mapearColunas(cabecalho, linhas, COLUNAS_USUARIOS);
    const falta = (['empresa', 'nome'] as const).filter((c) => faltando.includes(c));
    if (falta.length) {
      const res = novoResultado(simular);
      for (const c of falta)
        erro(res, 1, `cabeçalho sem a coluna "${c}" (aceita também customers_id para empresa)`);
      return res;
    }
    return this.importarRegistrosUsuarios(registros, simular);
  }

  /** Mesmo processamento da planilha, para o Grok enviar em JSON. `linha` = posição no array (1 = primeiro). */
  importarUsuariosLote(usuarios: UsuarioLote[], simular: boolean): Promise<ResultadoImportacao> {
    const registros = usuarios.map((u, i) => ({
      linha: i + 1,
      valores: {
        empresa: u.customers_id ?? u.empresa ?? undefined,
        nome: u.nome,
        area: u.area ?? undefined,
        telefone: u.celular ?? u.telefone ?? undefined,
        email: u.email ?? undefined,
        chatwoot_contact_id: u.chatwoot_contact_id != null ? String(u.chatwoot_contact_id) : undefined,
        ativo: u.situacao != null ? String(u.situacao) : undefined,
      },
    }));
    return this.importarRegistrosUsuarios(registros, simular);
  }

  private async importarRegistrosUsuarios(
    registros: { linha: number; valores: Partial<Record<keyof typeof COLUNAS_USUARIOS, string>> }[],
    simular: boolean,
  ): Promise<ResultadoImportacao> {
    const res = novoResultado(simular);

    const empresas = await this.db.selectFrom('empresas').select(['id', 'customer_id', 'nome']).execute();
    const empPorCustomer = new Map(
      empresas.filter((e) => e.customer_id).map((e) => [e.customer_id as string, e.id]),
    );
    const empPorNome = new Map(empresas.map((e) => [normalizarNome(e.nome), e.id]));
    const novasEmpresas = new Map<string, string>(); // customer_id → id provisório
    const usuarios = await this.db
      .selectFrom('usuarios')
      .select(['id', 'empresa_id', 'nome', 'telefone', 'email'])
      .execute();
    const usrPorTel = new Map(usuarios.filter((u) => u.telefone).map((u) => [u.telefone as string, u]));
    const usrPorEmail = new Map(
      usuarios
        .filter((u) => u.email)
        .map((u) => [`${u.empresa_id}|${(u.email as string).toLowerCase()}`, u.id]),
    );
    const usrPorNome = new Map(usuarios.map((u) => [`${u.empresa_id}|${normalizarNome(u.nome)}`, u.id]));

    const ordenados = [...registros].sort(
      (a, b) => Number(lerAtivo(b.valores.ativo)) - Number(lerAtivo(a.valores.ativo)),
    );
    const telDono = new Map<string, string>(); // telefone → empresa (nesta importação)
    const vistos = new Set<string>();
    const operacoes: { id: string | null; dados: UsuarioEntrada; customerNovo?: string }[] = [];

    for (const r of ordenados) {
      const ref = r.valores.empresa ?? '';
      let empresaId =
        empPorCustomer.get(ref) ?? empPorNome.get(normalizarNome(ref)) ?? novasEmpresas.get(ref);
      let customerNovo: string | undefined;
      if (!empresaId && /^\d+$/.test(ref)) {
        empresaId = `novo:${ref}`;
        novasEmpresas.set(ref, empresaId);
        customerNovo = ref;
      }
      if (!empresaId) {
        erro(res, r.linha, `empresa não encontrada: "${ref}"`);
        continue;
      }

      const valores = { ...r.valores };
      const ativo = lerAtivo(valores.ativo);
      if (
        valores.email &&
        (!EMAIL.test(valores.email) || !z.string().email().safeParse(valores.email).success)
      ) {
        aviso(res, r.linha, `e-mail inválido descartado: ${valores.email}`);
        valores.email = undefined;
      }
      const telBruto = valores.telefone;
      let telefone = telBruto ? normalizarTelefone(telBruto) : null;
      if (telBruto && !telefone) aviso(res, r.linha, `telefone sem DDD ou inválido, descartado: ${telBruto}`);

      if (telefone) {
        const dono = telDono.get(telefone) ?? usrPorTel.get(telefone)?.empresa_id;
        if (dono && dono === empresaId && telDono.has(telefone)) {
          res.ignorados++;
          continue; // mesma pessoa repetida na mesma empresa
        }
        if (dono && dono !== empresaId) {
          // inativo com telefone de outra empresa é esperado (pessoa que mudou de cliente): entra sem telefone, sem aviso
          if (ativo)
            aviso(
              res,
              r.linha,
              `telefone ${telefone} já pertence a usuário de outra empresa; importado sem telefone`,
            );
          telefone = null;
        }
      }

      // sem nome: usa o e-mail ou o telefone, para o usuário não se perder
      const nome = valores.nome ?? valores.email ?? telefone ?? undefined;
      if (!valores.nome && nome) aviso(res, r.linha, 'sem nome; usado o e-mail/telefone como nome');
      const p = UsuarioEntrada.safeParse({
        empresa_id: empresaId,
        nome,
        area: valores.area,
        telefone,
        email: valores.email,
        jira_account_id: valores.jira_account_id,
        chatwoot_contact_id: valores.chatwoot_contact_id,
        ativo,
      });
      if (!p.success) {
        erro(
          res,
          r.linha,
          p.error.issues.map((i) => `${i.path.join('.') || 'linha'}: ${i.message}`).join('; '),
        );
        continue;
      }
      const d = p.data;
      const chave =
        d.telefone ?? (d.email ? `${empresaId}|${d.email}` : `${empresaId}|${normalizarNome(d.nome)}`);
      if (vistos.has(chave)) {
        res.ignorados++;
        continue;
      }
      vistos.add(chave);
      if (d.telefone) telDono.set(d.telefone, empresaId);

      const id =
        (d.telefone && usrPorTel.get(d.telefone)?.id) ||
        (d.email && usrPorEmail.get(`${empresaId}|${d.email}`)) ||
        usrPorNome.get(`${empresaId}|${normalizarNome(d.nome)}`) ||
        null;
      operacoes.push({ id, dados: d, customerNovo });
      id ? res.atualizados++ : res.criados++;
    }
    res.empresas_criadas = novasEmpresas.size;
    const nomeEmpresa = (id: string) =>
      empresas.find((e) => e.id === id)?.nome ?? `Cliente ${id.replace('novo:', '')}`;
    res.amostra = operacoes.slice(0, 20).map((o) => ({
      acao: o.id ? 'atualizar' : 'criar',
      empresa: nomeEmpresa(o.dados.empresa_id),
      nome: o.dados.nome,
      telefone: o.dados.telefone,
      email: o.dados.email,
      ativo: o.dados.ativo,
    }));
    if (simular || operacoes.length === 0) return res;

    try {
      await this.db.transaction().execute(async (trx) => {
        const idsReais = new Map<string, string>();
        for (const customer of novasEmpresas.keys()) {
          const e = await trx
            .insertInto('empresas')
            .values({ customer_id: customer, nome: `Cliente ${customer}` })
            .onConflict((oc) => oc.column('customer_id').doUpdateSet({ atualizado_em: new Date() }))
            .returning('id')
            .executeTakeFirstOrThrow();
          idsReais.set(`novo:${customer}`, e.id);
        }
        const resolver = (id: string) => idsReais.get(id) ?? id;
        const novos = operacoes
          .filter((o) => !o.id)
          .map((o) => ({ ...o.dados, empresa_id: resolver(o.dados.empresa_id) }));
        for (let i = 0; i < novos.length; i += 1000)
          await trx
            .insertInto('usuarios')
            .values(novos.slice(i, i + 1000))
            .execute();
        for (const o of operacoes.filter((x) => x.id)) {
          // campos vazios na planilha não apagam o que já existe
          const dados = Object.fromEntries(
            Object.entries(o.dados).filter(([, v]) => v !== null),
          ) as UsuarioEntrada;
          await trx
            .updateTable('usuarios')
            .set({ ...dados, empresa_id: resolver(dados.empresa_id), atualizado_em: new Date() })
            .where('id', '=', o.id as string)
            .execute();
        }
      });
    } catch (err) {
      conflito(err);
    }
    await this.revincularMensagens(operacoes.map((o) => o.dados.telefone).filter((t): t is string => !!t));
    return res;
  }

  // ---------- Sincronização do Chatwoot (Grok) ----------

  async sincronizarContatos(entrada: SyncContatosChatwoot): Promise<ResultadoSyncContatos> {
    const res: ResultadoSyncContatos = {
      vinculados: 0,
      ja_vinculados: 0,
      sugestoes_criadas: 0,
      sem_telefone: 0,
    };
    const contatos = entrada.contatos.map((c) => ({ ...c, tel: normalizarTelefone(c.telefone ?? null) }));
    const tels = contatos.map((c) => c.tel).filter((t): t is string => !!t);
    const usuarios = tels.length
      ? await this.db
          .selectFrom('usuarios')
          .select(['id', 'telefone', 'chatwoot_contact_id'])
          .where('telefone', 'in', tels)
          .execute()
      : [];
    const porTel = new Map(usuarios.map((u) => [u.telefone as string, u]));
    const empresas = await this.db
      .selectFrom('empresas')
      .select(['id', 'nome'])
      .where('ativo', '=', true)
      .execute();

    for (const c of contatos) {
      if (!c.tel) {
        res.sem_telefone++;
        continue;
      }
      const u = porTel.get(c.tel);
      if (u) {
        if (u.chatwoot_contact_id === c.chatwoot_contact_id) {
          res.ja_vinculados++;
          continue;
        }
        await this.db.transaction().execute(async (trx) => {
          await trx
            .updateTable('usuarios')
            .set({ chatwoot_contact_id: null })
            .where('chatwoot_contact_id', '=', c.chatwoot_contact_id)
            .execute();
          await trx
            .updateTable('usuarios')
            .set({ chatwoot_contact_id: c.chatwoot_contact_id, atualizado_em: new Date() })
            .where('id', '=', u.id)
            .execute();
        });
        res.vinculados++;
        continue;
      }
      const empresaId = c.empresa ? empresaPorNomeContido(c.empresa, empresas) : null;
      const chave = `vinculo:chatwoot:${c.chatwoot_contact_id}`;
      const payload = {
        tipo: 'vinculo',
        chave,
        telefone: c.tel,
        nome_sugerido: c.nome ?? undefined,
        chatwoot_contact_id: c.chatwoot_contact_id,
        email: c.email ?? undefined,
      };
      const r = await this.db
        .insertInto('sugestoes')
        .values({
          chave,
          tipo: 'vinculo',
          empresa_id: empresaId,
          confianca: null,
          payload: JSON.stringify(payload),
        })
        .onConflict((oc) => oc.column('chave').doNothing())
        .returning('id')
        .execute();
      res.sugestoes_criadas += r.length;
    }
    return res;
  }

  async sincronizarGrupos(entrada: SyncGruposChatwoot): Promise<ResultadoSyncGrupos> {
    const res: ResultadoSyncGrupos = { vinculados_por_nome: 0, ja_cadastrados: 0, pendentes: 0 };
    const empresas = await this.db
      .selectFrom('empresas')
      .select(['id', 'nome'])
      .where('ativo', '=', true)
      .execute();
    const existentes = await this.db
      .selectFrom('grupos')
      .select(['jid', 'empresa_id'])
      .where(
        'jid',
        'in',
        entrada.grupos.map((g) => g.jid),
      )
      .execute();
    const mapa = new Map(existentes.map((g) => [g.jid, g.empresa_id]));

    for (const g of entrada.grupos) {
      const atual = mapa.get(g.jid);
      if (atual) {
        res.ja_cadastrados++;
        continue;
      }
      const empresaId = g.nome ? empresaPorNomeContido(g.nome, empresas) : null;
      await this.db
        .insertInto('grupos')
        .values({
          jid: g.jid,
          nome: g.nome ?? null,
          empresa_id: empresaId,
          chatwoot_conversation_id: g.chatwoot_conversation_id ?? null,
        })
        .onConflict((oc) =>
          oc.column('jid').doUpdateSet((eb) => ({
            nome: eb.fn.coalesce('excluded.nome', 'grupos.nome'),
            empresa_id: eb.fn.coalesce('grupos.empresa_id', 'excluded.empresa_id'),
            chatwoot_conversation_id: eb.fn.coalesce(
              'excluded.chatwoot_conversation_id',
              'grupos.chatwoot_conversation_id',
            ),
            atualizado_em: new Date(),
          })),
        )
        .execute();
      if (empresaId) {
        res.vinculados_por_nome++;
        await this.vincularMensagensDoGrupo(g.jid, empresaId);
      } else res.pendentes++;
    }
    return res;
  }
}
