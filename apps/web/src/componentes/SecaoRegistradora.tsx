import { Link } from 'react-router-dom';
import { useCriarDemanda } from '../api/suporte';
import type { RegistradoraEmpresa, SituacaoRegistradora } from '../api/tipos';
import { mensagemErro } from '../paginas/cadastro/comum';
import { Icone, type NomeIcone } from './Icone';
import { GraficoEmpilhado } from './graficos';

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
export function AvisoRegistradora({
  empresa,
  r,
  aoVer,
}: { empresa: { id: string; nome: string }; r: RegistradoraEmpresa; aoVer: () => void }) {
  const criar = useCriarDemanda();
  const motivo = r.critico ?? `Nota ${r.nota} na registradora`;
  return (
    <section className="alerta-queda" role="alert" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
      <Icone nome="alerta" tamanho={20} />
      <span style={{ flex: '1 1 320px' }}>
        <strong>{motivo}</strong>
        {r.urs > 0 && `${n0(r.paradas)} de ${n0(r.urs)} URs não chegaram à ${r.registradoras.join(' e ')}. `}
        {r.desconto_saude > 0 && `Tira ${r.desconto_saude} pontos da saúde.`}
        {criar.error && <span className="erro"> {mensagemErro(criar.error)}</span>}
      </span>
      <button type="button" className="botao" onClick={aoVer}>
        Ver detalhes
      </button>
      {criar.data ? (
        <Link className="botao" to={`/suporte/demandas/${criar.data.id}`}>
          Abrir a demanda criada
        </Link>
      ) : (
        <button
          type="button"
          className="botao"
          disabled={criar.isPending}
          onClick={() =>
            criar.mutate({
              titulo: `Registradora: ${motivo}`,
              descricao: [
                `${empresa.nome} (${r.registradoras.join(', ')})`,
                `URs paradas: ${n0(r.paradas)} de ${n0(r.urs)}. Parcelas com UR: ${p1(r.coberturaPct)}.`,
                ...r.motivos.map(
                  (m) => `${m.texto}: ${n0(m.urs)} URs desde ${diaCurto(m.desde)}. ${m.acao}.`,
                ),
              ].join('\n'),
              empresa_id: empresa.id,
              prioridade: 'alta',
            })
          }
        >
          Criar demanda no Suporte
        </button>
      )}
    </section>
  );
}

/** Aba Registradora da empresa: da venda até a registradora, por que parou e de onde sai a nota. */
export function SecaoRegistradora({ r }: { r: RegistradoraEmpresa | null }) {
  if (!r)
    return (
      <p className="suave" style={{ padding: '8px 24px 16px' }}>
        Esta empresa não usa registradora, ou a rotina do servidor ainda não leu os dados dela.
      </p>
    );
  const nome = r.registradoras.join(' e ');
  return (
    <div style={{ padding: 24, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 28 }}>
      <div>
        <div className="linha entre" style={{ marginBottom: 14 }}>
          <h2>Da venda até a registradora</h2>
          <span className="linha suave" style={{ gap: 8, fontSize: 13 }}>
            <SeloRegistradora s={r.situacao} />
            lido em {new Date(r.lido_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
          </span>
        </div>
        <div className="caminho-ur">
          <Passo rotulo="Parcelas que precisam de UR" valor={n0(r.parcelas)} nota="nos últimos 21 dias" />
          <Passo rotulo="Parcelas com UR" valor={n0(r.parcelasComUr)} nota={p1(r.coberturaPct)} />
          <Passo rotulo="URs enviadas" valor={n0(r.urs)} nota="cada uma junta várias parcelas" />
          <Passo
            rotulo={`Aceitas pela ${nome}`}
            valor={n0(r.urs - r.paradas)}
            nota={r.paradasPct == null ? '—' : p1(100 - r.paradasPct)}
          />
        </div>
        <p className="suave" style={{ margin: '12px 0 0', fontSize: 13 }}>
          Os últimos {r.carencia_dias_uteis} dias úteis ficam fora da conta: a UR ainda pode estar a caminho.
          {r.parcelas == null && ' As parcelas aparecem quando a rotina conseguir ler o banco de transações.'}
        </p>
      </div>
      <div>
        <h2 style={{ marginBottom: 10 }}>URs por dia</h2>
        <GraficoEmpilhado dias={diasDoGrafico(r.dias)} bom="Aceitas" ruim="Paradas" />
      </div>
      <div className="grade" style={{ ['--min' as string]: '340px', gap: 28 }}>
        <div>
          <h2 style={{ marginBottom: 10 }}>Por que parou</h2>
          {r.motivos.length === 0 ? (
            <p className="suave">Nenhuma UR parada.</p>
          ) : (
            <table className="tabela">
              <thead>
                <tr>
                  <th>Motivo</th>
                  <th className="dir">URs</th>
                  <th className="dir">Desde</th>
                </tr>
              </thead>
              <tbody>
                {r.motivos.map((m) => (
                  <tr key={m.texto}>
                    <td>
                      <strong style={{ fontWeight: 500 }}>{m.texto}</strong>
                      <div className="suave" style={{ fontSize: 13 }}>
                        {m.acao}
                      </div>
                    </td>
                    <td className="dir">{n0(m.urs)}</td>
                    <td className="dir">{diaCurto(m.desde)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div>
          <div className="linha entre" style={{ marginBottom: 10, alignItems: 'baseline' }}>
            <h2>Nota da registradora</h2>
            <span>
              <strong style={{ fontSize: 26 }}>{r.nota ?? '—'}</strong>{' '}
              <span className="suave" style={{ fontSize: 13 }}>
                de 100
              </span>
            </span>
          </div>
          <table className="tabela">
            <thead>
              <tr>
                <th>O que contou</th>
                <th className="dir">Pontos</th>
              </tr>
            </thead>
            <tbody>
              {r.partes.map((p) => (
                <tr key={p.texto}>
                  <td>{p.texto}</td>
                  <td className="dir">{p.pontos ? `−${p.pontos}` : '0'}</td>
                </tr>
              ))}
              {r.critico && (
                <tr>
                  <td>{r.critico}</td>
                  <td className="dir">limita a nota</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Passo({ rotulo, valor, nota }: { rotulo: string; valor: string; nota: string }) {
  return (
    <div>
      <span>{rotulo}</span>
      <strong>{valor}</strong>
      <span>{nota}</span>
    </div>
  );
}
