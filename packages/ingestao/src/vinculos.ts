import { type Banco, SEM_VINCULO, tickets } from '@saude/db';
import { diaLocal } from '@saude/score-engine';
import { sql } from 'kysely';
import { type Efeitos, efeitosVazios, juntarEfeitos } from './efeitos';

type Linha = { empresa_id: string | null; usuario_id: string | null; quando: Date | string | null };

/** Transforma linhas (antes e depois de um UPDATE) em pares de métrica. Sem empresa não há métrica. */
function paresDe(linhas: Linha[], fuso: string): Efeitos['pares'] {
  return linhas
    .filter((l): l is Linha & { empresa_id: string; quando: Date | string } => !!l.empresa_id && !!l.quando)
    .map((l) => ({
      empresa_id: l.empresa_id,
      usuario_id: l.usuario_id ?? SEM_VINCULO,
      dia: diaLocal(new Date(l.quando), fuso),
    }));
}

/**
 * Mensagens e atendimentos que chegaram antes do cadastro ficaram "sem vínculo". Ao cadastrar o telefone,
 * passam para o usuário certo. Devolve o par antigo (empresa antiga + _sem_vinculo) e o novo de cada
 * mudança, para o recálculo zerar a linha antiga (senão a empresa conta a mensagem duas vezes).
 */
