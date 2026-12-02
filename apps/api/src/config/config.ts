import { ConfigSync } from '@saude/contracts';
import { z } from 'zod';

const TokenServico = z.object({
  nome: z.string(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/, 'sha256 do token em hexadecimal'),
  escopos: z.array(z.string()).min(1),
});

const Env = ConfigSync.extend({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  PORT: z.coerce.number().int().default(3000),
  PAINEL_URL: z.string().url().default('http://localhost:5173'),
  FUSO: z.string().default('America/Sao_Paulo'),
  DB_MAX_CONEXOES: z.coerce.number().int().default(10),
  /** Base do Jira, para os links dos tickets na tela. */
  JIRA_URL: z.string().url().default('https://movingpay.atlassian.net'),
  /** E-mail (convite e redefinição de senha). Sem SMTP_HOST, o painel mostra a senha provisória na tela. */
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().default(465),
  /** force_tls = TLS direto (465, WorkMail); starttls = 587; off = sem TLS (só teste local). */
  SMTP_SECURITY: z.enum(['force_tls', 'starttls', 'off']).default('force_tls'),
  SMTP_USERNAME: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_FROM: z.string().default(''),
  SMTP_FROM_NAME: z.string().default('Saúde dos Clientes · MovingPay'),
  SMTP_AUTH_MECHANISM: z.enum(['Plain', 'Login', 'PLAIN', 'LOGIN']).default('Plain'),
  /** Duração da sessão do login, em horas. */
  SESSAO_HORAS: z.coerce.number().int().min(1).max(720).default(12),
  /** Domínio obrigatório dos e-mails das contas (vazio = qualquer). */
  CONTAS_DOMINIO: z.string().default('movingpay.com.br'),
  /** Cookie só por HTTPS. Ligue quando o painel estiver atrás de HTTPS. */
  COOKIE_SEGURO: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  API_TOKENS: z
    .string()
    .default('[]')
    .transform((s, ctx) => {
      try {
        return z.array(TokenServico).parse(JSON.parse(s));
      } catch (e) {
        ctx.addIssue({ code: 'custom', message: `API_TOKENS inválido: ${(e as Error).message}` });
        return z.NEVER;
      }
    }),
});

export type Config = z.infer<typeof Env>;
export type TokenServico = z.infer<typeof TokenServico>;

export function carregarConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = Env.safeParse(env);
  if (!r.success) {
    const erros = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuração inválida:\n${erros}`);
  }
  return r.data;
}

export const CONFIG = Symbol('CONFIG');
