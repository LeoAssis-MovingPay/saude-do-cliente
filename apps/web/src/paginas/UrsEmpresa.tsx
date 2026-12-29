import { type ReactNode, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useUrsDaEmpresa } from '../api/consultas';
import { ROTULO_STATUS, idade } from '../api/suporte';
import type { UrsDaEmpresa } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { Passo, SeloRegistradora, diaCurto, diasDoGrafico, n0, p1 } from '../componentes/SecaoRegistradora';
import { BarrasRanking, GraficoEmpilhado, GraficoLinha } from '../componentes/graficos';
import { ModalNovaDemanda, copiar } from '../componentes/suporte/comum';
import { nomeMesLongo, pct } from '../componentes/tpv';
import { Grafico } from './Registradora';

const CREDENCIAL = {
  ok: ['Aceita', 'saudavel'],
  recusada: ['Recusada pela registradora', 'risco'],
  sem_token: ['Sem token ativo', 'risco'],
} as const;
const ACAO_CREDENCIAL = {
  recusada: 'Trocar a credencial do cliente na registradora. Enquanto ela for recusada, nada chega lá.',
  sem_token: 'Gerar o token do cliente na registradora. Sem ele, nada chega lá.',
};
const quando = (v: string | null) =>
  v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const fimDeSemana = (d: string) => [0, 6].includes(new Date(`${d}T12:00:00`).getDay());

/** Tudo sobre as URs de um cliente: onde param, por quê, em quantas lojas, e a demanda pronta para abrir. */
export function UrsEmpresa() {
  const { id = '' } = useParams();
  const { data, isLoading, error } = useUrsDaEmpresa(id);
  if (isLoading) return <Carregando />;
  if (error || !data) return <Falha erro={error} />;
  return (
    <>
      <nav className="suave">
        <Link to="/empresas">Empresas</Link> / <Link to={`/empresas/${id}`}>{data.empresa.nome}</Link> / URs e
        registradora
      </nav>
      {data.registradora ? (
        <Conteudo dados={data} r={data.registradora} />
      ) : (
        <section className="cartao">
          <h1>{data.empresa.nome}</h1>
          <p className="suave">
            {data.empresa.nao_usa_ur
              ? 'Marcada como "Não usa UR". Para voltar a acompanhar, desmarque em Editar empresa.'
              : 'A rotina do servidor ainda não leu URs desta empresa. Se ela não registra recebíveis, marque "Não usa UR" em Editar empresa.'}
          </p>
        </section>
      )}
    </>
  );
}

