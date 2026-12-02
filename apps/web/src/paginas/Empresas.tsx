import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useEmpresas } from '../api/consultas';
import { Carregando, Falha } from '../componentes/Estado';
import { BadgeFaixa, Tendencia } from '../componentes/Faixa';

const FAIXAS = [
  { valor: '', rotulo: 'Todas' },
  { valor: 'risco', rotulo: 'Risco' },
  { valor: 'atencao', rotulo: 'Atenção' },
  { valor: 'saudavel', rotulo: 'Saudável' },
  { valor: 'sem_dados', rotulo: 'Sem dados' },
];

export function Empresas() {
  const [busca, setBusca] = useState('');
  const [params] = useSearchParams();
  const [faixa, setFaixa] = useState(params.get('faixa') ?? '');
  const { data, isLoading, error } = useEmpresas(busca, faixa);

  return (
    <>
      <h1>Empresas</h1>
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
      </section>
      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      <section className="grade" style={{ ['--min' as string]: '300px' }}>
        {data?.map((e) => (
          <Link
            key={e.id}
            to={`/empresas/${e.id}`}
            className="cartao"
            style={{
              textDecoration: 'none',
              color: 'inherit',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div className="linha entre">
              <div>
                <div style={{ fontWeight: 600, fontSize: 16 }}>{e.nome}</div>
                <div className="suave" style={{ fontSize: 12 }}>
                  Resp.: {e.responsavel ?? '—'} · {e.usuarios} usuários
                </div>
              </div>
              <BadgeFaixa faixa={e.faixa} />
            </div>
            <div className="linha" style={{ gap: 8, alignItems: 'baseline' }}>
              <span style={{ fontSize: 34, fontWeight: 700 }}>{e.score ?? '—'}</span>
              {e.score !== null && <Tendencia valor={e.tendencia_7d} />}
            </div>
          </Link>
        ))}
      </section>
      {data?.length === 0 && <p className="suave">Nenhuma empresa encontrada.</p>}
    </>
  );
}
