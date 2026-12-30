import type { RegrasUso, ResolverPendencias, ResultadoImportacao, SimularUso } from '@saude/contracts';
import type { ConfigScore } from '@saude/score-engine';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from './cliente';
import type {
  AndamentoRecalculo,
  CarteiraRegistradora,
  CarteiraTpv,
  ContagemSugestoes,
  DetalheEmpresa,
  DetalheTicket,
  DetalheUsuario,
  EmpresaCadastro,
  EmpresaLista,
  GrupoEmpresas,
  Inicio,
  LancamentoRecente,
  Motivo,
  PaginaPendencias,
  PaginaTickets,
  PaginaUsuarios,
  PainelRegras,
  PainelTpv,
  RotinaDoServidor,
  SaudeFonteDados,
  SimulacaoUso,
  StatusSugestao,
  SugestaoPendente,
  UrsDaEmpresa,
  UsuarioCadastro,
  VisaoGeral,
} from './tipos';

/** Uma função por recurso: as telas não sabem de URL nem de fetch. */
export const useVisaoGeral = () =>
  useQuery({ queryKey: ['visao-geral'], queryFn: () => api<VisaoGeral>('/painel/visao-geral') });

/** Empresas de uma aba: normais, ocultas ou internas (cada empresa está em uma só). */
export const useEmpresas = (busca: string, faixa: string, grupo: GrupoEmpresas = 'normais') =>
  useQuery({
    queryKey: ['empresas', busca, faixa, grupo],
    queryFn: () =>
      api<EmpresaLista[]>(
        `/painel/empresas?${new URLSearchParams({
          busca,
          faixa,
          ocultas: String(grupo === 'ocultas'),
          internas: String(grupo === 'internas'),
        })}`,
      ),
    placeholderData: (anterior) => anterior,
  });

/** Marcar (ou desmarcar) empresas como internas da MovingPay. */
export function useMarcarInternas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { ids: string[]; interna: boolean }) =>
      api<{ alteradas: number }>('/painel/empresas/interna', { method: 'POST', body: JSON.stringify(v) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['empresas'] });
      void qc.invalidateQueries({ queryKey: ['empresa'] });
      void qc.invalidateQueries({ queryKey: ['cad-empresas'] });
      void qc.invalidateQueries({ queryKey: ['inicio'] });
      void qc.invalidateQueries({ queryKey: ['visao-geral'] });
    },
  });
}

/** Ocultar empresas da lista e da visão geral (ou mostrar de novo). */
export function useOcultarEmpresas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { ids: string[]; oculta: boolean; motivo?: string }) =>
      api<{ alteradas: number }>('/painel/empresas/ocultar', { method: 'POST', body: JSON.stringify(v) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['empresas'] });
      void qc.invalidateQueries({ queryKey: ['inicio'] });
      void qc.invalidateQueries({ queryKey: ['visao-geral'] });
    },
  });
}

export const useEmpresa = (id: string, dias: number) =>
  useQuery({
    queryKey: ['empresa', id, dias],
    queryFn: () => api<DetalheEmpresa>(`/painel/empresas/${id}?dias=${dias}`),
  });

export const useUrsDaEmpresa = (id: string) =>
  useQuery({
    // embaixo de 'suporte': criar ou fechar demanda relê a página
    queryKey: ['suporte', 'urs', id],
    queryFn: () => api<UrsDaEmpresa>(`/painel/empresas/${id}/registradora`),
  });

export const useUsuario = (id: string, dias: number) =>
  useQuery({
    queryKey: ['usuario', id, dias],
    queryFn: () => api<DetalheUsuario>(`/painel/usuarios/${id}?dias=${dias}`),
  });

