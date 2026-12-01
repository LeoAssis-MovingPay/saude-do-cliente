const REGRAS = [
  ['Tickets críticos e altos abertos', 'Jira', '−7,5 por crítico e −3 por alto em aberto', '−20'],
  [
    'Volume acima do normal',
    'WhatsApp + Jira',
    'A partir de 1,2× a média própria (12 semanas), −5 a cada 0,5× a mais',
    '−15',
  ],
  [
    'Atritos ativos',
    'Manual',
    'Alto −12, médio −6, baixo −3; perdem peso até zerar em 120, 60 e 30 dias',
    '−25',
  ],
  ['DSMMs afetando o cliente', 'Jira', '−8 por DSMM em aberto ligado a ticket do cliente', '−16'],
  ['Tempo de 1ª resposta', 'WhatsApp', '−1 a cada 5 min acima da média geral', '−10'],
  ['Tickets reabertos', 'Jira', '−3 por ticket reaberto em 30 dias', '−9'],
  ['Ajuste do responsável', 'Manual', 'De −5 a +5, sempre com nota', '±5'],
];

/** Espelho de packages/score-engine/src/config-padrao.ts. Ao mudar pesos lá, atualize aqui. */
export function Sobre() {
  return (
    <>
      <header>
        <h1>Como o score de saúde é calculado</h1>
        <p className="suave" style={{ maxWidth: 760, fontSize: 15 }}>
          Cada empresa e cada usuário começa com 100 pontos. Cada sinal de problema tira pontos, até um limite
          por tipo. Risco: 0–49 · Atenção: 50–74 · Saudável: 75–100. Janela móvel de 30 dias, recalculada todo
          dia às 08:00 e a cada evento novo.
        </p>
      </header>
      <section className="cartao" style={{ padding: 0 }}>
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Sinal</th>
                <th>Fonte</th>
                <th>Regra</th>
                <th>Máximo</th>
              </tr>
            </thead>
            <tbody>
              {REGRAS.map(([s, f, r, m]) => (
                <tr key={s}>
                  <td>
                    <strong>{s}</strong>
                  </td>
                  <td>{f}</td>
                  <td>{r}</td>
                  <td style={{ color: 'var(--risco)', fontWeight: 700 }}>{m}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
