import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from './cliente';

export type NivelLog = 'info' | 'aviso' | 'erro';
export interface LinhaLog {
  id: string;
  nivel: NivelLog;
  origem: string;
  mensagem: string;
  detalhes: unknown;
  enviado_por: string | null;
  ocorrido_em: string;
  recebido_em: string;
}
export interface ResumoLogs {
  origens: { origem: string; total: number; erros: number; ultimo: string }[];
  erros_24h: number;
}

export type Luz = 'verde' | 'amarelo' | 'vermelho' | 'cinza';
export interface Integracao {
  id: string;
  nome: string;
  descricao: string;
  luz: Luz;
  motivo: string;
  ultimo: string | null;
}

export const useIntegracoes = () =>
  useQuery({
    queryKey: ['integracoes'],
    queryFn: () => api<Integracao[]>('/painel/integracoes'),
    refetchInterval: 5 * 60_000,
  });

export const useResumoLogs = () =>
  useQuery({
    queryKey: ['logs', 'resumo'],
    queryFn: () => api<ResumoLogs>('/logs/resumo'),
    refetchInterval: 60_000,
  });

const POR_PAGINA = 100;

export function useLogs(f: { nivel?: string; origem?: string; q?: string }) {
  return useInfiniteQuery({
    queryKey: ['logs', 'lista', f],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limite: String(POR_PAGINA) });
      if (f.nivel) p.set('nivel', f.nivel);
      if (f.origem) p.set('origem', f.origem);
      if (f.q) p.set('q', f.q);
      if (pageParam) p.set('antes', pageParam);
      return api<LinhaLog[]>(`/logs?${p}`);
    },
    getNextPageParam: (ultima) => (ultima.length === POR_PAGINA ? ultima.at(-1)?.id : undefined),
    refetchInterval: 30_000,
  });
}
