import { z } from 'zod';

/** O que a rotina `uso` do grok-servidor atualiza. Os botões da tela Logs pedem; o servidor busca o pedido e roda. */
export const IdRotina = z.enum(['tpv', 'registradora']);
export type IdRotina = z.infer<typeof IdRotina>;

/** "tudo" pede as duas e relê do zero, em vez de só o que falta. */
export const PedirRotina = z.object({ id: z.enum(['tpv', 'registradora', 'tudo']) });
export type PedirRotina = z.infer<typeof PedirRotina>;

export const AndamentoRotina = z.object({
  id: IdRotina,
  situacao: z.enum(['rodando', 'ok', 'erro']),
  progresso: z.number().int().min(0).max(100).nullable().default(null),
  /** Frase para a tela. Sem usuário, senha nem endereço. */
  mensagem: z.string().trim().max(300).nullable().default(null),
});
export type AndamentoRotina = z.infer<typeof AndamentoRotina>;
