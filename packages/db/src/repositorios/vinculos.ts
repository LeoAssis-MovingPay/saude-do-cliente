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
  /** Nomes ou ids das organizações do JSM. */
  organizacoes?: string[] | undefined;
  /** customer:<customers_id>, quando quem envia já sabe a empresa. */
  empresa_ref?: string | undefined;
}

export interface VinculoJira {
  usuario_id: string | null;
  empresa_id: string | null;
  origem: 'empresa_ref' | 'usuario' | 'organizacao' | null;
}

/**
 * Resolve o solicitante de um ticket. Ordem: empresa_ref → conta Jira → e-mail → organização.
 * Quando vem empresa_ref e o usuário é de outra empresa, vale a empresa_ref (sem usuário).
 * Devolve um resolvedor síncrono para usar em lote depois de 4 consultas.
 */
export async function criarResolvedorJira(db: Banco, solicitantes: SolicitanteJira[]) {
  const contas = [...new Set(solicitantes.map((s) => s.jira_account_id).filter((v): v is string => !!v))];
  const emails = [
    ...new Set(solicitantes.map((s) => s.email?.toLowerCase()).filter((v): v is string => !!v)),
  ];
  const orgs = [...new Set(solicitantes.flatMap((s) => s.organizacoes ?? []).filter((v) => !!v))];
  const customers = [
    ...new Set(
      solicitantes.map((s) => s.empresa_ref?.replace(/^customer:/, '')).filter((v): v is string => !!v),
    ),
  ];

  const [porConta, porEmail, porOrg, porCustomer] = await Promise.all([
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
    customers.length
      ? db
          .selectFrom('empresas')
          .select(['customer_id', 'id'])
          .where('customer_id', 'in', customers)
          .execute()
      : Promise.resolve([]),
  ]);
  const mConta = new Map(porConta.map((u) => [u.jira_account_id as string, u]));
  const mEmail = new Map(porEmail.map((u) => [u.email as string, u]));
  const mOrg = new Map(porOrg.map((e) => [e.jira_organizacao as string, e.id]));
  const mCustomer = new Map(porCustomer.map((e) => [e.customer_id as string, e.id]));

  return (s: SolicitanteJira): VinculoJira => {
    const u =
      (s.jira_account_id && mConta.get(s.jira_account_id)) || (s.email && mEmail.get(s.email.toLowerCase()));
    const porRef = s.empresa_ref ? mCustomer.get(s.empresa_ref.replace(/^customer:/, '')) : undefined;
    if (porRef)
      return {
        usuario_id: u && u.empresa_id === porRef ? u.id : null,
        empresa_id: porRef,
        origem: 'empresa_ref',
      };
    if (u) return { usuario_id: u.id, empresa_id: u.empresa_id, origem: 'usuario' };
    const org = (s.organizacoes ?? []).map((o) => mOrg.get(o)).find(Boolean);
    return { usuario_id: null, empresa_id: org ?? null, origem: org ? 'organizacao' : null };
  };
}

export async function motivosAtivos(db: Banco): Promise<Set<string>> {
  const linhas = await db.selectFrom('motivos').select('codigo').where('ativo', '=', true).execute();
  return new Set(linhas.map((l) => l.codigo));
}
