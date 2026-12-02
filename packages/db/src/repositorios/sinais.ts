import { sql } from 'kysely';
import type { Banco } from '../conexao';
import type { EntidadeTipo } from '../tipos';
import { type SinaisJira, carregarSinaisJira, sinaisJiraVazios } from './tickets';

const MS_DIA = 86_400_000;
const JANELA_DIAS = 30;
const BASE_DIAS = 84; // 12 semanas antes da janela

function diaLocal(instante: Date, fuso: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instante);
}

/** Mesmo formato de `SinaisSaude` do score-engine, mais o que a ação sugerida precisa. */
export interface SinaisCarregados extends SinaisJira {
  referencia: Date;
  volume: { atual: number; mediaBase: number | null };
  primeiraResposta: { mediaSeg: number | null; mediaGeralSeg: number | null };
  atritos: {
    id: string;
    titulo: string;
    gravidade: 'baixa' | 'media' | 'alta' | 'altissima';
    ocorridoEm: Date;
    resolvido: boolean;
  }[];
  elogios: { ocorridoEm: Date }[];
  ajusteManual: { valor: number; nota: string } | null;
  motivoPrincipal: string | null;
}

function vazio(referencia: Date): SinaisCarregados {
  return {
    referencia,
    ...sinaisJiraVazios(),
    volume: { atual: 0, mediaBase: null },
    primeiraResposta: { mediaSeg: null, mediaGeralSeg: null },
    atritos: [],
    elogios: [],
    ajusteManual: null,
    motivoPrincipal: null,
  };
}

/** Usuários internos (MovingPay, testes) não pesam na saúde da empresa. */
const internos = (db: Banco) => db.selectFrom('usuarios').select('id').where('interno', '=', true);

/**
 * Carrega os sinais de várias entidades de uma vez (poucas consultas no total, não por entidade).
 * Lê `metricas_diarias`, tickets (SUP e DSMM, com vínculos) e atritos — nunca `mensagens`.
 */
export async function carregarSinais(
  db: Banco,
  tipo: EntidadeTipo,
  ids: string[],
  referencia: Date,
  fuso = 'America/Sao_Paulo',
): Promise<Map<string, SinaisCarregados>> {
  const resultado = new Map(ids.map((id) => [id, vazio(referencia)]));
  if (ids.length === 0) return resultado;

  const chave = tipo === 'empresa' ? 'empresa_id' : 'usuario_id';
  const hoje = diaLocal(referencia, fuso);
  const inicioJanela = diaLocal(new Date(referencia.getTime() - (JANELA_DIAS - 1) * MS_DIA), fuso);
  const inicioBase = diaLocal(new Date(referencia.getTime() - (JANELA_DIAS + BASE_DIAS - 1) * MS_DIA), fuso);
  const ha30 = new Date(referencia.getTime() - 30 * MS_DIA);
  // atrito altíssimo pesa por até 180 dias; elogio por até 60 (o motor corta pelo config)
  const ha180 = new Date(referencia.getTime() - 180 * MS_DIA);

  const [jira, metricas, geral, atritos, ajustes, elogios] = await Promise.all([
    carregarSinaisJira(db, tipo, ids, referencia),
    db
      .selectFrom('metricas_diarias')
      .select([
        sql.ref<string>(chave).as('id'),
        'dia',
        'mensagens_cliente',
        'tickets_criados',
        'soma_primeira_resposta_seg',
        'n_primeira_resposta',
        'motivos',
      ])
      .where(sql.ref(chave), 'in', ids)
      .$if(tipo === 'empresa', (q) => q.where('usuario_id', 'not in', internos(db)))
      .where('dia', '>=', inicioBase)
      .where('dia', '<=', hoje)
      .execute(),
    db
      .selectFrom('metricas_diarias')
      .select([
        sql<number>`coalesce(sum(soma_primeira_resposta_seg), 0)`.as('soma'),
        sql<number>`coalesce(sum(n_primeira_resposta), 0)`.as('n'),
      ])
      .where('dia', '>=', inicioJanela)
      .where('dia', '<=', hoje)
      .executeTakeFirst(),
    db
      .selectFrom('atritos')
      .select([
        sql.ref<string>(chave).as('id'),
        'atritos.id as atrito_id',
        'titulo',
        'gravidade',
        'ocorrido_em',
        'resolvido_em',
      ])
      .where(sql.ref(chave), 'in', ids)
      .where('resolvido_em', 'is', null)
      .where('ocorrido_em', '>=', ha180)
      .execute(),
    db
      .selectFrom('ajustes_manuais')
      .distinctOn(sql.ref(chave))
      .select([sql.ref<string>(chave).as('id'), 'valor', 'nota'])
      .where(sql.ref(chave), 'in', ids)
      .$if(tipo === 'empresa', (q) => q.where('usuario_id', 'is', null))
      .where('criado_em', '>=', ha30)
      .orderBy(sql.ref(chave))
      .orderBy('criado_em', 'desc')
      .execute(),
    db
      .selectFrom('elogios')
      .select([sql.ref<string>(chave).as('id'), 'ocorrido_em'])
      .where(sql.ref(chave), 'in', ids)
      .where('tipo', '=', 'elogio')
      .where('ocorrido_em', '>=', ha180)
      .execute(),
  ]);

  const mediaGeralSeg = geral && geral.n > 0 ? geral.soma / geral.n : null;

  for (const [id, j] of jira) {
    const s = resultado.get(id);
    if (s) Object.assign(s, j);
  }

  const acum = new Map<
    string,
    { atual: number; base: number; diasBase: number; soma: number; n: number; mot: Record<string, number> }
  >();
  for (const m of metricas) {
    const a = acum.get(m.id) ?? { atual: 0, base: 0, diasBase: 0, soma: 0, n: 0, mot: {} };
    const interacoes = m.mensagens_cliente + m.tickets_criados;
    if (m.dia >= inicioJanela) {
      a.atual += interacoes;
      a.soma += m.soma_primeira_resposta_seg;
      a.n += m.n_primeira_resposta;
      for (const [k, v] of Object.entries(m.motivos ?? {})) a.mot[k] = (a.mot[k] ?? 0) + v;
    } else {
      a.base += interacoes;
      a.diasBase += 1;
    }
    acum.set(m.id, a);
  }
  for (const [id, a] of acum) {
    const s = resultado.get(id);
    if (!s) continue;
    s.volume = { atual: a.atual, mediaBase: a.diasBase > 0 ? (a.base / BASE_DIAS) * JANELA_DIAS : null };
    s.primeiraResposta = { mediaSeg: a.n > 0 ? a.soma / a.n : null, mediaGeralSeg };
    const top = Object.entries(a.mot).sort((x, y) => y[1] - x[1])[0];
    s.motivoPrincipal = top ? top[0] : null;
  }
  for (const s of resultado.values()) s.primeiraResposta.mediaGeralSeg = mediaGeralSeg;

  for (const a of atritos) {
    resultado.get(a.id)?.atritos.push({
      id: a.atrito_id,
      titulo: a.titulo,
      gravidade: a.gravidade,
      ocorridoEm: new Date(a.ocorrido_em),
      resolvido: a.resolvido_em !== null,
    });
  }
  for (const e of elogios) resultado.get(e.id)?.elogios.push({ ocorridoEm: new Date(e.ocorrido_em) });
  for (const a of ajustes) {
    const s = resultado.get(a.id);
    if (s) s.ajusteManual = { valor: a.valor, nota: a.nota };
  }
  return resultado;
}
