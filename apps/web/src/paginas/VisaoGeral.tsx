import { Link } from 'react-router-dom';
import { useEmpresas, useVisaoGeral } from '../api/consultas';
import { Carregando, Falha } from '../componentes/Estado';
import { BadgeFaixa, Tendencia } from '../componentes/Faixa';

export function VisaoGeral() {
  const visao = useVisaoGeral();
  const empresas = useEmpresas('', '');
  if (visao.isLoading) return <Carregando />;
  if (visao.error) return <Falha erro={visao.error} />;

  const porFaixa = Object.fromEntries((visao.data?.faixas ?? []).map((f) => [f.faixa, f.n]));
  const total = (visao.data?.faixas ?? []).reduce((s, f) => s + f.n, 0);
  const media = total
    ? Math.round((visao.data?.faixas ?? []).reduce((s, f) => s + f.media * f.n, 0) / total)
    : null;
  const piores = (empresas.data ?? []).slice(0, 5);

  return (
    <>
      <header className="linha entre">
        <h1>Visão geral</h1>
        <Link
          className="botao primario"
          to="/empresas"
          style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
        >
          Ver empresas
        </Link>
      </header>

      <section className="grade" style={{ ['--min' as string]: '190px' }}>
        <div className="cartao kpi">
          <span className="rotulo">Saúde média da carteira</span>
          <span className="valor">{media ?? '—'}</span>
        </div>
        <div className="cartao kpi">
          <span className="rotulo">Em risco</span>
          <span className="valor" style={{ color: 'var(--risco)' }}>
            {porFaixa.risco ?? 0}
          </span>
          <span className="suave">de {total}</span>
        </div>
        <div className="cartao kpi">
          <span className="rotulo">Em atenção</span>
          <span className="valor" style={{ color: '#b54708' }}>
            {porFaixa.atencao ?? 0}
          </span>
        </div>
        <div className="cartao kpi">
          <span className="rotulo">Saudáveis</span>
          <span className="valor" style={{ color: '#067647' }}>
            {porFaixa.saudavel ?? 0}
          </span>
        </div>
        <Link
          to="/sugestoes"
          className="cartao kpi"
          style={{ textDecoration: 'none', color: 'inherit', background: '#fffaeb', borderColor: '#fedf89' }}
        >
          <span className="rotulo">Sugestões do Grok pendentes</span>
          <span className="valor" style={{ color: '#b54708' }}>
            {visao.data?.sugestoes_pendentes ?? 0}
          </span>
          <span className="suave">Revisar agora →</span>
        </Link>
      </section>

      <section className="cartao" style={{ padding: 0 }}>
        <div className="linha entre" style={{ padding: '16px 24px' }}>
          <h2>Precisam de atenção</h2>
          <Link to="/empresas">Ver todas →</Link>
        </div>
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Empresa</th>
                <th>Saúde</th>
                <th>Tendência</th>
                <th>Responsável</th>
                <th>Usuários</th>
              </tr>
            </thead>
            <tbody>
              {piores.map((e) => (
                <tr key={e.id} className="clicavel">
                  <td>
                    <Link to={`/empresas/${e.id}`} style={{ fontWeight: 600, color: 'inherit' }}>
                      {e.nome}
                    </Link>
                  </td>
                  <td>
                    <span className="linha" style={{ gap: 8 }}>
                      <strong>{e.score ?? '—'}</strong>
                      <BadgeFaixa faixa={e.faixa} />
                    </span>
                  </td>
                  <td>
                    <Tendencia valor={e.tendencia_7d} />
                  </td>
                  <td>{e.responsavel ?? '—'}</td>
                  <td>{e.usuarios}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
