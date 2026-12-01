import { z } from 'zod';

/**
 * Lista inicial de motivos. A lista viva fica na tabela `motivos` (GET /motivos);
 * esta constante serve de seed e de referência para testes.
 */
export const MOTIVOS_PADRAO = [
  { codigo: 'repasse', descricao: 'Repasse, liquidação, lote atrasado ou com valor errado' },
  { codigo: 'conciliacao', descricao: 'Divergência entre vendas, taxas (MDR) e extrato' },
  { codigo: 'agenda_recebiveis', descricao: 'Agenda, registradora, antecipação, gravames' },
  { codigo: 'cancelamento_estorno', descricao: 'Cancelamento, estorno, chargeback' },
  { codigo: 'acesso', descricao: 'Login, senha, permissão, usuário bloqueado' },
  { codigo: 'bug', descricao: 'Erro de sistema, comportamento inesperado' },
  { codigo: 'integracao', descricao: 'API, webhook, arquivo de retorno' },
  { codigo: 'cadastro', descricao: 'Cadastro de estabelecimento ou dados da empresa' },
  { codigo: 'duvida_operacional', descricao: 'Como fazer algo, sem erro envolvido' },
  { codigo: 'atendimento', descricao: 'Reclamação sobre o próprio suporte (demora, retorno)' },
  { codigo: 'outros', descricao: 'Nada acima encaixa (sempre com sugestão de motivo)' },
] as const;

/** Código de motivo: minúsculas, sem acento, com underscore. A existência é validada contra o banco. */
export const CodigoMotivo = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,39}$/, 'motivo deve ser um código da lista oficial');

export const Motivo = z.object({ codigo: CodigoMotivo, descricao: z.string(), ativo: z.boolean() });
export type Motivo = z.infer<typeof Motivo>;
