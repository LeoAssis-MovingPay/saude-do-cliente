import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  type FiltroPendencias,
  type LoteEntrada,
  MOTIVOS_PENDENCIA,
  RegistroEntrada,
  type ResolverPendencias,
  type ResultadoEntrada,
  normalizarNome,
} from '@saude/contracts';
import { type Banco, SEM_VINCULO, tickets as ticketsRepo } from '@saude/db';
import {
  type PendenciaNova,
  ProcessadorEntrada,
  moverUsuarioDeEmpresa,
  pareceProvisorio,
} from '@saude/ingestao';
import { diaLocal } from '@saude/score-engine';
import { sql } from 'kysely';
import { CONFIG, type Config } from '../../config/config';
import { EfeitosService } from '../../infra/efeitos.service';
import { BANCO } from '../../infra/infra.module';
import { CadastroService } from './cadastro.service';
export { lerSituacao } from '@saude/ingestao';

@Injectable()
export class EntradaService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) config: Config,
    private readonly cadastro: CadastroService,
    private readonly efeitos: EfeitosService,
  ) {
    this.fuso = config.FUSO;
  }
  private readonly fuso: string;

  // =====================================================================
  // Entrada (rota única): a regra mora em @saude/ingestao
  // =====================================================================

  async processar(lote: LoteEntrada): Promise<ResultadoEntrada> {
    const r = await new ProcessadorEntrada(this.db, this.fuso).processar(lote);
    await this.efeitos.aplicar(r);
    return r.resumo;
  }

  gravarPendencia(p: PendenciaNova & { origem: string }, contar = true): Promise<string> {
    return new ProcessadorEntrada(this.db, this.fuso).gravarPendencia(p, contar);
  }

  // =====================================================================
  // Tela de pendências
  // =====================================================================

  async listar(f: FiltroPendencias) {
    const base = this.db
      .selectFrom('pendencias_cadastro as p')
      .leftJoin('usuarios as u', 'u.id', 'p.usuario_id')
      .leftJoin('empresas as e', 'e.id', 'u.empresa_id')
      .leftJoin('grupos as g', 'g.jid', 'p.grupo_jid')
      .where('p.status', '=', f.status)
      .$if(!!f.tipo, (q) => q.where('p.tipo', '=', f.tipo as 'usuario'))
      .$if(!!f.busca, (q) =>
        q.where((eb) =>
          eb.or([
            eb('p.ref', 'ilike', `%${f.busca}%`),
            eb(sql`p.detalhe::text`, 'ilike', `%${f.busca}%`),
            eb('u.nome', 'ilike', `%${f.busca}%`),
            eb('g.nome', 'ilike', `%${f.busca}%`),
          ]),
        ),
      );
    const [itens, total, porMotivo] = await Promise.all([
      base
        .$if(!!f.motivo, (q) => q.where('p.motivo', '=', f.motivo as string))
        .select([
          'p.id',
          'p.tipo',
          'p.ref',
          'p.motivo',
          'p.origem',
          'p.status',
          'p.detalhe',
          'p.ocorrencias',
          'p.usuario_id',
          'u.nome as usuario_nome',
          'u.empresa_id as usuario_empresa_id',
          'u.telefone as usuario_telefone',
          'u.email as usuario_email',
          'u.area as usuario_area',
          'u.jira_account_id as usuario_jira_account_id',
          'u.chatwoot_contact_id as usuario_chatwoot_contact_id',
          'u.ativo as usuario_ativo',
          'u.interno as usuario_interno',
          'e.nome as usuario_empresa_nome',
          'p.grupo_jid',
          'g.nome as grupo_nome',
          'p.resolucao',
          'p.resolvida_por',
          'p.resolvida_em',
          'p.criado_em',
          'p.atualizado_em',
        ])
        .orderBy('p.atualizado_em', 'desc')
        .orderBy('p.id')
        .limit(f.limite)
        .offset((f.pagina - 1) * f.limite)
        .execute(),
      base
        .$if(!!f.motivo, (q) => q.where('p.motivo', '=', f.motivo as string))
        .select(sql<number>`count(*)::int`.as('n'))
        .executeTakeFirst(),
      base
        .select(['p.motivo', sql<number>`count(*)::int`.as('n')])
        .groupBy('p.motivo')
        .execute(),
    ]);
    const por_motivo = Object.fromEntries(
      Object.keys(MOTIVOS_PENDENCIA).map((m) => [m, porMotivo.find((x) => x.motivo === m)?.n ?? 0]),
    );
    return { itens, total: total?.n ?? 0, pagina: f.pagina, limite: f.limite, por_motivo };
  }

  async resolver(b: ResolverPendencias, por: string) {
    if (b.acao === 'definir_empresa') {
      if (!b.empresa_id)
        throw new BadRequestException({ erro: 'empresa_id obrigatório para definir_empresa' });
      const e = await this.db
        .selectFrom('empresas')
        .select('id')
        .where('id', '=', b.empresa_id)
        .executeTakeFirst();
      if (!e) throw new BadRequestException({ erro: 'empresa_nao_encontrada' });
    }
    const pendencias = await this.db
      .selectFrom('pendencias_cadastro')
      .selectAll()
      .where('id', 'in', b.ids)
      .execute();
    const falhas: { id: string; erro: string }[] = [];
    let resolvidas = 0;

    for (const p of pendencias) {
      try {
        if (b.acao === 'reabrir') {
          await this.marcar(p.id, 'aberta', null, null);
        } else if (b.acao === 'ignorar') {
          await this.marcar(p.id, 'ignorada', 'ignorada', por);
        } else if (b.acao === 'mesclar') {
          const usuarios = (p.detalhe as { usuarios?: { id: string; nome: string }[] })?.usuarios ?? [];
          const [antigo, novo] = usuarios;
          if (p.motivo !== 'telefone_duplicado' || !antigo || !novo)
            throw new Error('só pendências de telefone duplicado se mesclam');
          const nomes = usuarios.map((u) => normalizarNome(u.nome));
          if (nomes[0] !== nomes[1] && !usuarios.some((u) => pareceProvisorio(u.nome))) {
            throw new Error('nomes diferentes: pode ser outra pessoa, confira e edite um dos cadastros');
          }
          await this.cadastro.mesclarUsuarios(novo.id, antigo.id, por);
          await this.marcar(p.id, 'resolvida', 'mesclada', por);
        } else if (b.acao === 'resolvida' || b.acao === 'manter') {
          await this.marcar(p.id, 'resolvida', b.acao, por);
        } else {
          await this.definirEmpresa(p, b.empresa_id as string, por);
        }
        resolvidas++;
      } catch (e) {
        falhas.push({ id: p.id, erro: new ProcessadorEntrada(this.db, this.fuso).mensagemErro(e) });
      }
    }
    for (const id of b.ids)
      if (!pendencias.some((p) => p.id === id)) falhas.push({ id, erro: 'não encontrada' });
    return { resolvidas, falhas };
  }

  private async marcar(
    id: string,
    status: 'aberta' | 'resolvida' | 'ignorada',
    resolucao: string | null,
    por: string | null,
  ) {
    await this.db
      .updateTable('pendencias_cadastro')
      .set({
        status,
        resolucao,
        resolvida_por: por,
        resolvida_em: status === 'aberta' ? null : new Date(),
        atualizado_em: new Date(),
      })
      .where('id', '=', id)
      .execute();
  }

  private async definirEmpresa(
    p: {
      id: string;
      tipo: string;
      ref: string;
      motivo: string;
      usuario_id: string | null;
      grupo_jid: string | null;
      detalhe: unknown;
    },
    empresaId: string,
    por: string,
  ) {
    if (p.tipo === 'ticket') {
      const chave = p.ref.replace(/^jira:/, '');
      const t = await this.db
        .updateTable('tickets')
        .set({ empresa_id: empresaId, empresa_origem: 'manual', atualizado_em: new Date() })
        .where('chave', '=', chave)
        .returning(['criado_em', 'area', 'usuario_id'])
        .executeTakeFirst();
      if (!t) throw new Error('ticket não existe mais');
      await ticketsRepo.recalcularTicketEmpresas(this.db);
      // o ticket estava sem empresa: não havia par antigo de métrica
      await this.efeitos.aplicar({
        pares:
          t.area === 'suporte'
            ? [
                {
                  empresa_id: empresaId,
                  usuario_id: t.usuario_id ?? SEM_VINCULO,
                  dia: diaLocal(new Date(t.criado_em), this.fuso),
                },
              ]
            : [],
        saude: { empresas: [empresaId], usuarios: [] },
      });
    } else if (p.tipo === 'grupo') {
      const jid = p.grupo_jid ?? p.ref.replace(/^jid:/, '');
      await this.cadastro.salvarGrupo({ jid, nome: null, empresa_id: empresaId });
    } else if (p.tipo === 'usuario' && p.motivo === 'telefone_em_outra_empresa') {
      if (!p.usuario_id) throw new Error('usuário não existe mais');
      // muda de empresa levando mensagens, atendimentos e tickets; a empresa antiga é recalculada
      await this.efeitos.aplicar(await moverUsuarioDeEmpresa(this.db, p.usuario_id, empresaId, this.fuso));
    } else if (p.tipo === 'usuario' && p.motivo === 'empresa_nao_encontrada') {
      const registro = (p.detalhe as { registro?: unknown })?.registro;
      const parsed = RegistroEntrada.safeParse(registro);
      if (!parsed.success || parsed.data.tipo !== 'usuario') throw new Error('registro original ilegível');
      await this.efeitos.aplicar(
        await new ProcessadorEntrada(this.db, this.fuso).usuarioComEmpresa(
          parsed.data,
          empresaId,
          `painel:${por}`,
        ),
      );
    } else if (p.tipo === 'usuario' && p.usuario_id) {
      // sem nome / telefone inválido / duplicado: troca a empresa do usuário e fecha
      await this.efeitos.aplicar(await moverUsuarioDeEmpresa(this.db, p.usuario_id, empresaId, this.fuso));
    } else {
      throw new Error('essa pendência não se resolve escolhendo empresa');
    }
    await this.marcar(p.id, 'resolvida', 'empresa_definida', por);
  }

  /**
   * Procura no banco problemas que não vieram de um envio e abre pendência para eles;
   * fecha as que já foram corrigidas por fora (grupo associado, usuário editado).
   */
  async varrer(por: string) {
    const origem = 'varredura';
    let abertas = 0;
    // grupos sem empresa
    const grupos = await this.db
      .selectFrom('grupos')
      .select(['jid', 'nome'])
      .where('empresa_id', 'is', null)
      .execute();
    for (const g of grupos) {
      await this.gravarPendencia(
        {
          tipo: 'grupo',
          ref: `jid:${g.jid}`,
          motivo: 'empresa_nao_encontrada',
          texto: `grupo sem empresa${g.nome ? `: "${g.nome}"` : ''}`,
          detalhe: { registro: { tipo: 'grupo', ref: `jid:${g.jid}`, nome: g.nome } },
          grupo_jid: g.jid,
          registro_entrou: true,
          origem,
        },
        false,
      );
      abertas++;
    }
    // mesmo celular gravado com e sem o 9º dígito (sobrou da migração 0003)
    const dup = await sql<{
      antigo: string;
      novo: string;
      tel_novo: string;
      nome_a: string;
      nome_n: string;
      emp_a: string;
      emp_n: string;
    }>`
      SELECT a.id AS antigo, n.id AS novo, n.telefone AS tel_novo, a.nome AS nome_a, n.nome AS nome_n,
             ea.nome AS emp_a, en.nome AS emp_n
        FROM usuarios a
        JOIN usuarios n ON n.telefone = substr(a.telefone, 1, 5) || '9' || substr(a.telefone, 6)
        JOIN empresas ea ON ea.id = a.empresa_id
        JOIN empresas en ON en.id = n.empresa_id
       WHERE a.telefone ~ '^\\+55[1-9][0-9][6-9][0-9]{7}$'`.execute(this.db);
    for (const d of dup.rows) {
      await this.gravarPendencia(
        {
          tipo: 'usuario',
          ref: `tel:${d.tel_novo}`,
          motivo: 'telefone_duplicado',
          texto: `mesmo celular em dois cadastros: "${d.nome_a}" (${d.emp_a}, sem o 9) e "${d.nome_n}" (${d.emp_n}). Mescle (fica o com 9) ou corrija um deles.`,
          detalhe: {
            usuarios: [
              { id: d.antigo, nome: d.nome_a, empresa: d.emp_a },
              { id: d.novo, nome: d.nome_n, empresa: d.emp_n },
            ],
          },
          usuario_id: d.antigo,
          registro_entrou: true,
          origem,
        },
        false,
      );
      abertas++;
    }
    // fecha o que já foi resolvido por fora
    const fechadas = await sql<{ id: string }>`
      UPDATE pendencias_cadastro p
         SET status = 'resolvida', resolucao = 'automatica', resolvida_por = ${por}, resolvida_em = now(), atualizado_em = now()
       WHERE p.status = 'aberta' AND (
             (p.tipo = 'grupo' AND p.motivo = 'empresa_nao_encontrada'
               AND EXISTS (SELECT 1 FROM grupos g WHERE g.jid = p.grupo_jid AND g.empresa_id IS NOT NULL))
          OR (p.motivo = 'telefone_duplicado'
               AND NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id = p.usuario_id))
          OR (p.tipo = 'usuario' AND p.motivo = 'empresa_nao_encontrada' AND p.ref LIKE 'tel:%'
               AND EXISTS (SELECT 1 FROM usuarios u WHERE u.telefone = substr(p.ref, 5)))
          OR (p.motivo = 'sem_nome'
               AND EXISTS (SELECT 1 FROM usuarios u WHERE u.id = p.usuario_id
                            AND regexp_replace(u.nome, '\\D', '', 'g') <> regexp_replace(coalesce(u.telefone, ''), '\\D', '', 'g')
                            AND u.nome !~ '^Contato [0-9]+$' AND u.nome !~ '@'))
          OR (p.motivo = 'telefone_invalido'
               AND EXISTS (SELECT 1 FROM usuarios u WHERE u.id = p.usuario_id AND u.telefone IS NOT NULL))
          OR (p.tipo = 'usuario' AND p.motivo <> 'empresa_nao_encontrada' AND p.usuario_id IS NULL)
       )
      RETURNING p.id`.execute(this.db);
    return { verificadas: abertas, fechadas: fechadas.rows.length };
  }
}
