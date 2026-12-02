import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useEmpresas, useOcultarEmpresas } from '../api/consultas';
import { useAdmin } from '../api/conta';
import type { EmpresaLista } from '../api/tipos';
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

const semAcento = (t: string) => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function Empresas() {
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
  const { data: todas, isLoading, error } = useEmpresas('', '');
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
          <h1>Empresas</h1>
          <div className="linha" style={{ gap: 8 }}>
            <Link to="/empresas/ocultas" className="botao">
              Empresas ocultas
            </Link>
            {admin && !selecionando && (
              <button type="button" className="botao" onClick={() => setSelecionando(true)}>
                Selecionar para ocultar
              </button>
            )}
          </div>
        </div>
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
          />
        ))}
      </section>
      {selecionando && (
        <div className="barra-selecao" role="region" aria-label="Empresas selecionadas">
          <strong>
            {marcadas.size} selecionada{marcadas.size === 1 ? '' : 's'}
          </strong>
          <span style={{ fontSize: 13, color: '#d0d5dd', flex: 1 }}>
            Ocultas saem desta lista e da visão geral, mas continuam calculadas e aparecem em Empresas
            ocultas.
          </span>
          {ocultar.error && <span style={{ color: '#fda29b' }}>{mensagemErro(ocultar.error)}</span>}
          <button
            type="button"
            className="botao primario"
            disabled={marcadas.size === 0 || ocultar.isPending}
            onClick={() => ocultar.mutate({ ids: [...marcadas], oculta: true }, { onSuccess: sairDaSelecao })}
          >
            Ocultar selecionadas
          </button>
          <button type="button" className="botao" onClick={sairDaSelecao}>
            Cancelar
          </button>
        </div>
      )}
      {data?.length === 0 && <p className="suave">Nenhuma empresa encontrada.</p>}
    </>
  );
}
