import { z } from 'zod';

/**
 * Rotina `encerrar` do grok-servidor: relê o que está parado e diz o que já acabou.
 * Quem decide o que fazer com a resposta é o painel, pelas regras da tela Regras > Encerramento.
 */
export const MotivoEncerramento = z.enum(['respondida', 'agradecimento', 'antiga', 'apagada']);
export type MotivoEncerramento = z.infer<typeof MotivoEncerramento>;

const texto = (max: number) => z.string().trim().min(1).max(max);
const quando = z.string().datetime({ offset: true });

export const RevisaoPronta = z.object({
  /** Conversas de Sem resposta que não esperam mais ninguém. */
  conversas: z
    .array(
      z.object({
        conversa_ref: texto(80),
        /** Última mensagem que a rotina leu: se já chegou outra depois, o painel não encerra. */
        ultima_msg_ref: texto(128).nullable(),
        ultima_em: quando.nullable(),
        motivo: MotivoEncerramento,
        texto: texto(400),
      }),
    )
    .max(1000)
    .default([]),
  /** Demandas do WhatsApp relidas. resolvida: false tira uma sugestão antiga que não vale mais. */
  demandas: z
    .array(
      z.object({
        id: texto(80),
        resolvida: z.boolean(),
        motivo: texto(400),
        trechos: z
          .array(
            z.object({
              quando,
              autor: z.string().trim().max(120).nullable(),
              lado: z.enum(['cliente', 'suporte']),
              texto: texto(1000),
            }),
          )
          .max(5)
          .default([]),
      }),
    )
    .max(500)
    .default([]),
  /** Último lote da rodada. */
  fim: z.boolean().default(false),
});
export type RevisaoPronta = z.infer<typeof RevisaoPronta>;

export type SugestaoEncerrar = Pick<RevisaoPronta['demandas'][number], 'motivo' | 'trechos'> & { em: string };

/** O que fazer com uma demanda que a rotina diz que está resolvida. */
export function acaoDaRevisao(
  modo: 'sugerir' | 'sem_dono' | 'todas',
  d: { dono_id: string | null },
): 'concluir' | 'sugerir' {
  if (modo === 'todas' || (modo === 'sem_dono' && !d.dono_id)) return 'concluir';
  return 'sugerir';
}