/** Pendentes (padrão) ou o histórico de aprovadas/rejeitadas, mais recentes primeiro. */
export const useSugestoes = (f: { status?: StatusSugestao; tipo?: string; busca?: string } = {}) =>
  useQuery({
    queryKey: ['sugestoes', f.status ?? 'pendente', f.tipo ?? '', f.busca ?? ''],
    queryFn: () => {
      const p = new URLSearchParams({ status: f.status ?? 'pendente' });
      if (f.tipo) p.set('tipo', f.tipo);
      if (f.busca) p.set('busca', f.busca);
      return api<SugestaoPendente[]>(`/sugestoes?${p}`);
    },
    placeholderData: (anterior) => anterior,
  });

export const useContagemSugestoes = () =>
  useQuery({
    queryKey: ['sugestoes', 'contagem'],
    queryFn: () => api<ContagemSugestoes>('/sugestoes/contagem'),
  });

/** Saúde de uma fonte: lotes, rejeitados, o que está parado há mais de `dias`. */
export const useSaudeFonte = (fonte: string, dias: number) =>
  useQuery({
    queryKey: ['saude-fonte', fonte, dias],
    queryFn: () => api<SaudeFonteDados>(`/sync/saude/${fonte}?dias=${dias}`),
    placeholderData: (anterior) => anterior,
    refetchInterval: 60_000,
  });

/** TPV e registradora: quem atualiza é o servidor. Consulta mais vezes enquanto algo está na fila ou rodando. */
export function useRotinas() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['rotinas'],
    queryFn: () => api<RotinaDoServidor[]>('/painel/rotinas'),
    refetchInterval: (x) =>
      x.state.data?.some((r) => r.estado === 'rodando' || r.estado === 'na_fila') ? 10_000 : 60_000,
  });
  // terminou: as telas que mostram esses dados buscam de novo
  const prontos = q.data?.map((r) => r.ok_em ?? '').join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando alguma termina
  useEffect(() => {
    if (!prontos) return;
    for (const k of ['tpv', 'registradora', 'simulacao', 'integracoes'])
      void qc.invalidateQueries({ queryKey: [k] });
  }, [prontos]);
  return q;
}

export function usePedirRotina() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: 'tpv' | 'registradora' | 'tudo') =>
      api<RotinaDoServidor[]>('/painel/rotinas/rodar', { method: 'POST', body: JSON.stringify({ id }) }),
    onSuccess: (d) => qc.setQueryData(['rotinas'], d),
  });
}

/** Recalcular a saúde de todos agora (e, com metricas_dias, refazer as métricas do período antes). */
export function useRecalcularSaude() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { metricas_dias: number }) =>
      api<AndamentoRecalculo>('/saude/recalcular', { method: 'POST', body: JSON.stringify(v) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['recalculo'] }),
  });
}

/** Andamento do recálculo; consulta a cada 3 s enquanto `ativo`. */
export const useAndamentoRecalculo = (ativo: boolean) =>
  useQuery({
    queryKey: ['recalculo'],
    queryFn: () => api<AndamentoRecalculo>('/saude/recalcular'),
    enabled: ativo,
    refetchInterval: ativo ? 3000 : false,
  });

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

export const useMotivos = () =>
  useQuery({ queryKey: ['motivos'], queryFn: () => api<Motivo[]>('/motivos'), staleTime: 5 * 60_000 });

export const useLancamentosRecentes = (empresaId = '') =>
  useQuery({
    queryKey: ['lancamentos', empresaId],
    queryFn: () =>
      api<LancamentoRecente[]>(`/lancamentos/recentes?${new URLSearchParams({ empresa_id: empresaId })}`),
  });

/** Lançamento manual: atritos, interacoes, notas ou elogios. */
export function useLancar(recurso: 'atritos' | 'interacoes' | 'notas' | 'elogios') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (corpo: { empresa_id: string; usuario_id?: string | null } & Record<string, unknown>) =>
      api<{ id: string }>(`/lancamentos/${recurso}`, { method: 'POST', body: JSON.stringify(corpo) }),
    onSuccess: (_d, c) => {
      void qc.invalidateQueries({ queryKey: ['lancamentos'] });
      void qc.invalidateQueries({ queryKey: ['empresa', c.empresa_id] });
      void qc.invalidateQueries({ queryKey: ['inicio'] });
      void qc.invalidateQueries({ queryKey: ['empresas'] });
    },
  });
}

