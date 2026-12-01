const BASE = '/api/v1';

export class ErroApi extends Error {
  constructor(
    public status: number,
    public corpo: unknown,
  ) {
    super(`API ${status}`);
  }
}

/** Token de desenvolvimento. Em produção, troque por sessão do SSO (cookie ou token do Keycloak). */
function cabecalhos(): HeadersInit {
  const token = import.meta.env.VITE_API_TOKEN as string | undefined;
  return { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) };
}

export async function api<T>(caminho: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${BASE}${caminho}`, { ...init, headers: { ...cabecalhos(), ...init?.headers } });
  const corpo = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new ErroApi(r.status, corpo);
  return corpo as T;
}