function Conteudo({ dados, r }: { dados: UrsDaEmpresa; r: NonNullable<UrsDaEmpresa['registradora']> }) {
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const criando = params.get('demanda') === 'nova';
  const abrir = (sim: boolean) => setParams(sim ? { demanda: 'nova' } : {}, { replace: true });
  const nome = r.registradoras.join(' e ');
  const demandas = dados.demandas ?? [];
  const [textoCred, tomCred] = CREDENCIAL[r.credencial];
  const contam = r.dias.filter((d) => !d.na_carencia);
  const ultimoBom = [...r.dias].reverse().find((d) => d.aceitas > 0)?.dia;
  const passos = [
    ...(r.credencial === 'ok' ? [] : [ACAO_CREDENCIAL[r.credencial]]),
    ...r.motivos.map(
      (m) =>
        `${m.acao} (${m.texto.toLowerCase()}: ${n0(m.urs)} URs${m.lojas ? ` em ${n0(m.lojas)} ${m.lojas === 1 ? 'loja' : 'lojas'}` : ''}).`,
    ),
    ...(r.diasSemUr > 0
      ? [`Conferir a geração de URs: o cliente vende e não gera UR há ${r.diasSemUr} dias úteis.`]
      : []),
  ];
  const cobertura = contam.filter((d) => d.parcelas && !fimDeSemana(d.dia));

  return (
    <>
      <header className="cartao linha entre">
        <div>
          <h1>URs e registradora</h1>
          <div className="linha" style={{ gap: 8, marginTop: 6 }}>
            <SeloRegistradora s={r.situacao} />
            <span className="suave">
              {nome} · lido em {quando(r.lido_em)}
            </span>
          </div>
        </div>
        <div className="linha" style={{ gap: 20 }}>
          <span>
            <strong style={{ fontSize: 40 }}>{r.nota ?? '—'}</strong> <span className="suave">de 100</span>
          </span>
          <button
            type="button"
            className={`botao ${demandas.length ? '' : 'primario'}`}
            onClick={() => abrir(true)}
          >
            Criar demanda no Suporte
          </button>
        </div>
      </header>

      {demandas.length > 0 && (
        <section className="cartao lista-simples">
          <h2>Já tem demanda aberta sobre isso</h2>
          {demandas.map((d) => (
            <article key={d.id} className="linha-simples">
              <div className="linha-simples-texto">
                <Link to={`/suporte/demandas/${d.id}`}>
                  <strong>{d.titulo}</strong>
                </Link>
                <span className="suave">
                  {ROTULO_STATUS[d.status]} · {d.dono_nome ?? 'sem dono'} · aberta há {idade(d.criado_em)}
                </span>
              </div>
            </article>
          ))}
        </section>
      )}

      <section className="cartao" style={{ display: 'grid', gap: 18 }}>
        <div>
          <h2>Da venda até a registradora</h2>
          <span className="suave" style={{ fontSize: 13 }}>
            De {diaCurto(r.de)} a {diaCurto(r.ate)}. Os últimos {r.carencia_dias_uteis} dias úteis ficam fora:
            a UR ainda pode estar a caminho.
          </span>
        </div>
        <div className="caminho-ur">
          <Passo
            rotulo="Parcelas que precisam de UR"
            valor={n0(r.parcelas)}
            nota={r.parcelas == null ? 'MySQL não lido' : 'vendas no período'}
          />
          <Passo rotulo="Parcelas com UR" valor={n0(r.parcelasComUr)} nota={p1(r.coberturaPct)} />
          <Passo rotulo="URs enviadas" valor={n0(r.urs)} nota="cada uma junta várias parcelas" />
          <Passo
            rotulo={`Aceitas pela ${nome}`}
            valor={n0(r.urs - r.paradas)}
            nota={r.paradasPct == null ? '—' : p1(100 - r.paradasPct)}
          />
          <Passo rotulo="Paradas" valor={n0(r.paradas)} nota={p1(r.paradasPct)} />
        </div>
        <dl className="fatos-linha">
          <div>
            <dt>Credencial</dt>
            <dd>
              <span className={`badge ${tomCred}`}>{textoCred}</span>
            </dd>
          </div>
          <div>
            <dt>Última UR criada</dt>
            <dd>{quando(r.ultima_ur)}</dd>
          </div>
          <div>
            <dt>Último dia com UR aceita</dt>
            <dd>{ultimoBom ? diaCurto(ultimoBom) : 'nenhum em 21 dias'}</dd>
          </div>
          <div>
            <dt>Peso na saúde</dt>
            <dd>{r.desconto_saude ? `−${r.desconto_saude} pontos` : 'nenhum'}</dd>
          </div>
        </dl>
      </section>

      {passos.length > 0 && (
        <section className="cartao">
          <h2>O que fazer</h2>
          <ol className="passos-ur">
            {passos.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        </section>
      )}

      <section className="cartao" style={{ padding: 0 }}>
        <div style={{ padding: '20px 24px 8px' }}>
          <h2>Por que pararam</h2>
          {!r.tem_detalhe && r.motivos.length > 0 && (
            <span className="suave" style={{ fontSize: 13 }}>
              Só dos últimos 8 dias, por isso não soma o total. Lojas, bandeiras e o período inteiro aparecem
              depois da próxima leitura da registradora.
            </span>
          )}
        </div>
        {r.motivos.length === 0 ? (
          <p className="suave" style={{ padding: '0 24px 16px' }}>
            Nenhuma UR parada.
          </p>
        ) : (
          <div className="rolagem">
            <table className="tabela" style={{ minWidth: 760 }}>
              <thead>
                <tr>
                  <th>Motivo</th>
                  <th className="dir">URs</th>
                  <th className="dir">Parte</th>
                  <th className="dir">Lojas</th>
                  <th className="dir">Primeira</th>
                  <th className="dir">Última</th>
                  <th>Resposta</th>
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
                    <td className="dir">
                      {r.tem_detalhe && r.paradas ? p1((m.urs / r.paradas) * 100) : '—'}
                    </td>
                    <td className="dir">
                      {n0(m.lojas)}
                      {m.maior != null && (m.lojas ?? 0) > 1 && (
                        <div className="suave" style={{ fontSize: 12 }}>
                          maior: {n0(m.maior)} URs
                        </div>
                      )}
                    </td>
                    <td className="dir">{diaCurto(m.desde)}</td>
                    <td className="dir">{m.ate ? diaCurto(m.ate) : '—'}</td>
                    <td>
                      {m.http.length
                        ? `HTTP ${m.http.join(', ')}`
                        : m.lojas == null
                          ? '—'
                          : 'não chegou a ser enviada'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grade" style={{ ['--min' as string]: '420px' }}>
        <Grafico titulo="URs por dia" nota="O que a registradora aceitou e o que parou">
          <GraficoEmpilhado dias={diasDoGrafico(r.dias)} bom="Aceitas" ruim="Paradas" />
        </Grafico>
        <Grafico titulo="Parcelas com UR, por dia da venda" nota="Só dias úteis que já contam na nota">
          {cobertura.length > 1 ? (
            <GraficoLinha
              rotulo="Parcelas com UR por dia"
              altura={228}
              teto={100}
              pontos={cobertura.map((x) => ({
                nome: diaCurto(x.dia),
                valor: x.parcelas ? ((x.parcelasComUr ?? 0) / x.parcelas) * 100 : null,
                nota: `${n0(x.parcelasComUr)} de ${n0(x.parcelas)}`,
              }))}
              valor={p1}
              eixo={(v) => `${v}%`}
            />
          ) : (
            <p className="suave">As parcelas aparecem quando a rotina conseguir ler o MySQL.</p>
          )}
        </Grafico>
        <Grafico titulo="Por bandeira" nota="Tamanho = URs enviadas; em vermelho, as paradas">
          <BarrasRanking
            vazio="Aparece depois da próxima leitura da registradora."
            itens={r.bandeiras.map((b) => ({
              id: b.codigo,
              nome: b.nome === '?' ? 'Não informada' : b.nome,
              valor: b.urs,
              ruim: b.paradas,
              texto: n0(b.urs),
              nota: b.paradas
                ? `${n0(b.paradas)} paradas (${p1((b.paradas / b.urs) * 100)})`
                : 'nenhuma parada',
            }))}
          />
        </Grafico>
        <Grafico titulo="URs por mês" nota="Criadas nos meses fechados">
          <BarrasRanking
            vazio="Ainda sem mês fechado."
            itens={r.urs_por_mes.map((m, i) => {
              const antes = r.urs_por_mes[i - 1]?.urs;
              return {
                id: m.mes,
                nome: nomeMesLongo(m.mes),
                valor: m.urs,
                texto: n0(m.urs),
                nota: antes ? `${pct(((m.urs - antes) / antes) * 100)} no mês` : undefined,
              };
            })}
          />
        </Grafico>
      </section>

      <section className="cartao" style={{ padding: 0 }}>
        <h2 style={{ padding: '20px 24px 8px' }}>Dia a dia</h2>
        <div className="rolagem">
          <table className="tabela" style={{ minWidth: 820 }}>
            <thead>
              <tr>
                <th>Dia</th>
                <th className="dir">Parcelas</th>
                <th className="dir">Com UR</th>
                <th className="dir">URs enviadas</th>
                <th className="dir">Aceitas</th>
                <th className="dir">Paradas</th>
                <th>Motivo principal</th>
              </tr>
            </thead>
            <tbody>
              {[...r.dias]
                .reverse()
                .filter((d) => d.urs || d.parcelas)
                .map((d) => (
                  <tr key={d.dia}>
                    <td>
                      {diaCurto(d.dia)}{' '}
                      {d.na_carencia && (
                        <span className="etiqueta tom-cinza" title="Ainda não conta na nota">
                          a caminho
                        </span>
                      )}
                    </td>
                    <td className="dir">{n0(d.parcelas)}</td>
                    <td className="dir">
                      {d.parcelas ? p1(((d.parcelasComUr ?? 0) / d.parcelas) * 100) : '—'}
                    </td>
                    <td className="dir">{n0(d.urs)}</td>
                    <td className="dir">{n0(d.aceitas)}</td>
                    <td className="dir">
                      {d.urs > d.aceitas ? (
                        <strong className="numero-ruim">{n0(d.urs - d.aceitas)}</strong>
                      ) : (
                        '0'
                      )}
                    </td>
                    <td>{d.motivo ?? ''}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grade" style={{ ['--min' as string]: '380px' }}>
        <article className="cartao">
          <h2 style={{ marginBottom: 10 }}>De onde sai a nota {r.nota ?? '—'}</h2>
          <table className="tabela">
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
        </article>
        {r.consultas.length > 0 && (
          <article
            className="cartao"
            style={{ display: 'grid', gap: 10, alignContent: 'start', minWidth: 0 }}
          >
            <h2>Ver quais lojas</h2>
            <p className="suave" style={{ margin: 0 }}>
              O painel não guarda documento de lojista. Esta consulta lista as URs paradas no MongoDB, banco{' '}
              <code>registradora</code>.
            </p>
            {r.consultas.map((c) => (
              <Consulta key={c} texto={c} />
            ))}
          </article>
        )}
      </section>

      {criando && dados.nova_demanda && (
        <ModalNovaDemanda
          inicial={{ ...dados.nova_demanda, empresa_id: dados.empresa.id }}
          aoFechar={() => abrir(false)}
          aoCriar={(d) => navegar(`/suporte/demandas/${d}`)}
        />
      )}
    </>
  );
}

function Consulta({ texto }: { texto: string }): ReactNode {
  const [aviso, setAviso] = useState('Copiar');
  return (
    <div className="consulta">
      <pre>{texto}</pre>
      <button
        type="button"
        className="botao botao-pequeno"
        onClick={async () => setAviso((await copiar(texto)) ? 'Copiado' : 'Não copiou')}
      >
        <span aria-live="polite">{aviso}</span>
      </button>
    </div>
  );
}
