const BASE = '/api/v1';

export class ErroApi extends Error {
  constructor(
    public status: number,
    public corpo: unknown,
  ) {
    super(`API ${status}`);
  }
}

/** Token só para desenvolvimento (VITE_API_TOKEN). No painel de verdade vale o cookie do login. */
function cabecalhos(): HeadersInit {
  const token = import.meta.env.VITE_API_TOKEN as string | undefined;
  return { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) };
}

/** Avisado quando a sessão acaba (401) ou a senha provisória precisa ser trocada: o app mostra o login. */
export const EVENTO_SESSAO = 'saude:sessao';

export async function api<T>(caminho: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${BASE}${caminho}`, {
    ...init,
    credentials: 'same-origin',
    headers: { ...cabecalhos(), ...init?.headers },
  });
  const corpo = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (!r.ok) {
    const erro = (corpo as { erro?: string } | null)?.erro;
    if ((r.status === 401 && !caminho.startsWith('/auth/')) || erro === 'trocar_senha')
      window.dispatchEvent(new Event(EVENTO_SESSAO));
    throw new ErroApi(r.status, corpo);
  }
  return corpo as T;
}
