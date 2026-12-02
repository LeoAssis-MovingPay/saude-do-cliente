import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useEmpresas } from '../api/consultas';
import type { EmpresaLista } from '../api/tipos';
import { CartaoEmpresa } from '../componentes/CartaoEmpresa';
import { Carregando, Falha } from '../componentes/Estado';
import { nomeMesLongo, reais } from '../componentes/tpv';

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

export function Empresas() {
  const [busca, setBusca] = useState('');
  const [params] = useSearchParams();
  const [faixa, setFaixa] = useState(params.get('faixa') ?? '');
  const [ordem, setOrdem] = useState<keyof typeof ORDENS>('prioridade');
  const [nivel, setNivel] = useState('');
  const { data, isLoading, error } = useEmpresas(busca, faixa);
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
        <h1>Empresas</h1>
      </header>
      <section className="cartao linha">
        <input
          className="campo"
          style={{ flex: '1 1 320px' }}
          type="search"
          aria-label="Pesquisar empresa"
          placeholder="Pesquisar por nome ou responsável"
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
      <section className="grade" style={{ ['--min' as string]: '300px' }}>
        {lista?.map((e) => (
          <CartaoEmpresa key={e.id} e={e} />
        ))}
      </section>
      {data?.length === 0 && <p className="suave">Nenhuma empresa encontrada.</p>}
    </>
  );
}
