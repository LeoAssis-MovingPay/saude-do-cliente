import { z } from 'zod';

export const PapelConta = z.enum(['usuario', 'admin']);
export type PapelConta = z.infer<typeof PapelConta>;

const Email = z.string().trim().toLowerCase().email('e-mail inválido').max(200);
/** Mínimo 8 caracteres. */
export const Senha = z.string().min(8, 'a senha precisa de pelo menos 8 caracteres').max(200);
/** Foto como data URL de imagem (o navegador reduz antes de enviar). Até ~200 KB. */
const Foto = z
  .string()
  .max(280_000, 'foto grande demais')
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'foto precisa ser PNG, JPEG ou WEBP')
  .nullable();

export const Login = z.object({ email: Email, senha: z.string().min(1).max(200) });
export type Login = z.infer<typeof Login>;

/** O que o admin escreve por cima do texto do convite. */
const MensagemConvite = z
  .string()
  .trim()
  .max(1000, 'a mensagem pode ter até 1000 caracteres')
  .optional()
  .transform((v) => v || undefined);
export const EnviarConvite = z.object({ mensagem: MensagemConvite });
export type EnviarConvite = z.infer<typeof EnviarConvite>;

export const NovaConta = z.object({
  nome: z.string().trim().min(2).max(120),
  email: Email,
  papel: PapelConta.default('usuario'),
  /** Sem senha: o painel gera uma provisória e mostra uma vez; a pessoa troca no primeiro acesso. */
  senha: Senha.optional(),
  foto: Foto.optional(),
  mensagem: MensagemConvite,
});
export type NovaConta = z.infer<typeof NovaConta>;

export const AtualizarConta = z.object({
  nome: z.string().trim().min(2).max(120).optional(),
  email: Email.optional(),
  papel: PapelConta.optional(),
  ativo: z.boolean().optional(),
  foto: Foto.optional(),
});
export type AtualizarConta = z.infer<typeof AtualizarConta>;

/** Minha conta: nome e foto. */
export const AtualizarMinhaConta = z.object({
  nome: z.string().trim().min(2).max(120).optional(),
  foto: Foto.optional(),
});
export type AtualizarMinhaConta = z.infer<typeof AtualizarMinhaConta>;

export const TrocarSenha = z.object({ atual: z.string().min(1).max(200), nova: Senha });
export type TrocarSenha = z.infer<typeof TrocarSenha>;