export async function revincularMensagens(db: Banco, telefones: string[], fuso: string): Promise<Efeitos> {
  if (telefones.length === 0) return efeitosVazios();
  const msgs = await sql<{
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
    RETURNING a.empresa_antiga, a.empresa_id, a.usuario_id, a.enviada_em`.execute(db);

  const atd = await sql<{
    empresa_id: string | null;
    usuario_antigo: string | null;
    usuario_id: string;
    inicio_em: Date | null;
  }>`
    WITH alvo AS (
      SELECT DISTINCT ON (atendimento_ref) atendimento_ref, usuario_id
        FROM mensagens
       WHERE telefone = ANY(${telefones}::text[]) AND lado = 'cliente' AND usuario_id IS NOT NULL
       ORDER BY atendimento_ref, enviada_em
    ),
    antes AS (
      SELECT t.atendimento_ref, t.usuario_id AS usuario_antigo
        FROM atendimentos t JOIN alvo a ON a.atendimento_ref = t.atendimento_ref
       WHERE t.usuario_id IS NULL
    )
    UPDATE atendimentos t SET usuario_id = a.usuario_id
      FROM alvo a JOIN antes b ON b.atendimento_ref = a.atendimento_ref
     WHERE t.atendimento_ref = a.atendimento_ref
    RETURNING t.empresa_id, b.usuario_antigo, t.usuario_id, t.inicio_em`.execute(db);

  const pares = [
    ...paresDe(
      msgs.rows.map((l) => ({ empresa_id: l.empresa_antiga, usuario_id: null, quando: l.enviada_em })),
      fuso,
    ),
    ...paresDe(
      msgs.rows.map((l) => ({ empresa_id: l.empresa_id, usuario_id: l.usuario_id, quando: l.enviada_em })),
      fuso,
    ),
    ...paresDe(
      atd.rows.map((l) => ({ empresa_id: l.empresa_id, usuario_id: l.usuario_antigo, quando: l.inicio_em })),
      fuso,
    ),
    ...paresDe(
      atd.rows.map((l) => ({ empresa_id: l.empresa_id, usuario_id: l.usuario_id, quando: l.inicio_em })),
      fuso,
    ),
  ];
  return juntarEfeitos({ pares, saude: { usuarios: [], empresas: [] } });
}

/**
 * Grupo recém-associado a uma empresa: mensagens e atendimentos de números desconhecidos nele passam a
 * contar para ela. Antes não tinham empresa (não havia par de métrica), então só há par novo.
 */
export async function vincularMensagensDoGrupo(
  db: Banco,
  jid: string,
  empresaId: string,
  fuso: string,
): Promise<Efeitos> {
  const r = await sql<{ enviada_em: Date; usuario_id: string | null }>`
    UPDATE mensagens SET empresa_id = ${empresaId}
    WHERE conversa_id = ${jid} AND lado = 'cliente' AND empresa_id IS NULL
    RETURNING enviada_em, usuario_id`.execute(db);
  const a = await sql<{ inicio_em: Date | null; usuario_id: string | null }>`
    UPDATE atendimentos SET empresa_id = ${empresaId}
    WHERE conversa_id = ${jid} AND empresa_id IS NULL
    RETURNING inicio_em, usuario_id`.execute(db);
  return juntarEfeitos({
    pares: paresDe(
      [
        ...r.rows.map((l) => ({ empresa_id: empresaId, usuario_id: l.usuario_id, quando: l.enviada_em })),
        ...a.rows.map((l) => ({ empresa_id: empresaId, usuario_id: l.usuario_id, quando: l.inicio_em })),
      ],
      fuso,
    ),
    saude: { usuarios: [], empresas: [empresaId] },
  });
}

/** Cria ou atualiza o grupo; com empresa, liga as mensagens dele e fecha a pendência do grupo. */
export async function salvarGrupo(
  db: Banco,
  g: { jid: string; nome: string | null; empresa_id: string | null },
  fuso: string,
): Promise<Efeitos> {
  await db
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
  if (!g.empresa_id) return efeitosVazios();
  const efeitos = await vincularMensagensDoGrupo(db, g.jid, g.empresa_id, fuso);
  await db
    .updateTable('pendencias_cadastro')
    .set({ status: 'resolvida', resolucao: 'empresa_definida', resolvida_em: new Date() })
    .where('grupo_jid', '=', g.jid)
    .where('motivo', '=', 'empresa_nao_encontrada')
    .where('status', '=', 'aberta')
    .execute();
  return efeitos;
}

/**
 * Usuário mudou de empresa: mensagens, atendimentos e tickets dele vão junto. Devolve os pares da
 * empresa antiga (zerados no recálculo) e os da nova.
 */
export async function moverUsuarioDeEmpresa(
  db: Banco,
  usuarioId: string,
  empresaNova: string,
  fuso: string,
): Promise<Efeitos> {
  const u = await db
    .selectFrom('usuarios')
    .select(['empresa_id'])
    .where('id', '=', usuarioId)
    .executeTakeFirst();
  if (!u) return efeitosVazios();
  const antiga = u.empresa_id;
  await db
    .updateTable('usuarios')
    .set({ empresa_id: empresaNova, atualizado_em: new Date() })
    .where('id', '=', usuarioId)
    .execute();
  if (antiga === empresaNova) return efeitosVazios();
  const m = await sql<{ enviada_em: Date }>`
    UPDATE mensagens SET empresa_id = ${empresaNova}
     WHERE usuario_id = ${usuarioId} AND empresa_id IS DISTINCT FROM ${empresaNova}
    RETURNING enviada_em`.execute(db);
  const a = await sql<{ inicio_em: Date | null }>`
    UPDATE atendimentos SET empresa_id = ${empresaNova}
     WHERE usuario_id = ${usuarioId} AND empresa_id IS DISTINCT FROM ${empresaNova}
    RETURNING inicio_em`.execute(db);
  const t = await sql<{ criado_em: Date }>`
    UPDATE tickets SET empresa_id = ${empresaNova}
     WHERE usuario_id = ${usuarioId} AND empresa_id IS DISTINCT FROM ${empresaNova}
    RETURNING criado_em`.execute(db);
  if (t.rows.length) await tickets.recalcularTicketEmpresas(db);
  const quando = [
    ...m.rows.map((r) => r.enviada_em),
    ...a.rows.map((r) => r.inicio_em),
    ...t.rows.map((r) => r.criado_em),
  ];
  return juntarEfeitos({
    pares: paresDe(
      quando.flatMap((q) => [
        { empresa_id: antiga, usuario_id: usuarioId, quando: q },
        { empresa_id: empresaNova, usuario_id: usuarioId, quando: q },
      ]),
      fuso,
    ),
    saude: { usuarios: [usuarioId], empresas: [antiga, empresaNova] },
  });
}
