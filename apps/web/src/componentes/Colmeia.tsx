import type { DetalheEmpresa } from '../api/tipos';
import { duracao } from './formato';

type Tom = 'ruim' | 'bom' | 'neutro';
interface Favo {
  rotulo: string;
  valor: string;
  detalhe: string;
  tom: Tom;
}

const fmt = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/** Os indicadores da empresa em hexágonos, encaixados como favos (4 em cima, 3 embaixo). */
export function Colmeia({ i }: { i: NonNullable<DetalheEmpresa['indicadores']> }) {
  const razao = i.msgs_media_semana ? i.msgs_7d / i.msgs_media_semana : null;
  const acima =
    i.resposta_seg != null && i.resposta_geral_seg != null ? i.resposta_seg - i.resposta_geral_seg : null;
  const favos: Favo[] = [
    {
      rotulo: 'WhatsApp · msgs 7d',
      valor: String(i.msgs_7d),
      detalhe: razao == null ? 'sem base' : `${fmt(razao)}× a média dela`,
      tom: razao != null && razao >= 1.2 ? 'ruim' : 'neutro',
    },
    {
      rotulo: 'WhatsApp · 1ª resposta',
      valor: duracao(i.resposta_seg),
      detalhe:
        acima == null ? '30 dias' : acima > 60 ? `${duracao(acima)} acima da geral` : 'dentro da média geral',
      tom: acima != null && acima > 60 ? 'ruim' : acima != null ? 'bom' : 'neutro',
    },
    {
      rotulo: 'Jira · SUP abertos',
      valor: String(i.sup_abertos),
      detalhe: i.sup_criticos
        ? `${i.sup_criticos} crítico${i.sup_criticos > 1 ? 's' : ''}`
        : 'nenhum crítico',
      tom: i.sup_criticos ? 'ruim' : 'neutro',
    },
    {
      rotulo: 'Jira · resolução média',
      valor: duracao(i.resolucao_media_seg).replace(/^(\d+)h(\d*)$/, (_, h, m) =>
        Number(h) >= 48 ? `${Math.floor(Number(h) / 24)}d ${Number(h) % 24}h` : `${h}h${m}`,
      ),
      detalhe: i.reabertos_30d
        ? `${i.reabertos_30d} reaberto${i.reabertos_30d > 1 ? 's' : ''} em 30d`
        : 'sem reabertos em 30d',
      tom: i.reabertos_30d ? 'ruim' : 'neutro',
    },
    {
      rotulo: 'DSMMs afetando',
      valor: String(i.dsmm_abertos),
      detalhe: i.dsmm_chaves.length ? i.dsmm_chaves.join(', ') : 'nenhum bug aberto',
      tom: i.dsmm_abertos ? 'ruim' : 'bom',
    },
    {
      rotulo: 'Atritos ativos',
      valor: String(i.atritos_ativos),
      detalhe: i.atritos_ativos ? 'pesando no score' : 'nenhum',
      tom: i.atritos_ativos ? 'ruim' : 'bom',
    },
    {
      rotulo: 'Elogios 60d',
      valor: String(i.elogios_60d),
      detalhe: i.elogios_60d ? 'somando pontos' : 'nenhum',
      tom: i.elogios_60d ? 'bom' : 'neutro',
    },
  ];
  const linhas = [favos.slice(0, 4), favos.slice(4)];
  return (
    <section className="cartao colmeia-cartao" aria-label="Indicadores da empresa">
      <h2 style={{ margin: 0 }}>Indicadores</h2>
      <div className="colmeia">
        {linhas.map((l, n) => (
          <div key={n === 0 ? 'cima' : 'baixo'} className={`colmeia-linha ${n ? 'deslocada' : ''}`}>
            {l.map((f) => (
              <div key={f.rotulo} className={`favo ${f.tom}`}>
                <span className="favo-rotulo">{f.rotulo}</span>
                <strong>{f.valor}</strong>
                <span className="favo-detalhe">{f.detalhe}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
