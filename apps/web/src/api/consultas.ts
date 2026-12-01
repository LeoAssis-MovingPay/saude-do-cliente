import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './cliente';
import type { DetalheEmpresa, DetalheUsuario, EmpresaLista, SugestaoPendente, VisaoGeral } from './tipos';

/** Uma função por recurso: as telas não sabem de URL nem de fetch. */
export const useVisaoGeral = () =>
  useQuery({ queryKey: ['visao-geral'], queryFn: () => api<VisaoGeral>('/painel/visao-geral') });

export const useEmpresas = (busca: string, faixa: string) =>
  useQuery({
    queryKey: ['empresas', busca, faixa],
    queryFn: () => api<EmpresaLista[]>(`/painel/empresas?${new URLSearchParams({ busca, faixa })}`),
    placeholderData: (anterior) => anterior,
  });

export const useEmpresa = (id: string, dias: number) =>
  useQuery({
    queryKey: ['empresa', id, dias],
    queryFn: () => api<DetalheEmpresa>(`/painel/empresas/${id}?dias=${dias}`),
  });

export const useUsuario = (id: string, dias: number) =>
  useQuery({
    queryKey: ['usuario', id, dias],
    queryFn: () => api<DetalheUsuario>(`/painel/usuarios/${id}?dias=${dias}`),
  });

export const useSugestoes = () =>
  useQuery({ queryKey: ['sugestoes'], queryFn: () => api<SugestaoPendente[]>('/sugestoes') });

export function useDecidirSugestao() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      decisao,
      dados,
    }: { id: string; decisao: 'aprovar' | 'rejeitar'; dados?: Record<string, unknown> }) =>
      api(`/sugestoes/${id}/${decisao}`, { method: 'POST', body: JSON.stringify(dados ?? {}) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sugestoes'] });
      void qc.invalidateQueries({ queryKey: ['visao-geral'] });
    },
  });
}

export function useCriarAtrito() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: {
      empresa_id: string;
      usuario_id?: string | null;
      tipo: string;
      gravidade: string;
      titulo: string;
      descricao?: string;
      ocorrido_em: string;
    }) => api('/painel/atritos', { method: 'POST', body: JSON.stringify(a) }),
    onSuccess: (_d, a) => void qc.invalidateQueries({ queryKey: ['empresa', a.empresa_id] }),
  });
}
