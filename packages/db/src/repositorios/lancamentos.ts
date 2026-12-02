import { sql } from 'kysely';
import type { Banco } from '../conexao';

export interface LancamentoRecente {
  tipo: 'atrito' | 'interacao' | 'nota' | 'elogio' | 'feedback';
  id: string;
  empresa_id: string;
  empresa_nome: string;
  usuario_id: string | null;
  usuario_nome: string | null;
  titulo: string;
  detalhe: string | null;
  quando: string;
  por: string | null;
}

/** Últimos lançamentos manuais (atritos, interações, notas, elogios), do mais novo para o mais antigo. */
export async function listarRecentes(
  db: Banco,
  f: { empresa_id?: string; usuario_id?: string; limite?: number },
): Promise<LancamentoRecente[]> {
  const emp = f.empresa_id ?? null;
  const usr = f.usuario_id ?? null;
  const r = await sql<LancamentoRecente>`
    WITH l AS (
      SELECT 'atrito' AS tipo, id, empresa_id, usuario_id, titulo,
             gravidade || coalesce(' · ' || descricao, '') AS detalhe, ocorrido_em AS quando, criado_por AS por
        FROM atritos WHERE origem = 'manual'
      UNION ALL
      SELECT 'interacao', atendimento_ref, empresa_id, usuario_id, canal || ' · ' || motivo,
             resumo, inicio_em, criado_por
        FROM atendimentos WHERE canal <> 'whatsapp' AND empresa_id IS NOT NULL
      UNION ALL
      SELECT 'nota', id, empresa_id, usuario_id, left(texto, 140), NULL, criado_em, autor FROM notas
      UNION ALL
      SELECT tipo, id, empresa_id, usuario_id, left(texto, 140), canal, ocorrido_em, criado_por FROM elogios
    )
    SELECT l.tipo, l.id, l.empresa_id, e.nome AS empresa_nome, l.usuario_id, u.nome AS usuario_nome,
           l.titulo, l.detalhe, l.quando::text AS quando, l.por
      FROM l
      JOIN empresas e ON e.id = l.empresa_id
      LEFT JOIN usuarios u ON u.id = l.usuario_id
     WHERE (${emp}::text IS NULL OR l.empresa_id = ${emp})
       AND (${usr}::text IS NULL OR l.usuario_id = ${usr})
     ORDER BY l.quando DESC NULLS LAST
     LIMIT ${f.limite ?? 30}`.execute(db);
  return r.rows;
}
