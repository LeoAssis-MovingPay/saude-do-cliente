import { carregarEnvLocal, contas, criarBanco } from '@saude/db';
import { hashSenha, senhaProvisoria } from '../comum/senha';

/**
 * Cria uma conta do painel (o primeiro admin, por exemplo) ou redefine a senha de uma que já existe.
 * A senha provisória aparece uma vez aqui; no primeiro acesso a pessoa é obrigada a trocar.
 *
 *   docker compose run --rm api node dist/scripts/criar-conta.js --email leonardo.ribeiro@movingpay.com.br --nome "Leo" --admin
 *   docker compose run --rm api node dist/scripts/criar-conta.js --email fulano@movingpay.com.br --redefinir
 */
function arg(nome: string) {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  carregarEnvLocal();
  const email = arg('email')?.trim().toLowerCase();
  const nome = arg('nome')?.trim();
  const admin = process.argv.includes('--admin');
  const redefinir = process.argv.includes('--redefinir');
  if (!email || !email.includes('@') || (!redefinir && !nome)) {
    console.error(
      'uso: criar-conta.js --email <e-mail> --nome "<nome>" [--admin]   |   --email <e-mail> --redefinir',
    );
    process.exit(2);
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definida');
  const db = criarBanco({ url, maxConexoes: 1, aplicacao: 'criar-conta' });
  try {
    const senha = senhaProvisoria();
    const existe = await contas.porEmail(db, email);
    if (existe) {
      if (!redefinir) throw new Error(`já existe conta com ${email}; use --redefinir para gerar outra senha`);
      await contas.atualizar(db, existe.id, {
        senha_hash: await hashSenha(senha),
        trocar_senha: true,
        ativo: true,
        ...(admin ? { papel: 'admin' as const } : {}),
      });
      await contas.encerrarSessoesDaConta(db, existe.id);
      console.log(`senha redefinida para ${email} (${admin ? 'admin' : existe.papel})`);
    } else {
      if (redefinir) throw new Error(`não existe conta com ${email}`);
      await contas.criar(db, {
        nome: nome as string,
        email,
        papel: admin ? 'admin' : 'usuario',
        foto: null,
        senha_hash: await hashSenha(senha),
        trocar_senha: true,
        criado_por: 'script',
      });
      console.log(`conta criada: ${email} (${admin ? 'admin' : 'usuario'})`);
    }
    console.log(`senha provisória (aparece só agora; troque no primeiro acesso): ${senha}`);
  } finally {
    await db.destroy();
  }
}

if (require.main === module)
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
