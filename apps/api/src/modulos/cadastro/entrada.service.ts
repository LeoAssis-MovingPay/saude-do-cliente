import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import {
  type AceitoEntrada,
  type FiltroPendencias,
  type JobRecalcularMetricas,
  type JobRecalcularSaude,
  type LoteEntrada,
  MOTIVOS_PENDENCIA,
  type MotivoPendencia,
  type PendenciaEntrada,
  type RegistroEmpresa,
  RegistroEntrada,
  type RegistroGrupo,
  type RegistroUsuario,
  type ResolverPendencias,
  type ResultadoEntrada,
  normalizarNome,
  normalizarTelefone,
} from '@saude/contracts';
import { type Banco, SEM_VINCULO, tickets as ticketsRepo } from '@saude/db';
import { diaLocal } from '@saude/score-engine';
import type { Queue } from 'bullmq';
import { sql } from 'kysely';
import { z } from 'zod';
import { CONFIG, type Config } from '../../config/config';
import { BANCO, FILA_METRICAS, FILA_SAUDE } from '../../infra/infra.module';
import { CadastroService, empresaPorNomeContido } from './cadastro.service';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const digitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');
/** Nome que não é nome: só número, e-mail ou "Contato 123". */
const pareceProvisorio = (n: string) => !/\p{L}/u.test(n) || /^Contato \d+$/.test(n) || n.includes('@');

/** 1/0, "1"/"0", true/false, "ativo"/"inativo". Ausente = null (não mexe). */
export function lerSituacao(v: unknown): boolean | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean') return v;
  const t = String(v).trim().toLowerCase();
  if (['0', 'false', 'inativo', 'inativa', 'n', 'nao', 'não'].includes(t)) return false;
  return true;
}

interface EmpresaMem {
  id: string;
  customer_id: string | null;
  nome: string;
  cnpj: string | null;
  ativo: boolean;
}
interface UsuarioMem {
  id: string;
  empresa_id: string;
  nome: string;
  telefone: string | null;
  email: string | null;
  area: string | null;
  chatwoot_contact_id: number | null;
  ativo: boolean;
  interno: boolean;
}
interface PendenciaNova {
  tipo: RegistroEntrada['tipo'];
  ref: string;
  motivo: MotivoPendencia;
  texto: string;
  detalhe: Record<string, unknown>;
  usuario_id?: string | null;
  grupo_jid?: string | null;
  registro_entrou: boolean;
}

/** Estado de um lote: o que já existe no banco + o que este lote criou (para simular sem gravar). */
interface Ctx {
  simular: boolean;
  origem: string;
  empresas: EmpresaMem[];
  empPorCustomer: Map<string, EmpresaMem>;
  empPorId: Map<string, EmpresaMem>;
  grupoEmpresa: Map<string, string | null>;
  porTel: Map<string, UsuarioMem>;
  porChatwoot: Map<number, UsuarioMem>;
  porEmpresa: Map<string, UsuarioMem[]>;
  res: ResultadoEntrada;
  telefonesNovos: Set<string>;
  saude: { empresas: Set<string>; usuarios: Set<string> };
  fechar: { ref: string; motivos: MotivoPendencia[] }[];
}