/** Desfazer um lançamento manual (apaga e recalcula). */
export function useExcluirLancamento() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { tipo: string; id: string }) =>
      api(`/lancamentos/${v.tipo}/${encodeURIComponent(v.id)}`, { method: 'DELETE', body: '{}' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lancamentos'] });
      void qc.invalidateQueries({ queryKey: ['empresa'] });
      void qc.invalidateQueries({ queryKey: ['empresas'] });
      void qc.invalidateQueries({ queryKey: ['inicio'] });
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
      referencia?: string;
      ocorrido_em: string;
    }) => api('/lancamentos/atritos', { method: 'POST', body: JSON.stringify(a) }),
    onSuccess: (_d, a) => {
      void qc.invalidateQueries({ queryKey: ['empresa', a.empresa_id] });
      void qc.invalidateQueries({ queryKey: ['inicio'] });
      void qc.invalidateQueries({ queryKey: ['empresas'] });
    },
  });
}

// ---------- TPV ----------

export const usePainelTpv = () =>
  useQuery({ queryKey: ['tpv'], queryFn: () => api<PainelTpv>('/painel/tpv') });

/** Salvar níveis, config ou exceção do TPV: a resposta já é o painel atualizado. */
export function useSalvarTpv() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { caminho: string; metodo: 'PUT' | 'POST' | 'DELETE'; corpo?: unknown }) =>
      api<PainelTpv>(`/painel/tpv/${v.caminho}`, {
        method: v.metodo,
        // corpo vazio com content-type json é recusado pelo Fastify: manda {}
        body: JSON.stringify(v.corpo ?? {}),
      }),
    onSuccess: (d) => {
      qc.setQueryData(['tpv'], d);
      void qc.invalidateQueries({ queryKey: ['empresas'] });
      void qc.invalidateQueries({ queryKey: ['empresa'] });
      void qc.invalidateQueries({ queryKey: ['inicio'] });
    },
  });
}

export const useCarteiraTpv = () =>
  useQuery({ queryKey: ['tpv', 'carteira'], queryFn: () => api<CarteiraTpv>('/painel/tpv/carteira') });

export const useCarteiraRegistradora = () =>
  useQuery({ queryKey: ['registradora'], queryFn: () => api<CarteiraRegistradora>('/painel/registradora') });

// ---------- Regras (só admin) ----------

export const usePainelRegras = () =>
  useQuery({ queryKey: ['regras-saude'], queryFn: () => api<PainelRegras>('/painel/regras') });

/** Regras em vigor, sem precisar ser admin. */
export const useRegrasEmVigor = () =>
  useQuery({
    queryKey: ['regras-em-vigor'],
    queryFn: () => api<{ score: ConfigScore; uso: RegrasUso }>('/painel/regras/em-vigor'),
  });

/** Salvar regras ou exceção de uso: a resposta já é a página atualizada. O score é recalculado em segundo plano. */
export function useSalvarRegrasSaude() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { caminho?: string; metodo: 'PUT' | 'POST' | 'DELETE'; corpo?: unknown }) =>
      api<PainelRegras>(`/painel/regras${v.caminho ?? ''}`, {
        method: v.metodo,
        body: JSON.stringify(v.corpo ?? {}),
      }),
    onSuccess: (d) => {
      qc.setQueryData(['regras-saude'], d);
      qc.setQueryData(['tpv'], d.tpv);
      for (const k of ['regras-em-vigor', 'simulacao', 'empresas', 'empresa', 'inicio', 'registradora'])
        void qc.invalidateQueries({ queryKey: [k] });
    },
  });
}

export const useSimulacaoUso = (uso: RegrasUso, limites: SimularUso['limites'], valido: boolean) =>
  useQuery({
    queryKey: ['simulacao', uso, limites],
    queryFn: () =>
      api<SimulacaoUso>('/painel/regras/simular', { method: 'POST', body: JSON.stringify({ uso, limites }) }),
    enabled: valido,
    placeholderData: (a) => a,
  });

