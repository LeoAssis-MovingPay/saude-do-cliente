import { Link } from 'react-router-dom';
import type { RegistradoraEmpresa, SituacaoRegistradora } from '../api/tipos';
import { Icone, type NomeIcone } from './Icone';

const SITUACAO: Record<SituacaoRegistradora, { texto: string; classe: string; icone: NomeIcone }> = {
  critico: { texto: 'Crítico', classe: 'risco', icone: 'alerta' },
  atencao: { texto: 'Atenção', classe: 'atencao', icone: 'alerta' },
  em_dia: { texto: 'Em dia', classe: 'saudavel', icone: 'check' },
  sem_dados: { texto: 'Sem dados', classe: 'neutro', icone: 'mensagem' },
};
export function SeloRegistradora({ s }: { s: SituacaoRegistradora }) {
  const x = SITUACAO[s];
  return (
    <span
      className={`badge ${x.classe}`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, verticalAlign: 'middle' }}
    >
      {s !== 'sem_dados' && <Icone nome={x.icone} tamanho={13} />}
      {x.texto}
    </span>
  );
}

export const n0 = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR'));
export const p1 = (v: number | null | undefined) =>
  v == null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
export const diaCurto = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Para o gráfico: só os dias úteis (no fim de semana não há envio) e os que tiveram algum movimento. */
export const diasDoGrafico = (dias: { dia: string; urs: number; aceitas: number }[]) =>
  dias
    .filter((d) => d.urs > 0 || ![0, 6].includes(new Date(`${d.dia}T12:00:00`).getDay()))
    .slice(-14)
    .map((d) => ({ nome: diaCurto(d.dia), bom: d.aceitas, ruim: Math.max(0, d.urs - d.aceitas) }));

/** Faixa vermelha no topo da empresa quando a registradora está em caso crítico. */
export function AvisoRegistradora({ empresaId, r }: { empresaId: string; r: RegistradoraEmpresa }) {
  const pagina = `/empresas/${empresaId}/registradora`;
  return (
    <section className="alerta-queda" role="alert" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
      <Icone nome="alerta" tamanho={20} />
      <span style={{ flex: '1 1 320px' }}>
        <strong>{r.critico ?? `Nota ${r.nota} na registradora`}</strong>
        {r.urs > 0 && `${n0(r.paradas)} de ${n0(r.urs)} URs não chegaram à ${r.registradoras.join(' e ')}. `}
        {r.desconto_saude > 0 && `Tira ${r.desconto_saude} pontos da saúde.`}
      </span>
      <Link className="botao" to={pagina}>
        Ver detalhes
      </Link>
      <Link className="botao" to={`${pagina}?demanda=nova`}>
        Criar demanda no Suporte
      </Link>
    </section>
  );
}

export function Passo({ rotulo, valor, nota }: { rotulo: string; valor: string; nota: string }) {
  return (
    <div>
      <span>{rotulo}</span>
      <strong>{valor}</strong>
      <span>{nota}</span>
    </div>
  );
}
