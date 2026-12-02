import { NIVEIS_PADRAO, PRIORIDADE_PADRAO, calcularPrioridade } from '@saude/score-engine';
import { Link } from 'react-router-dom';
import { usePainelTpv } from '../api/consultas';
import { CORES_PRIORIDADE, TEXTO_PRIORIDADE, corNivel, reais } from './tpv';

const fmt = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

/** Seção do "Como o score funciona" sobre TPV e prioridade, com os níveis e limites em vigor. */
export function SobreTpv() {
  const { data } = usePainelTpv();
  const niveis =
    data?.niveis ??
    NIVEIS_PADRAO.map((n) => ({
      letra: n.letra,
      nome: n.nome,
      minimo_centavos: n.minimoCentavos,
      peso: n.peso,
    }));
  const limites = data?.config.limites ?? PRIORIDADE_PADRAO.limites;
  const janela = data?.config.janela ?? PRIORIDADE_PADRAO.janela;
  const alerta = data?.config.alerta_queda_pct ?? PRIORIDADE_PADRAO.alertaQuedaPct;
  const letras = niveis.map((n) => n.letra);
  const cfg = { ...PRIORIDADE_PADRAO, limites };
  const maior = niveis[0];
  const menor = niveis[niveis.length - 1];
  const exAlto = maior ? calcularPrioridade(38, maior.peso, cfg) : null;
  const exBaixo = menor ? calcularPrioridade(38, menor.peso, cfg) : null;

  return (
    <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="linha entre">
        <div>
          <h2 style={{ margin: 0 }}>TPV e prioridade</h2>
          <span className="suave" style={{ fontSize: 13 }}>
            O TPV não muda o score de saúde. Ele decide a ordem de quem atender primeiro.
          </span>
        </div>
        <Link to="/tpv" style={{ fontSize: 13 }}>
          Ver e ajustar os níveis
        </Link>
      </div>

      <p style={{ margin: 0, fontSize: 14, color: 'var(--texto-2)', lineHeight: 1.65, maxWidth: 880 }}>
        TPV é quanto a empresa movimenta no console no mês (transações aprovadas, lidas do banco
        transacional). Quem movimenta mais depende mais do console, então a mesma saúde ruim é mais crítica
        nela. O nível sai do{' '}
        {janela === 'media_3m' ? 'TPV médio dos últimos 3 meses fechados' : 'TPV do último mês fechado'}; cada
        nível tem um peso.
      </p>

      <div className="conta-prioridade" style={{ fontSize: 15 }}>
        <span style={{ background: '#fee4e2', color: '#912018' }}>
          <small>Falta de saúde</small>
          <strong>100 − score</strong>
        </span>
        <span aria-hidden="true">×</span>
        <span style={{ background: '#ede9fe', color: '#5b21b6' }}>
          <small>Peso do nível de TPV</small>
          <strong>
            {fmt(menor?.peso ?? 0.6)} a {fmt(maior?.peso ?? 1.5)}
          </strong>
        </span>
        <span aria-hidden="true">=</span>
        <span style={{ background: '#912018', color: '#fff' }}>
          <small>Prioridade (até 100)</small>
          <strong>P1 a P5</strong>
        </span>
      </div>

      <div className="grade" style={{ ['--min' as string]: '320px' }}>
        <div>
          <strong style={{ fontSize: 14 }}>Níveis em vigor</strong>
          <table className="tabela" style={{ marginTop: 8 }}>
            <thead>
              <tr>
                <th>Nível</th>
                <th>TPV no mês</th>
                <th>Peso</th>
              </tr>
            </thead>
            <tbody>
              {niveis.map((n, i) => {
                const [fundo, texto] = corNivel(n.letra, letras);
                const acima = niveis[i - 1];
                return (
                  <tr key={n.letra}>
                    <td>
                      <span className="linha" style={{ gap: 8, flexWrap: 'nowrap' }}>
                        <span className="selo-nivel" style={{ background: fundo, color: texto }}>
                          {n.letra}
                        </span>
                        {n.nome}
                      </span>
                    </td>
                    <td>
                      {i === 0
                        ? `${reais(n.minimo_centavos)} ou mais`
                        : n.minimo_centavos === 0
                          ? `abaixo de ${reais(acima?.minimo_centavos)}`
                          : `${reais(n.minimo_centavos)} até ${reais(acima?.minimo_centavos)}`}
                    </td>
                    <td>{fmt(n.peso)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div>
          <strong style={{ fontSize: 14 }}>Classes de prioridade</strong>
          <div className="escala-prioridade" style={{ marginTop: 8 }}>
            {(['P1', 'P2', 'P3', 'P4', 'P5'] as const).map((p) => (
              <div key={p}>
                <span
                  className="selo-prioridade"
                  style={{
                    background: CORES_PRIORIDADE[p][0],
                    color: CORES_PRIORIDADE[p][1],
                    minWidth: 34,
                    textAlign: 'center',
                  }}
                >
                  {p}
                </span>
                <span style={{ flex: 1 }}>{TEXTO_PRIORIDADE[p]}</span>
                <span className="suave" style={{ fontSize: 12 }}>
                  {p === 'P1'
                    ? `${limites.p1} ou mais`
                    : p === 'P2'
                      ? `${limites.p2} a ${limites.p1 - 1}`
                      : p === 'P3'
                        ? `${limites.p3} a ${limites.p2 - 1}`
                        : p === 'P4'
                          ? `${limites.p4} a ${limites.p3 - 1}`
                          : `abaixo de ${limites.p4}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, color: 'var(--texto-2)', lineHeight: 1.75 }}>
        {exAlto && exBaixo && maior && menor && (
          <li>
            Exemplo: saúde 38 no nível {maior.letra} (peso {fmt(maior.peso)}) dá {exAlto.valor},{' '}
            {exAlto.classe}; a mesma saúde no nível {menor.letra} (peso {fmt(menor.peso)}) dá {exBaixo.valor},{' '}
            {exBaixo.classe}.
          </li>
        )}
        <li>
          Empresa sem dados de saúde entra com {PRIORIDADE_PADRAO.faltaSemDados} de falta, só para a ordem.
          Sem TPV informado, peso {fmt(PRIORIDADE_PADRAO.pesoSemTpv)} (neutro).
        </li>
        <li>
          Queda de TPV: se o mês fechar {alerta}% ou mais abaixo da média dos 3 meses anteriores, a empresa
          ganha um alerta de queda (sinal de risco de saída). Por enquanto não tira ponto da saúde.
        </li>
        <li>
          Exceção: o time pode fixar o nível de uma empresa (contrato novo, período de teste), sempre com
          motivo e, se quiser, data para acabar.
        </li>
        <li>
          Onde aparece: selo P1–P5 nos cards, ordem padrão da lista de empresas e “Precisam de atenção”.
        </li>
      </ul>
    </section>
  );
}
