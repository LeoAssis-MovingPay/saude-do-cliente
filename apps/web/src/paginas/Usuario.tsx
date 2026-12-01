import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useUsuario } from '../api/consultas';
import { Carregando, Falha } from '../componentes/Estado';
import { BadgeFaixa, Tendencia } from '../componentes/Faixa';
import { GraficoSaude } from '../componentes/GraficoSaude';
import { PorQue } from '../componentes/PorQue';

export function Usuario() {
  const { id = '' } = useParams();
  const [dias, setDias] = useState(84);
  const { data, isLoading, error } = useUsuario(id, dias);
  if (isLoading) return <Carregando />;
  if (error || !data) return <Falha erro={error} />;
  const { usuario, saude } = data;

  return (
    <>
      <nav className="suave">
        <Link to="/empresas">Empresas</Link> /{' '}
        <Link to={`/empresas/${usuario.empresa_id}`}>{usuario.empresa_nome}</Link> / {usuario.nome}
      </nav>
      <header className="cartao linha entre">
        <div>
          <h1>{usuario.nome}</h1>
          <span className="suave">
            {usuario.area ?? '—'} · {usuario.telefone ?? 'sem telefone'} · {usuario.email ?? 'sem e-mail'}
          </span>
        </div>
        {saude && (
          <div className="linha" style={{ alignItems: 'baseline' }}>
            <span style={{ fontSize: 44, fontWeight: 700 }}>{saude.score}</span>
            <BadgeFaixa faixa={saude.faixa} />
            <Tendencia valor={saude.tendencia_7d} />
          </div>
        )}
      </header>
      <section className="grade" style={{ ['--min' as string]: '380px' }}>
        <GraficoSaude pontos={data.historico} dias={dias} aoMudar={setDias} />
        {saude ? <PorQue saude={saude} /> : <div className="cartao suave">Score ainda não calculado.</div>}
      </section>
    </>
  );
}
