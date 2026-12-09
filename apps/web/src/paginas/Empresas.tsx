import { type ReactNode, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useEmpresas, useMarcarInternas, useOcultarEmpresas } from '../api/consultas';
import { useAdmin } from '../api/conta';
import type { EmpresaLista, GrupoEmpresas } from '../api/tipos';
import { CartaoEmpresa } from '../componentes/CartaoEmpresa';
import { Carregando, Falha } from '../componentes/Estado';
import { nomeMesLongo, reais } from '../componentes/tpv';
import { mensagemErro } from './cadastro/comum';

const FAIXAS = [
  { valor: '', rotulo: 'Todas' },
  { valor: 'risco', rotulo: 'Risco' },
  { valor: 'atencao', rotulo: 'Atenção' },
  { valor: 'saudavel', rotulo: 'Saudável' },
  { valor: 'sem_dados', rotulo: 'Sem dados' },
];

// sem score (sem dados) vai sempre para o fim
const semScore = (e: EmpresaLista) => (e.score == null ? 1 : 0);
const ORDENS = {
  prioridade: {
    rotulo: 'Maior prioridade',
    comparar: (a: EmpresaLista, b: EmpresaLista) =>
      (b.tpv?.prioridade.valor ?? 0) - (a.tpv?.prioridade.valor ?? 0) ||
      (a.score ?? 101) - (b.score ?? 101) ||
      a.nome.localeCompare(b.nome),
  },
  score: {
    rotulo: 'Menor score primeiro',
    comparar: (a: EmpresaLista, b: EmpresaLista) =>
      semScore(a) - semScore(b) || (a.score ?? 0) - (b.score ?? 0) || a.nome.localeCompare(b.nome),
  },
  queda: {
    rotulo: 'Maior queda na semana',
    comparar: (a: EmpresaLista, b: EmpresaLista) =>
      semScore(a) - semScore(b) || (a.tendencia_7d ?? 0) - (b.tendencia_7d ?? 0),
  },
  tpv: {
    rotulo: 'Maior TPV',
    comparar: (a: EmpresaLista, b: EmpresaLista) => (b.tpv?.atual ?? -1) - (a.tpv?.atual ?? -1),
  },
  queda_tpv: {
    rotulo: 'Maior queda de TPV',
    comparar: (a: EmpresaLista, b: EmpresaLista) => (a.tpv?.vsMediaPct ?? 999) - (b.tpv?.vsMediaPct ?? 999),
  },
  mensagens: {
    rotulo: 'Mais mensagens',
    comparar: (a: EmpresaLista, b: EmpresaLista) => b.msgs_7d - a.msgs_7d,
  },
  nome: {
    rotulo: 'Nome (A–Z)',
    comparar: (a: EmpresaLista, b: EmpresaLista) => a.nome.localeCompare(b.nome),
  },
};

/** As três abas de Empresas, cada uma com a sua rota. */
const ABAS: { grupo: GrupoEmpresas; rotulo: string; para: string }[] = [
  { grupo: 'normais', rotulo: 'Empresas', para: '/empresas' },
  { grupo: 'ocultas', rotulo: 'Ocultas', para: '/empresas/ocultas' },
  { grupo: 'internas', rotulo: 'Internas', para: '/empresas/internas' },
];
const TEXTO_ABA: Record<GrupoEmpresas, string | null> = {
  normais: null,
  ocultas:
    'Tiradas da lista e da visão geral, mas continuam com saúde, TPV e tickets calculados. Selecione para mostrar de novo.',
  internas:
    'Da própria MovingPay (teste, homologação, grupos internos). Não entram na visão geral nem na prioridade.',
};
const MOTIVOS_OCULTAR = ['Sem interação', 'Duplicada', 'Encerrou contrato'];

