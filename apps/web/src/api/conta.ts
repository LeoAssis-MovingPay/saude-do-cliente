import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErroApi, api } from './cliente';

export type Papel = 'usuario' | 'admin';

export interface Conta {
  id: string;
  nome: string;
  email: string;
  foto: string | null;
  papel: Papel;
  ativo: boolean;
  trocar_senha: boolean;
  ultimo_login_em: string | null;
  criado_por: string | null;
  criado_em: string;
  sessoes_ativas?: number;
}

/** Quem está usando o painel. Pelo token de desenvolvimento, id e e-mail vêm null. */
export interface Eu
  extends Omit<Conta, 'id' | 'email' | 'ativo' | 'ultimo_login_em' | 'criado_por' | 'criado_em'> {
  id: string | null;
  email: string | null;
  via: 'sessao' | 'token';
  escopos: string[];
}

export const useEu = () =>
  useQuery({
    queryKey: ['eu'],
    queryFn: () => api<Eu>('/auth/eu'),
    retry: (n, e) => !(e instanceof ErroApi && e.status === 401) && n < 1,
    staleTime: 60_000,
  });

/** Pode alterar dados (admin)? */
export function useAdmin(): boolean {
  const { data } = useEu();
  return data?.papel === 'admin';
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { email: string; senha: string }) =>
      api<Eu>('/auth/login', { method: 'POST', body: JSON.stringify(v) }),
    onSuccess: (eu) => {
      // não usar qc.clear(): ele solta a consulta que a tela de login observa e a tela não troca.
      // Grava quem entrou (a tela troca na hora) e manda reler o resto com a sessão nova.
      qc.setQueryData(['eu'], eu);
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'eu' });
    },
  });
}

export function useSair() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api('/auth/sair', { method: 'POST', body: '{}' }),
    onSettled: () => {
      qc.clear();
      window.location.assign('/');
    },
  });
}

export function useAtualizarEu() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { nome?: string; foto?: string | null }) =>
      api<Eu>('/auth/eu', { method: 'PUT', body: JSON.stringify(v) }),
    onSuccess: (eu) => qc.setQueryData(['eu'], eu),
  });
}

export function useTrocarSenha() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { atual: string; nova: string }) =>
      api('/auth/eu/senha', { method: 'PUT', body: JSON.stringify(v) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['eu'] }),
  });
}

// ---------- Gerência (admin) ----------

export const useContas = () => useQuery({ queryKey: ['contas'], queryFn: () => api<Conta[]>('/contas') });

function useAcaoConta<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['contas'] }),
  });
}

export const useCriarConta = () =>
  useAcaoConta(
    (v: {
      nome: string;
      email: string;
      papel: Papel;
      senha?: string;
      foto?: string | null;
      mensagem?: string;
    }) =>
      api<{ conta: Conta; senha_provisoria: string | null; convite_enviado: boolean; aviso?: string }>(
        '/contas',
        {
          method: 'POST',
          body: JSON.stringify(v),
        },
      ),
  );

export const useAtualizarConta = () =>
  useAcaoConta(
    ({
      id,
      ...m
    }: { id: string; nome?: string; email?: string; papel?: Papel; ativo?: boolean; foto?: string | null }) =>
      api<Conta>(`/contas/${id}`, { method: 'PUT', body: JSON.stringify(m) }),
  );

export const useRedefinirSenha = () =>
  useAcaoConta((id: string) =>
    api<{ senha_provisoria: string | null; email_enviado: boolean; aviso?: string }>(`/contas/${id}/senha`, {
      method: 'POST',
      body: '{}',
    }),
  );

/** Conta que ainda não entrou: manda o convite de novo (link novo). */
export const useReenviarConvite = () =>
  useAcaoConta(({ id, mensagem }: { id: string; mensagem?: string }) =>
    api<{ senha_provisoria: string | null; email_enviado: boolean; aviso?: string }>(
      `/contas/${id}/convite`,
      {
        method: 'POST',
        body: JSON.stringify({ mensagem }),
      },
    ),
  );

export const useEncerrarSessoes = () =>
  useAcaoConta((id: string) => api(`/contas/${id}/encerrar-sessoes`, { method: 'POST', body: '{}' }));

/** Lê uma imagem do disco e reduz para no máximo `lado` px (quadrado recortado no centro), em JPEG. */
export function reduzirFoto(arquivo: File, lado = 160): Promise<string> {
  return new Promise((ok, falha) => {
    const img = new Image();
    const url = URL.createObjectURL(arquivo);
    img.onload = () => {
      const m = Math.min(img.width, img.height);
      const c = document.createElement('canvas');
      c.width = lado;
      c.height = lado;
      const ctx = c.getContext('2d');
      if (!ctx) return falha(new Error('sem canvas'));
      ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, lado, lado);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => falha(new Error('imagem inválida'));
    img.src = url;
  });
}

// ---------- links por e-mail (convite e esqueci minha senha) ----------

export const useConfigLogin = () =>
  useQuery({
    queryKey: ['config-login'],
    queryFn: () => api<{ email: boolean }>('/auth/config'),
    staleTime: 300_000,
  });

export const useEsqueci = () =>
  useMutation({
    mutationFn: (email: string) =>
      api<{ ok: boolean; email_configurado: boolean }>('/auth/esqueci', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
  });

export const useLink = (token: string) =>
  useQuery({
    queryKey: ['link', token],
    queryFn: () =>
      api<{ nome: string; email: string; tipo: 'convite' | 'redefinir' }>(
        `/auth/link/${encodeURIComponent(token)}`,
      ),
    enabled: !!token,
    retry: false,
  });

export function useDefinirSenha() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { token: string; senha: string }) =>
      api<Eu>('/auth/definir-senha', { method: 'POST', body: JSON.stringify(v) }),
    onSuccess: (eu) => {
      qc.setQueryData(['eu'], eu);
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'eu' });
    },
  });
}