// ---------- Cadastro ----------

export const useEmpresasCadastro = (busca: string, inativas: boolean) =>
  useQuery({
    queryKey: ['cad-empresas', busca, inativas],
    queryFn: () =>
      api<EmpresaCadastro[]>(
        `/cadastro/empresas?${new URLSearchParams({ busca, inativas: String(inativas) })}`,
      ),
    placeholderData: (a) => a,
  });

export const useUsuariosCadastro = (empresaId: string, busca: string) =>
  useQuery({
    queryKey: ['cad-usuarios', empresaId, busca],
    queryFn: () =>
      api<UsuarioCadastro[]>(`/cadastro/usuarios?${new URLSearchParams({ empresa_id: empresaId, busca })}`),
    enabled: !!empresaId || busca.length >= 3,
    placeholderData: (a) => a,
  });

function useSalvar<T>(
  chave: string,
  montar: (v: T) => { caminho: string; metodo: 'POST' | 'PUT'; corpo: unknown },
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: T) => {
      const m = montar(v);
      return api(m.caminho, { method: m.metodo, body: JSON.stringify(m.corpo) });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [chave] });
      void qc.invalidateQueries({ queryKey: ['empresas'] });
      void qc.invalidateQueries({ queryKey: ['empresa'] });
      void qc.invalidateQueries({ queryKey: ['usuario'] });
    },
  });
}

export const useSalvarEmpresa = () =>
  useSalvar<{ id?: string; dados: Record<string, unknown> }>('cad-empresas', ({ id, dados }) =>
    id
      ? { caminho: `/cadastro/empresas/${id}`, metodo: 'PUT', corpo: dados }
      : { caminho: '/cadastro/empresas', metodo: 'POST', corpo: dados },
  );

export const useSalvarUsuario = () =>
  useSalvar<{ id?: string; dados: Record<string, unknown> }>('cad-usuarios', ({ id, dados }) =>
    id
      ? { caminho: `/cadastro/usuarios/${id}`, metodo: 'PUT', corpo: dados }
      : { caminho: '/cadastro/usuarios', metodo: 'POST', corpo: dados },
  );

export const useVincularUsuarios = () =>
  useSalvar<{ empresa: string; usuario_ids: string[] }>('cad-usuarios', ({ empresa, usuario_ids }) => ({
    caminho: `/cadastro/empresas/${empresa}/usuarios`,
    metodo: 'POST',
    corpo: { usuario_ids },
  }));

export const useAssociarGrupo = () =>
  useSalvar<{ jid: string; empresa_id: string; nome: string | null }>('cad-grupos', (g) => ({
    caminho: `/cadastro/grupos/${encodeURIComponent(g.jid)}`,
    metodo: 'PUT',
    corpo: { empresa_id: g.empresa_id, nome: g.nome },
  }));

export function useImportar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tipo, csv, simular }: { tipo: 'empresas' | 'usuarios'; csv: string; simular: boolean }) =>
      api<ResultadoImportacao>(`/cadastro/importar/${tipo}`, {
        method: 'POST',
        body: JSON.stringify({ csv, simular }),
      }),
    onSuccess: (r) => {
      if (!r.simulado) void qc.invalidateQueries();
    },
  });
}

function useExcluir(caminho: string, chaveDetalhe: 'empresa' | 'usuario') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, confirmacao }: { id: string; confirmacao: string }) =>
      api(`${caminho}/${id}`, { method: 'DELETE', body: JSON.stringify({ confirmacao }) }),
    onSuccess: (_r, { id }) => {
      // o detalhe do que foi excluído não existe mais: descarta em vez de recarregar (evita um 404)
      qc.removeQueries({ queryKey: [chaveDetalhe, id] });
      // a exclusão mexe em listas, detalhes e contadores: recarrega o resto
      void qc.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === chaveDetalhe && q.queryKey[1] === id),
      });
    },
  });
}

