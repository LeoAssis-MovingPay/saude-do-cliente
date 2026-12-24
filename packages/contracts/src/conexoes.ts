import { z } from 'zod';

/** Bancos que a rotina `uso` do grok-servidor lê. O painel não conecta neles: quem verifica é o servidor. */
export const IdConexao = z.enum(['mysql', 'mongodb']);
export type IdConexao = z.infer<typeof IdConexao>;

export const LoteConexoes = z.object({
  itens: z
    .array(
      z.object({
        id: IdConexao,
        ok: z.boolean(),
        latencia_ms: z.number().int().nonnegative().nullable().default(null),
        /** Motivo da falha em frase curta. Sem usuário, senha nem endereço: todo mundo que entra no painel lê. */
        erro: z.string().trim().max(200).nullable().default(null),
        /** true quando a rotina leu e mandou dados deste banco, e não só conferiu a conexão. */
        leu_dados: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(2),
});
export type LoteConexoes = z.infer<typeof LoteConexoes>;