@Injectable()
export class EntradaService {
  private readonly log = new Logger(EntradaService.name);

  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
    @Inject(FILA_METRICAS) private readonly filaMetricas: Queue<JobRecalcularMetricas>,
    @Inject(CONFIG) config: Config,
    private readonly cadastro: CadastroService,
  ) {
    this.fuso = config.FUSO;
  }
  private readonly fuso: string;

  // =====================================================================
  // Entrada (rota única)
  // =====================================================================

  async processar(lote: LoteEntrada): Promise<ResultadoEntrada> {
    const res: ResultadoEntrada = {
      simulado: lote.simular,
      origem: lote.origem,
      aceitos: [],
      pendencias: [],
      erros: [],
      totais: { criados: 0, atualizados: 0, sem_mudanca: 0, pendencias: 0, erros: 0 },
    };
    const validos: { indice: number; r: RegistroEntrada }[] = [];
    lote.registros.forEach((bruto, indice) => {
      const p = RegistroEntrada.safeParse(bruto);
      if (p.success) validos.push({ indice, r: p.data });
      else {
        const ref = (bruto as { ref?: unknown })?.ref;
        res.erros.push({
          indice,
          ref: typeof ref === 'string' ? ref : null,
          erro: p.error.issues.map((i) => `${i.path.join('.') || 'registro'}: ${i.message}`).join('; '),
        });
      }
    });
    // empresas antes de grupos antes de usuários: um lote pode trazer a empresa nova e as pessoas dela
    const ordem = { empresa: 0, grupo: 1, usuario: 2 } as const;
    validos.sort((a, b) => ordem[a.r.tipo] - ordem[b.r.tipo] || a.indice - b.indice);

    const ctx = await this.carregarCtx(
      validos.map((v) => v.r),
      lote.simular,
      lote.origem,
      res,
    );
    for (const { indice, r } of validos) {
      try {
        if (r.tipo === 'empresa') await this.empresa(ctx, r);
        else if (r.tipo === 'grupo') await this.grupo(ctx, r);
        else await this.usuario(ctx, r);
      } catch (e) {
        this.log.warn(`entrada ${r.ref}: ${(e as Error).message}`);
        res.erros.push({ indice, ref: r.ref, erro: this.mensagemErro(e) });
      }
    }
    await this.finalizar(ctx);
    res.totais.erros = res.erros.length;
    res.totais.pendencias = res.pendencias.length;
    return res;
  }

  private mensagemErro(e: unknown): string {
    const err = e as { code?: string; constraint?: string; message?: string };
    if (err.code === '23505') return `já existe outro cadastro com o mesmo ${err.constraint ?? 'valor'}`;
    return err.message ?? 'erro ao gravar';
  }

  private async carregarCtx(
    registros: RegistroEntrada[],
    simular: boolean,
    origem: string,
    res: ResultadoEntrada,
  ): Promise<Ctx> {
    const empresas = (await this.db
      .selectFrom('empresas')
      .select(['id', 'customer_id', 'nome', 'cnpj', 'ativo'])
      .execute()) as EmpresaMem[];
    const jids = new Set<string>();
    const tels = new Set<string>();
    const chatwoots = new Set<number>();
    for (const r of registros) {
      if (r.tipo === 'grupo') jids.add(r.ref.slice(4));
      if (r.tipo === 'usuario') {
        for (const j of r.grupos ?? []) jids.add(j);
        const t = normalizarTelefone(r.telefone ?? (r.ref.startsWith('tel:') ? r.ref.slice(4) : null));
        if (t) tels.add(t);
        const c = r.chatwoot_contact_id ?? (r.ref.startsWith('chatwoot:') ? Number(r.ref.slice(9)) : null);
        if (c && Number.isFinite(c)) chatwoots.add(c);
      }
    }
    const grupos = jids.size
      ? await this.db
          .selectFrom('grupos')
          .select(['jid', 'empresa_id'])
          .where('jid', 'in', [...jids])
          .execute()
      : [];
    const usuarios: UsuarioMem[] =
      tels.size || chatwoots.size
        ? ((await this.colunasUsuario()
            .where((eb) =>
              eb.or([
                ...(tels.size ? [eb('telefone', 'in', [...tels])] : []),
                ...(chatwoots.size ? [eb('chatwoot_contact_id', 'in', [...chatwoots])] : []),
              ]),
            )
            .execute()) as UsuarioMem[])
        : [];
    return {
      simular,
      origem,
      empresas,
      empPorCustomer: new Map(empresas.filter((e) => e.customer_id).map((e) => [e.customer_id as string, e])),
      empPorId: new Map(empresas.map((e) => [e.id, e])),
      grupoEmpresa: new Map(grupos.map((g) => [g.jid, g.empresa_id])),
      porTel: new Map(usuarios.filter((u) => u.telefone).map((u) => [u.telefone as string, u])),
      porChatwoot: new Map(
        usuarios.filter((u) => u.chatwoot_contact_id).map((u) => [Number(u.chatwoot_contact_id), u]),
      ),
      porEmpresa: new Map(),
      res,
      telefonesNovos: new Set(),
      saude: { empresas: new Set(), usuarios: new Set() },
      fechar: [],
    };
  }

  private colunasUsuario() {
    return this.db
      .selectFrom('usuarios')
      .select([
        'id',
        'empresa_id',
        'nome',
        'telefone',
        'email',
        'area',
        'chatwoot_contact_id',
        'ativo',
        'interno',
      ]);
  }

  private aceito(ctx: Ctx, a: AceitoEntrada) {
    ctx.res.aceitos.push(a);
    if (a.acao === 'criado') ctx.res.totais.criados++;
    else if (a.acao === 'atualizado') ctx.res.totais.atualizados++;
    else ctx.res.totais.sem_mudanca++;
  }

  /** Registra a pendência (idempotente por ref + motivo) e a devolve na resposta. */
  private async pendencia(ctx: Ctx, p: PendenciaNova) {
    let id: string | null = null;
    if (!ctx.simular) id = await this.gravarPendencia({ ...p, origem: ctx.origem });
    const item: PendenciaEntrada = {
      ref: p.ref,
      tipo: p.tipo,
      motivo: p.motivo,
      detalhe: p.texto,
      registro_entrou: p.registro_entrou,
      pendencia_id: id,
    };
    ctx.res.pendencias.push(item);
  }

  async gravarPendencia(p: PendenciaNova & { origem: string }, contar = true): Promise<string> {
    const r = await this.db
      .insertInto('pendencias_cadastro')
      .values({
        tipo: p.tipo,
        ref: p.ref,
        motivo: p.motivo,
        origem: p.origem,
        detalhe: JSON.stringify({ texto: p.texto, ...p.detalhe }),
        usuario_id: p.usuario_id ?? null,
        grupo_jid: p.grupo_jid ?? null,
      })
      .onConflict((oc) =>
        oc.columns(['ref', 'motivo']).doUpdateSet({
          detalhe: sql`excluded.detalhe`,
          origem: sql`excluded.origem`,
          usuario_id: sql`coalesce(excluded.usuario_id, pendencias_cadastro.usuario_id)`,
          grupo_jid: sql`coalesce(excluded.grupo_jid, pendencias_cadastro.grupo_jid)`,
          ocorrencias: contar
            ? sql`pendencias_cadastro.ocorrencias + 1`
            : sql`pendencias_cadastro.ocorrencias`,
          atualizado_em: new Date(),
          // ignorada continua ignorada; resolvida que voltou a acontecer reabre
          status: sql`CASE WHEN pendencias_cadastro.status = 'ignorada' THEN 'ignorada' ELSE 'aberta' END`,
          resolucao: sql`CASE WHEN pendencias_cadastro.status = 'ignorada' THEN pendencias_cadastro.resolucao END`,
          resolvida_por: sql`CASE WHEN pendencias_cadastro.status = 'ignorada' THEN pendencias_cadastro.resolvida_por END`,
          resolvida_em: sql`CASE WHEN pendencias_cadastro.status = 'ignorada' THEN pendencias_cadastro.resolvida_em END`,
        }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
    return r.id;
  }

  // ---------- Empresa ----------

  private async empresa(ctx: Ctx, r: RegistroEmpresa) {
    const customer = r.ref.slice('customer:'.length);
    const ativo = lerSituacao(r.situacao) ?? true;
    const atual = ctx.empPorCustomer.get(customer);
    if (atual) {
      const mudou = atual.nome !== r.nome || atual.ativo !== ativo || (!!r.cnpj && r.cnpj !== atual.cnpj);
      if (mudou && !ctx.simular) {
        await this.db
          .updateTable('empresas')
          .set({ nome: r.nome, ativo, ...(r.cnpj ? { cnpj: r.cnpj } : {}), atualizado_em: new Date() })
          .where('id', '=', atual.id)
          .execute();
      }
      Object.assign(atual, { nome: r.nome, ativo, cnpj: r.cnpj ?? atual.cnpj });
      this.aceito(ctx, {
        ref: r.ref,
        tipo: 'empresa',
        acao: mudou ? 'atualizado' : 'sem_mudanca',
        id: atual.id,
      });
      return;
    }
    let id = `novo:${customer}`;
    if (!ctx.simular) {
      const e = await this.db
        .insertInto('empresas')
        .values({ customer_id: customer, nome: r.nome, cnpj: r.cnpj ?? null, ativo })
        .returning('id')
        .executeTakeFirstOrThrow();
      id = e.id;
    }
    const nova: EmpresaMem = { id, customer_id: customer, nome: r.nome, cnpj: r.cnpj ?? null, ativo };
    ctx.empresas.push(nova);
    ctx.empPorCustomer.set(customer, nova);
    ctx.empPorId.set(id, nova);
    this.aceito(ctx, { ref: r.ref, tipo: 'empresa', acao: 'criado', id: ctx.simular ? null : id });
  }

  // ---------- Grupo ----------

  private async grupo(ctx: Ctx, r: RegistroGrupo) {
    const jid = r.ref.slice('jid:'.length);
    const existe = ctx.grupoEmpresa.has(jid);
    const empresaAtual = ctx.grupoEmpresa.get(jid) ?? null;
    let empresaId: string | null = null;
    let porRef = false;
    if (r.empresa_ref) {
      empresaId = ctx.empPorCustomer.get(r.empresa_ref.slice(9))?.id ?? null;
      porRef = !!empresaId;
    }
    if (!empresaId) empresaId = empresaAtual;
    if (!empresaId && r.nome)
      empresaId = empresaPorNomeContido(
        r.nome,
        ctx.empresas.filter((e) => e.ativo),
      );
    const trocou = empresaId !== empresaAtual;

    if (!ctx.simular) {
      await this.db
        .insertInto('grupos')
        .values({
          jid,
          nome: r.nome ?? null,
          empresa_id: empresaId,
          chatwoot_conversation_id: r.chatwoot_conversation_id ?? null,
        })
        .onConflict((oc) =>
          oc.column('jid').doUpdateSet((eb) => ({
            nome: eb.fn.coalesce('excluded.nome', 'grupos.nome'),
            // só troca a empresa de um grupo já associado se quem enviou disse qual é (empresa_ref)
            empresa_id: porRef
              ? eb.ref('excluded.empresa_id')
              : eb.fn.coalesce('grupos.empresa_id', 'excluded.empresa_id'),
            chatwoot_conversation_id: eb.fn.coalesce(
              'excluded.chatwoot_conversation_id',
              'grupos.chatwoot_conversation_id',
            ),
            atualizado_em: new Date(),
          })),
        )
        .execute();
      if (empresaId && trocou) await this.cadastro.vincularMensagensDoGrupo(jid, empresaId);
    }
    ctx.grupoEmpresa.set(jid, empresaId);
    this.aceito(ctx, {
      ref: r.ref,
      tipo: 'grupo',
      acao: !existe ? 'criado' : trocou ? 'atualizado' : 'sem_mudanca',
      id: jid,
    });
    if (empresaId) {
      ctx.fechar.push({ ref: r.ref, motivos: ['empresa_nao_encontrada'] });
      return;
    }
    await this.pendencia(ctx, {
      tipo: 'grupo',
      ref: r.ref,
      motivo: 'empresa_nao_encontrada',
      texto: r.empresa_ref
        ? `empresa ${r.empresa_ref} não existe no painel`
        : `nome do grupo não bate com nenhuma empresa${r.nome ? `: "${r.nome}"` : ''}`,
      detalhe: { registro: r },
      grupo_jid: jid,
      registro_entrou: true,
    });
  }

  // ---------- Usuário ----------

  private async usuariosDaEmpresa(ctx: Ctx, empresaId: string): Promise<UsuarioMem[]> {
    let l = ctx.porEmpresa.get(empresaId);
    if (!l) {
      l = empresaId.startsWith('novo:')
        ? []
        : ((await this.colunasUsuario().where('empresa_id', '=', empresaId).execute()) as UsuarioMem[]);
      ctx.porEmpresa.set(empresaId, l);
    }
    return l;
  }

  /**
   * `empresaForcada`: quando alguém escolheu a empresa na tela de pendências.
   */
  async usuario(ctx: Ctx, r: RegistroUsuario, empresaForcada?: string) {
    const telBruto = r.telefone ?? (r.ref.startsWith('tel:') ? r.ref.slice(4) : null);
    const tel = normalizarTelefone(telBruto);
    const telInvalido = !!telBruto && !tel;
    const chatwootId =
      r.chatwoot_contact_id ?? (r.ref.startsWith('chatwoot:') ? Number(r.ref.slice(9)) || null : null);
    const email =
      r.email && EMAIL.test(r.email) && z.string().email().safeParse(r.email).success
        ? r.email.toLowerCase()
        : null;
    const ativo = lerSituacao(r.situacao);

    // ---- empresa ----
    let existente = (tel && ctx.porTel.get(tel)) || (chatwootId && ctx.porChatwoot.get(chatwootId)) || null;
    let empresaRef: string | null = null;
    if (r.empresa_ref) empresaRef = ctx.empPorCustomer.get(r.empresa_ref.slice(9))?.id ?? null;
    const empresasDosGrupos = [
      ...new Set((r.grupos ?? []).map((j) => ctx.grupoEmpresa.get(j)).filter((e): e is string => !!e)),
    ];
    const porGrupo = empresasDosGrupos.length === 1 ? (empresasDosGrupos[0] as string) : null;
    const sugestao = r.empresa_pista
      ? empresaPorNomeContido(
          r.empresa_pista,
          ctx.empresas.filter((e) => e.ativo),
        )
      : null;

    let empresaId: string | null;
    let emConflito = false;
    if (empresaForcada) {
      empresaId = empresaForcada;
    } else if (existente) {
      empresaId = existente.empresa_id;
      const nova = empresaRef ?? porGrupo;
      if (nova && nova !== existente.empresa_id) {
        // pode ser outra pessoa com o mesmo número: não mexe no cadastro até alguém decidir
        emConflito = true;
        await this.pendencia(ctx, {
          tipo: 'usuario',
          ref: r.ref,
          motivo: 'telefone_em_outra_empresa',
          texto: `já cadastrado em ${ctx.empPorId.get(existente.empresa_id)?.nome ?? existente.empresa_id}; o envio diz ${ctx.empPorId.get(nova)?.nome ?? nova}`,
          detalhe: {
            registro: r,
            empresa_atual: this.resumoEmpresa(ctx, existente.empresa_id),
            empresa_nova: this.resumoEmpresa(ctx, nova),
          },
          usuario_id: existente.id,
          registro_entrou: true,
        });
      }
    } else {
      empresaId = empresaRef ?? porGrupo;
    }

    if (!empresaId) {
      const motivos: string[] = [];
      if (r.empresa_ref) motivos.push(`empresa ${r.empresa_ref} não existe no painel`);
      else if (empresasDosGrupos.length > 1) motivos.push('fala em grupos de empresas diferentes');
      else if (r.grupos?.length) motivos.push('os grupos dele também estão sem empresa');
      else motivos.push('veio sem empresa_ref e sem grupo com empresa');
      await this.pendencia(ctx, {
        tipo: 'usuario',
        ref: r.ref,
        motivo: 'empresa_nao_encontrada',
        texto: motivos.join('; '),
        detalhe: {
          registro: r,
          sugestao: sugestao ? this.resumoEmpresa(ctx, sugestao) : null,
          empresas_dos_grupos: empresasDosGrupos.map((e) => this.resumoEmpresa(ctx, e)),
        },
        registro_entrou: false,
      });
      return;
    }

    // sem telefone e sem chatwoot: procura na empresa por e-mail ou nome (gente da planilha sem celular)
    if (!existente) {
      const daEmpresa = await this.usuariosDaEmpresa(ctx, empresaId);
      existente =
        (email && daEmpresa.find((u) => u.email?.toLowerCase() === email)) ||
        (r.nome &&
          daEmpresa.find(
            (u) => !u.telefone && normalizarNome(u.nome) === normalizarNome(r.nome as string),
          )) ||
        null;
    }

    // ---- nome ----
    const nomeInformado = r.nome?.trim() || null;
    // nome que é só o número (contato salvo sem nome no WhatsApp)
    const nomeEhTelefone =
      !!nomeInformado && !/\p{L}/u.test(nomeInformado) && digitos(nomeInformado).length >= 8;
    const semNome = !nomeInformado || nomeEhTelefone || nomeInformado.toLowerCase() === email;
    const nomeProvisorio = tel ?? email ?? (chatwootId ? `Contato ${chatwootId}` : r.ref);
    const nome = semNome ? (existente?.nome ?? nomeProvisorio) : (nomeInformado as string);
    const nomeContinuaProvisorio = semNome && (!existente || pareceProvisorio(existente.nome));

    // ---- grava ----
    let id: string | null = existente?.id ?? null;
    let acao: AceitoEntrada['acao'];
    if (existente && emConflito) {
      acao = 'sem_mudanca';
    } else if (existente) {
      const set: Record<string, unknown> = {};
      if (!semNome && nome !== existente.nome) set.nome = nome;
      if (tel && !existente.telefone) set.telefone = tel;
      if (email && email !== existente.email) set.email = email;
      if (r.area && r.area !== existente.area) set.area = r.area;
      if (chatwootId && chatwootId !== existente.chatwoot_contact_id) set.chatwoot_contact_id = chatwootId;
      if (ativo !== null && ativo !== existente.ativo) set.ativo = ativo;
      if (typeof r.interno === 'boolean' && r.interno !== existente.interno) set.interno = r.interno;
      if (empresaForcada && empresaForcada !== existente.empresa_id) set.empresa_id = empresaForcada;
      acao = Object.keys(set).length ? 'atualizado' : 'sem_mudanca';
      if (acao === 'atualizado' && !ctx.simular) {
        if (set.chatwoot_contact_id) await this.liberarChatwoot(chatwootId as number, existente.id);
        await this.db
          .updateTable('usuarios')
          .set({ ...set, atualizado_em: new Date() })
          .where('id', '=', existente.id)
          .execute();
        if ('interno' in set || 'ativo' in set || 'empresa_id' in set) {
          ctx.saude.empresas.add(existente.empresa_id);
          ctx.saude.empresas.add(empresaId);
          ctx.saude.usuarios.add(existente.id);
        }
      }
      Object.assign(existente, set);
    } else {
      acao = 'criado';
      const novo: UsuarioMem = {
        id: `novo:${r.ref}`,
        empresa_id: empresaId,
        nome,
        telefone: tel,
        email,
        area: r.area ?? null,
        chatwoot_contact_id: chatwootId,
        ativo: ativo ?? true,
        interno: r.interno ?? false,
      };
      if (!ctx.simular) {
        if (chatwootId) await this.liberarChatwoot(chatwootId, null);
        const { id: _i, ...valores } = novo;
        const u = await this.db
          .insertInto('usuarios')
          .values(valores)
          .returning('id')
          .executeTakeFirstOrThrow();
        novo.id = u.id;
        id = u.id;
      }
      if (tel) ctx.porTel.set(tel, novo);
      if (chatwootId) ctx.porChatwoot.set(chatwootId, novo);
      (await this.usuariosDaEmpresa(ctx, empresaId)).push(novo);
      existente = novo;
    }
    if (tel && !ctx.simular) ctx.telefonesNovos.add(tel);
    this.aceito(ctx, { ref: r.ref, tipo: 'usuario', acao, id: ctx.simular && acao === 'criado' ? null : id });

    // ---- pendências que o registro deixa ----
    const fechar: MotivoPendencia[] = ['empresa_nao_encontrada'];
    if (telInvalido) {
      await this.pendencia(ctx, {
        tipo: 'usuario',
        ref: r.ref,
        motivo: 'telefone_invalido',
        texto: `telefone "${telBruto}" não é um número válido; entrou sem telefone`,
        detalhe: { registro: r },
        usuario_id: ctx.simular ? null : id,
        registro_entrou: true,
      });
    } else fechar.push('telefone_invalido');
    if (nomeContinuaProvisorio) {
      await this.pendencia(ctx, {
        tipo: 'usuario',
        ref: r.ref,
        motivo: 'sem_nome',
        texto: `veio sem nome; entrou como "${nome}"`,
        detalhe: { registro: r },
        usuario_id: ctx.simular ? null : id,
        registro_entrou: true,
      });
    } else fechar.push('sem_nome');
    ctx.fechar.push({ ref: r.ref, motivos: fechar });
  }

  private resumoEmpresa(ctx: Ctx, id: string) {
    const e = ctx.empPorId.get(id);
    return { id, nome: e?.nome ?? id, customer_id: e?.customer_id ?? null };
  }

  /** O mesmo contato do Chatwoot não pode ficar em dois usuários: tira de quem tinha. */
  private async liberarChatwoot(chatwootId: number, exceto: string | null) {
    await this.db
      .updateTable('usuarios')
      .set({ chatwoot_contact_id: null, atualizado_em: new Date() })
      .where('chatwoot_contact_id', '=', chatwootId)
      .$if(!!exceto, (q) => q.where('id', '!=', exceto as string))
      .execute();
  }

  private async finalizar(ctx: Ctx) {
    if (ctx.simular) return;
    // o que foi resolvido pelo próprio envio fecha sozinho
    for (const f of ctx.fechar) {
      await this.db
        .updateTable('pendencias_cadastro')
        .set({
          status: 'resolvida',
          resolucao: 'automatica',
          resolvida_por: ctx.origem,
          resolvida_em: new Date(),
        })
        .where('ref', '=', f.ref)
        .where('motivo', 'in', f.motivos)
        .where('status', '=', 'aberta')
        .execute();
    }
    if (ctx.telefonesNovos.size) await this.cadastro.revincularMensagens([...ctx.telefonesNovos]);
    if (ctx.saude.empresas.size || ctx.saude.usuarios.size) {
      await this.filaSaude.add('recalcular', {
        empresas: [...ctx.saude.empresas],
        usuarios: [...ctx.saude.usuarios],
      });
    }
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
        falhas.push({ id: p.id, erro: this.mensagemErro(e) });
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
        .returning(['criado_em', 'area'])
        .executeTakeFirst();
      if (!t) throw new Error('ticket não existe mais');
      await ticketsRepo.recalcularTicketEmpresas(this.db);
      if (t.area === 'suporte')
        await this.filaMetricas.add('recalcular', {
          pares: [
            {
              empresa_id: empresaId,
              usuario_id: SEM_VINCULO,
              dia: diaLocal(new Date(t.criado_em), this.fuso),
            },
          ],
        });
      await this.filaSaude.add('recalcular', { empresas: [empresaId], usuarios: [] });
    } else if (p.tipo === 'grupo') {
      const jid = p.grupo_jid ?? p.ref.replace(/^jid:/, '');
      await this.cadastro.salvarGrupo({ jid, nome: null, empresa_id: empresaId });
    } else if (p.tipo === 'usuario' && p.motivo === 'telefone_em_outra_empresa') {
      if (!p.usuario_id) throw new Error('usuário não existe mais');
      const u = await this.db
        .selectFrom('usuarios')
        .select(['id', 'empresa_id'])
        .where('id', '=', p.usuario_id)
        .executeTakeFirst();
      if (!u) throw new Error('usuário não existe mais');
      await this.db
        .updateTable('usuarios')
        .set({ empresa_id: empresaId, atualizado_em: new Date() })
        .where('id', '=', u.id)
        .execute();
      await this.filaSaude.add('recalcular', { empresas: [u.empresa_id, empresaId], usuarios: [u.id] });
    } else if (p.tipo === 'usuario' && p.motivo === 'empresa_nao_encontrada') {
      const registro = (p.detalhe as { registro?: unknown })?.registro;
      const parsed = RegistroEntrada.safeParse(registro);
      if (!parsed.success || parsed.data.tipo !== 'usuario') throw new Error('registro original ilegível');
      const res: ResultadoEntrada = {
        simulado: false,
        origem: por,
        aceitos: [],
        pendencias: [],
        erros: [],
        totais: { criados: 0, atualizados: 0, sem_mudanca: 0, pendencias: 0, erros: 0 },
      };
      const ctx = await this.carregarCtx([parsed.data], false, `painel:${por}`, res);
      await this.usuario(ctx, parsed.data, empresaId);
      await this.finalizar(ctx);
    } else if (p.tipo === 'usuario' && p.usuario_id) {
      // sem nome / telefone inválido / duplicado: troca a empresa do usuário e fecha
      await this.db
        .updateTable('usuarios')
        .set({ empresa_id: empresaId, atualizado_em: new Date() })
        .where('id', '=', p.usuario_id)
        .execute();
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
