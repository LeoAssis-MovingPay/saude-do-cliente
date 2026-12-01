import type { Banco } from '../conexao';

export interface Vinculo {
  usuario_id: string;
  empresa_id: string;
}

/** Telefone (E.164) → usuário e empresa. Telefones desconhecidos ficam fora do mapa. */
export async function resolverTelefones(db: Banco, telefones: string[]): Promise<Map<string, Vinculo>> {
  const unicos = [...new Set(telefones)];
  if (unicos.length === 0) return new Map();
  const linhas = await db
    .selectFrom('usuarios')
    .select(['telefone', 'id as usuario_id', 'empresa_id'])
    .where('telefone', 'in', unicos)
    .where('ativo', '=', true)
    .execute();
  return new Map(
    linhas.map((l) => [l.telefone as string, { usuario_id: l.usuario_id, empresa_id: l.empresa_id }]),
  );
}

/** JID do grupo → empresa. */
export async function resolverGrupos(db: Banco, jids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(jids)];
  if (unicos.length === 0) return new Map();
  const linhas = await db
    .selectFrom('grupos')
    .select(['jid', 'empresa_id'])
    .where('jid', 'in', unicos)
    .where('empresa_id', 'is not', null)
    .execute();
  return new Map(linhas.map((l) => [l.jid, l.empresa_id as string]));
}

export interface SolicitanteJira {
  jira_account_id?: string | undefined;
  email?: string | undefined;
  organizacao?: string | undefined;
}

/**
 * Resolve o solicitante de um ticket: conta Jira → e-mail → organização (só empresa).
 * Devolve um resolvedor síncrono para usar em lote depois de 3 consultas.
 */
export async function criarResolvedorJira(db: Banco, solicitantes: SolicitanteJira[]) {
  const contas = [...new Set(solicitantes.map((s) => s.jira_account_id).filter((v): v is string => !!v))];
  const emails = [
    ...new Set(solicitantes.map((s) => s.email?.toLowerCase()).filter((v): v is string => !!v)),
  ];
  const orgs = [...new Set(solicitantes.map((s) => s.organizacao).filter((v): v is string => !!v))];

  const [porConta, porEmail, porOrg] = await Promise.all([
    contas.length
      ? db
          .selectFrom('usuarios')
          .select(['jira_account_id', 'id', 'empresa_id'])
          .where('jira_account_id', 'in', contas)
          .execute()
      : Promise.resolve([]),
    emails.length
      ? db
          .selectFrom('usuarios')
          .select((eb) => [eb.fn('lower', ['email']).as('email'), 'id', 'empresa_id'])
          .where((eb) => eb(eb.fn('lower', ['email']), 'in', emails))
          .execute()
      : Promise.resolve([]),
    orgs.length
      ? db
          .selectFrom('empresas')
          .select(['jira_organizacao', 'id'])
          .where('jira_organizacao', 'in', orgs)
          .execute()
      : Promise.resolve([]),
  ]);
  const mConta = new Map(porConta.map((u) => [u.jira_account_id as string, u]));
  const mEmail = new Map(porEmail.map((u) => [u.email as string, u]));
  const mOrg = new Map(porOrg.map((e) => [e.jira_organizacao as string, e.id]));

  return (s: SolicitanteJira): { usuario_id: string | null; empresa_id: string | null } => {
    const u =
      (s.jira_account_id && mConta.get(s.jira_account_id)) || (s.email && mEmail.get(s.email.toLowerCase()));
    if (u) return { usuario_id: u.id, empresa_id: u.empresa_id };
    return { usuario_id: null, empresa_id: (s.organizacao && mOrg.get(s.organizacao)) || null };
  };
}

export async function motivosAtivos(db: Banco): Promise<Set<string>> {
  const linhas = await db.selectFrom('motivos').select('codigo').where('ativo', '=', true).execute();
  return new Set(linhas.map((l) => l.codigo));
}