export const useExcluirEmpresa = () => useExcluir('/cadastro/empresas', 'empresa');
export const useExcluirUsuario = () => useExcluir('/cadastro/usuarios', 'usuario');

export interface FiltroUsuarios {
  busca: string;
  faixa: string;
  empresa_id: string;
  time: string;
  situacao: string;
  ordem: string;
  pagina: number;
}

export const useUsuariosMonitorados = (f: FiltroUsuarios) =>
  useQuery({
    queryKey: ['usuarios-monitorados', f],
    queryFn: () =>
      api<PaginaUsuarios>(
        `/painel/usuarios?${new URLSearchParams({ ...f, pagina: String(f.pagina), limite: '50' })}`,
      ),
    placeholderData: (a) => a,
  });

// ---------- Entrada de clientes ----------

export interface FiltroPendencias {
  status: string;
  motivo: string;
  tipo: string;
  busca: string;
  pagina: number;
}

export const usePendencias = (f: FiltroPendencias) =>
  useQuery({
    queryKey: ['pendencias', f],
    queryFn: () =>
      api<PaginaPendencias>(
        `/cadastro/pendencias?${new URLSearchParams(
          Object.fromEntries(
            Object.entries({ ...f, pagina: String(f.pagina), limite: '50' }).filter(([, v]) => v !== ''),
          ),
        )}`,
      ),
    placeholderData: (a) => a,
  });

function useInvalidarEntrada() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['pendencias'] });
    void qc.invalidateQueries({ queryKey: ['visao-geral'] });
    void qc.invalidateQueries({ queryKey: ['cad-usuarios'] });
    void qc.invalidateQueries({ queryKey: ['cad-empresas'] });
    void qc.invalidateQueries({ queryKey: ['usuarios-monitorados'] });
  };
}

export function useResolverPendencias() {
  const invalidar = useInvalidarEntrada();
  return useMutation({
    mutationFn: (b: ResolverPendencias) =>
      api<{ resolvidas: number; falhas: { id: string; erro: string }[] }>('/cadastro/pendencias/resolver', {
        method: 'POST',
        body: JSON.stringify(b),
      }),
    onSuccess: invalidar,
  });
}

export function useVarrerPendencias() {
  const invalidar = useInvalidarEntrada();
  return useMutation({
    mutationFn: () =>
      api<{ verificadas: number; fechadas: number }>('/cadastro/pendencias/varrer', {
        method: 'POST',
        body: '{}',
      }),
    onSuccess: invalidar,
  });
}

// ---------- Tela inicial ----------

export const useInicio = (dias: number, periodo: string) =>
  useQuery({
    queryKey: ['inicio', dias, periodo],
    queryFn: () => api<Inicio>(`/painel/inicio?${new URLSearchParams({ dias: String(dias), periodo })}`),
    placeholderData: (a) => a,
    refetchInterval: 5 * 60_000,
  });

// ---------- Tickets (Jira) ----------

export interface FiltroTickets {
  busca: string;
  area: string;
  natureza: string;
  situacao: string;
  prioridade: string;
  empresa_id: string;
  vinculados: boolean;
  ordem: string;
  pagina: number;
}

export const useTickets = (f: FiltroTickets) =>
  useQuery({
    queryKey: ['tickets', f],
    queryFn: () =>
      api<PaginaTickets>(
        `/painel/tickets?${new URLSearchParams(
          Object.fromEntries(
            Object.entries({ ...f, vinculados: f.vinculados ? 'true' : '', pagina: String(f.pagina) }).filter(
              ([, v]) => v !== '',
            ),
          ),
        )}`,
      ),
    placeholderData: (a) => a,
  });

export const useTicket = (chave: string | null) =>
  useQuery({
    queryKey: ['ticket', chave],
    queryFn: () => api<DetalheTicket>(`/painel/tickets/${encodeURIComponent(chave as string)}`),
    enabled: !!chave,
  });