const semAcento = (t: string) => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function Empresas({ grupo = 'normais' }: { grupo?: GrupoEmpresas }) {
  // busca, faixa, ordem e nível ficam na URL: ao abrir uma empresa e voltar, a tela volta igual
  const [params, setParams] = useSearchParams();
  const busca = params.get('q') ?? '';
  const faixa = params.get('faixa') ?? '';
  const ordemUrl = params.get('ordem') ?? '';
  const ordem: keyof typeof ORDENS = ordemUrl in ORDENS ? (ordemUrl as keyof typeof ORDENS) : 'prioridade';
  const nivel = params.get('nivel') ?? '';
  const mudar = (k: string) => (v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      { replace: true },
    );
  const setBusca = mudar('q');
  const setFaixa = mudar('faixa');
  const setOrdem = mudar('ordem');
  const setNivel = mudar('nivel');
  // uma chamada só; busca e faixa filtram aqui no navegador (antes era uma chamada por tecla)
  const { data: todas, isLoading, error } = useEmpresas('', '', grupo);
  const termo = semAcento(busca.trim());
  const data = todas?.filter(
    (e) =>
      (!termo || semAcento(e.nome).includes(termo)) &&
      (!faixa || (faixa === 'sem_dados' ? e.score == null : e.score != null && e.faixa === faixa)),
  );
  const admin = useAdmin();
  const [selecionando, setSelecionando] = useState(false);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const ocultar = useOcultarEmpresas();
  const internas = useMarcarInternas();
  const [motivo, setMotivo] = useState(MOTIVOS_OCULTAR[0] as string);
  const [motivoOutro, setMotivoOutro] = useState('');
  const alternar = (id: string) =>
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const sairDaSelecao = () => {
    setSelecionando(false);
    setMarcadas(new Set());
  };
  const niveis = [...new Set(data?.map((e) => e.tpv?.nivel?.letra).filter((l): l is string => !!l))].sort();
  const lista = data
    ? data.filter((e) => !nivel || (e.tpv?.nivel?.letra ?? '-') === nivel).sort(ORDENS[ordem].comparar)
    : undefined;
  const tpvTotal = data?.reduce((t, e) => t + (e.tpv?.atual ?? 0), 0) ?? 0;
  const mesTpv = data?.find((e) => e.tpv)?.tpv?.mes;
  const usuarios = data?.reduce((t, e) => t + e.usuarios, 0) ?? 0;

  return (
    <>
      <header>
        {data && (
          <span className="suave" style={{ fontSize: 13 }}>
            {data.length} empresas · {usuarios} usuários
            {tpvTotal > 0 && mesTpv && ` · TPV de ${nomeMesLongo(mesTpv)}: ${reais(tpvTotal)}`}
          </span>
        )}
        <div className="linha entre" style={{ alignItems: 'flex-end' }}>
          <h1>{grupo === 'normais' ? 'Empresas' : `Empresas ${grupo}`}</h1>
          {admin && !selecionando && (
            <button type="button" className="botao" onClick={() => setSelecionando(true)}>
              {grupo === 'normais' ? 'Selecionar para ocultar' : 'Selecionar'}
            </button>
          )}
        </div>
        <nav className="abas" aria-label="Grupos de empresas" style={{ marginTop: 8 }}>
          {ABAS.map((a) => (
            <Link
              key={a.grupo}
              to={a.para}
              role="tab"
              aria-selected={a.grupo === grupo}
              aria-current={a.grupo === grupo ? 'page' : undefined}
              onClick={sairDaSelecao}
            >
              {a.rotulo}
            </Link>
          ))}
        </nav>
        {TEXTO_ABA[grupo] && (
          <p className="suave" style={{ margin: '8px 0 0', maxWidth: 760 }}>
            {TEXTO_ABA[grupo]}
          </p>
        )}
      </header>
      <section className="cartao linha">
        <input
          className="campo"
          style={{ flex: '1 1 320px' }}
          type="search"
          aria-label="Pesquisar empresa"
          placeholder="Pesquisar por nome"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <div className="segmentado" role="group" aria-label="Filtrar por faixa">
          {FAIXAS.map((f) => (
            <button
              key={f.valor}
              type="button"
              aria-pressed={faixa === f.valor}
              onClick={() => setFaixa(f.valor)}
            >
              {f.rotulo}
            </button>
          ))}
        </div>
        {niveis.length > 0 && (
          <label className="linha" style={{ gap: 8, fontSize: 13 }}>
            Nível de TPV
            <select className="campo" value={nivel} onChange={(e) => setNivel(e.target.value)}>
              <option value="">Todos</option>
              {niveis.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
              <option value="-">Sem TPV</option>
            </select>
          </label>
        )}
        <label className="linha" style={{ gap: 8, fontSize: 13 }}>
          Ordenar
          <select
            className="campo"
            value={ordem}
            onChange={(e) => setOrdem(e.target.value as keyof typeof ORDENS)}
          >
            {Object.entries(ORDENS).map(([k, o]) => (
              <option key={k} value={k}>
                {o.rotulo}
              </option>
            ))}
          </select>
        </label>
      </section>
      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      <section className="grade-empresas">
        {lista?.map((e) => (
          <CartaoEmpresa
            key={e.id}
            e={e}
            selecao={
              selecionando ? { marcado: marcadas.has(e.id), alternar: () => alternar(e.id) } : undefined
            }
            extra={grupo === 'ocultas' ? <SeloOculta e={e} /> : undefined}
          />
        ))}
      </section>
      {selecionando && (
        <div className="barra-selecao" role="region" aria-label="Empresas selecionadas">
          <strong>
            {marcadas.size} selecionada{marcadas.size === 1 ? '' : 's'}
          </strong>
          {grupo === 'normais' ? (
            <>
              <label className="linha" style={{ gap: 6, fontSize: 13, color: '#d0d5dd' }}>
                Motivo
                <select className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)}>
                  {MOTIVOS_OCULTAR.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value="">Outro…</option>
                </select>
              </label>
              {motivo === '' && (
                <input
                  className="campo"
                  aria-label="Outro motivo"
                  placeholder="Por que ocultar"
                  maxLength={120}
                  value={motivoOutro}
                  onChange={(e) => setMotivoOutro(e.target.value)}
                  style={{ width: 200 }}
                />
              )}
            </>
          ) : (
            <span style={{ fontSize: 13, color: '#d0d5dd', flex: 1 }}>
              {grupo === 'ocultas'
                ? 'Mostrar de novo devolve a empresa para a lista e para a visão geral.'
                : 'Deixando de ser interna, a empresa volta para a lista principal.'}
            </span>
          )}
          {(ocultar.error || internas.error) && (
            <span style={{ color: '#fda29b' }}>{mensagemErro(ocultar.error || internas.error)}</span>
          )}
          {grupo === 'normais' && (
            <button
              type="button"
              className="botao primario"
              disabled={marcadas.size === 0 || ocultar.isPending || (motivo === '' && !motivoOutro.trim())}
              onClick={() =>
                ocultar.mutate(
                  { ids: [...marcadas], oculta: true, motivo: (motivo || motivoOutro).trim() },
                  { onSuccess: sairDaSelecao },
                )
              }
            >
              Ocultar selecionadas
            </button>
          )}
          {grupo === 'ocultas' && (
            <button
              type="button"
              className="botao primario"
              disabled={marcadas.size === 0 || ocultar.isPending}
              onClick={() =>
                ocultar.mutate({ ids: [...marcadas], oculta: false }, { onSuccess: sairDaSelecao })
              }
            >
              Mostrar de novo
            </button>
          )}
          {grupo !== 'internas' ? (
            <button
              type="button"
              className="botao"
              disabled={marcadas.size === 0 || internas.isPending}
              title="Empresa da própria MovingPay (teste, homologação, grupo interno)"
              onClick={() =>
                internas.mutate({ ids: [...marcadas], interna: true }, { onSuccess: sairDaSelecao })
              }
            >
              Marcar como internas
            </button>
          ) : (
            <button
              type="button"
              className="botao primario"
              disabled={marcadas.size === 0 || internas.isPending}
              onClick={() =>
                internas.mutate({ ids: [...marcadas], interna: false }, { onSuccess: sairDaSelecao })
              }
            >
              Deixar de ser interna
            </button>
          )}
          <button type="button" className="botao" onClick={sairDaSelecao}>
            Cancelar
          </button>
        </div>
      )}
      {data?.length === 0 && (
        <p className="suave">
          {todas?.length === 0 && grupo !== 'normais'
            ? `Nenhuma empresa ${grupo === 'ocultas' ? 'oculta' : 'interna'}.`
            : 'Nenhuma empresa encontrada.'}
        </p>
      )}
    </>
  );
}

/** Por que a empresa está oculta, quem ocultou e quando. */
function SeloOculta({ e }: { e: EmpresaLista }): ReactNode {
  return (
    <div className="linha" style={{ gap: 6, fontSize: 12 }}>
      <span className="badge neutro">{e.oculta_motivo || 'Oculta'}</span>
      {(e.oculta_por || e.oculta_em) && (
        <span className="suave">
          {e.oculta_por ? `por ${e.oculta_por}` : ''}
          {e.oculta_em ? ` em ${new Date(e.oculta_em).toLocaleDateString('pt-BR')}` : ''}
        </span>
      )}
    </div>
  );
}
