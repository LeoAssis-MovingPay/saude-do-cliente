import { RegrasScore, RegrasUso, SimularUso } from '@saude/contracts';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  useEmpresasCadastro,
  usePainelRegras,
  useSalvarRegrasSaude,
  useSimulacaoUso,
} from '../api/consultas';
import type { ClassePrioridade, PainelRegras } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { ExcecoesTpv, NiveisTpv, RegrasTpv } from '../componentes/RegrasTpv';
import { CORES_PRIORIDADE, nomeMesLongo } from '../componentes/tpv';
import { mensagemErro } from './cadastro/comum';

/**
 * Tudo o que define a saúde, a prioridade e os avisos, por tópico. Só admin (a API recusa os outros).
 * Cada campo aponta para um número das regras pelo caminho ("score.faixas.atencao").
 */
interface Campo {
  k: string;
  r: string;
  u?: string;
  a?: string;
}
interface Grupo {
  t: string;
  c?: Campo[];
  m?: { colunas: string[]; linhas: [string, ...string[]][] };
}
const GRAV: [string, string][] = [
  ['Altíssima', 'altissima'],
  ['Alta', 'alta'],
  ['Média', 'media'],
  ['Baixa', 'baixa'],
];
const PRIO: [string, string][] = [['Crítica', 'critica'], ...GRAV.slice(1)];
const TOPICOS: { id: string; nome: string; sobre: string; g: Grupo[] }[] = [
  {
    id: 'saude',
    nome: 'Saúde geral',
    sobre: 'As faixas da nota de 0 a 100 e o ajuste de quem cuida da conta.',
    g: [
      {
        t: 'Faixas da nota',
        c: [
          { k: 'score.faixas.saudavel', r: 'Saudável a partir de', u: 'pontos' },
          { k: 'score.faixas.atencao', r: 'Atenção a partir de', u: 'pontos', a: 'Abaixo disso é Risco' },
        ],
      },
      {
        t: 'Ajuste manual',
        c: [
          { k: 'score.ajusteManual.maximo', r: 'Ajuste máximo', u: 'pontos', a: 'Para mais ou para menos' },
        ],
      },
    ],
  },
  {
    id: 'tickets',
    nome: 'Tickets e DSMM',
    sobre: 'Quanto cada ticket pesa na saúde.',
    g: [
      {
        t: 'Tickets abertos',
        c: [
          { k: 'score.ticketsAbertos.porCritico', r: 'Cada crítico tira', u: 'pontos' },
          { k: 'score.ticketsAbertos.porAlto', r: 'Cada alto tira', u: 'pontos' },
          { k: 'score.ticketsAbertos.maximo', r: 'No máximo', u: 'pontos' },
        ],
      },
      {
        t: 'SUP parado',
        c: [
          { k: 'score.supParado.diasLimite', r: 'Conta depois de', u: 'dias' },
          { k: 'score.supParado.porTicket', r: 'Cada ticket tira', u: 'pontos' },
          { k: 'score.supParado.maximo', r: 'No máximo', u: 'pontos' },
        ],
      },
      {
        t: 'Bug em DSMM',
        m: {
          colunas: ['Pontos', 'Conta depois de (dias)'],
          linhas: PRIO.map(([n, k]) => [n, `score.dsmm.pesos.${k}`, `score.dsmm.carenciaDias.${k}`]),
        },
        c: [{ k: 'score.dsmm.maximo', r: 'No máximo', u: 'pontos' }],
      },
      {
        t: 'Reaberturas em 30 dias',
        c: [
          { k: 'score.reaberturas.porReabertura', r: 'Cada reabertura tira', u: 'pontos' },
          { k: 'score.reaberturas.maximo', r: 'No máximo', u: 'pontos' },
        ],
      },
    ],
  },
  {
    id: 'atendimento',
    nome: 'Atendimento',
    sobre: 'Tempo de resposta e volume de conversas.',
    g: [
      {
        t: '1ª resposta no WhatsApp',
        c: [
          {
            k: 'score.primeiraResposta.minutosPorPonto',
            r: 'Tira 1 ponto a cada',
            u: 'minutos',
            a: 'Acima da média da carteira',
          },
          { k: 'score.primeiraResposta.maximo', r: 'No máximo', u: 'pontos' },
        ],
      },
      {
        t: '1ª resposta no Jira',
        c: [
          {
            k: 'score.primeiraRespostaJira.horasPorPonto',
            r: 'Tira 1 ponto a cada',
            u: 'horas',
            a: 'Acima da média da carteira',
          },
          { k: 'score.primeiraRespostaJira.minimoTickets', r: 'Só com pelo menos', u: 'tickets' },
          { k: 'score.primeiraRespostaJira.maximo', r: 'No máximo', u: 'pontos' },
        ],
      },
      {
        t: 'Volume acima do normal',
        c: [
          { k: 'score.volume.inicio', r: 'Começa em', u: 'vezes', a: 'A média do próprio cliente' },
          { k: 'score.volume.passo', r: 'E a cada', u: 'vezes' },
          { k: 'score.volume.pontosPorPasso', r: 'Tira', u: 'pontos' },
          { k: 'score.volume.maximo', r: 'No máximo', u: 'pontos' },
        ],
      },
    ],
  },
  {
    id: 'atritos',
    nome: 'Atritos e elogios',
    sobre: 'O que tira e o que devolve pontos pela relação com o cliente.',
    g: [
      {
        t: 'Atritos por gravidade',
        m: {
          colunas: ['Pontos', 'Perde o peso em (dias)'],
          linhas: GRAV.map(([n, k]) => [n, `score.atritos.pesos.${k}`, `score.atritos.diasAteZerar.${k}`]),
        },
        c: [{ k: 'score.atritos.maximo', r: 'No máximo', u: 'pontos' }],
      },
      {
        t: 'Elogios',
        c: [
          { k: 'score.elogios.porElogio', r: 'Cada elogio devolve', u: 'pontos' },
          { k: 'score.elogios.dias', r: 'Vale por', u: 'dias' },
          { k: 'score.elogios.maximo', r: 'No máximo', u: 'pontos' },
        ],
      },
      {
        t: 'Pedidos entregues',
        c: [
          { k: 'score.entregas.porEntrega', r: 'Cada entrega devolve', u: 'pontos' },
          { k: 'score.entregas.dias', r: 'Vale por', u: 'dias' },
          { k: 'score.entregas.maximo', r: 'No máximo', u: 'pontos' },
        ],
      },
    ],
  },
  {
    id: 'uso',
    nome: 'Uso e prioridade',
    sobre: 'Quem usa mais o sistema sobe na fila quando a saúde cai.',
    g: [
      {
        t: 'Níveis de uso',
        m: {
          colunas: ['Índice mínimo', 'Peso na prioridade'],
          linhas: ['A', 'B', 'C', 'D', 'E'].map((l, i) => [
            l,
            `uso.niveis.${i}.minimo`,
            `uso.niveis.${i}.peso`,
          ]),
        },
        c: [
          {
            k: 'uso.peso_transacoes',
            r: 'Peso das transações no índice',
            u: '%',
            a: 'O resto é das URs, que só podem somar',
          },
        ],
      },
      {
        t: 'Classes de prioridade',
        c: [
          { k: 'limites.p1', r: 'P1 a partir de' },
          { k: 'limites.p2', r: 'P2 a partir de' },
          { k: 'limites.p3', r: 'P3 a partir de' },
          { k: 'limites.p4', r: 'P4 a partir de', a: 'Abaixo disso é P5' },
        ],
      },
      {
        t: 'Queda de uso, na saúde',
        c: [
          {
            k: 'score.quedaUso.inicioPct',
            r: 'Conta a partir de',
            u: '%',
            a: 'Contra a média dos 3 meses do próprio cliente',
          },
          { k: 'score.quedaUso.pontos', r: 'Tira de início', u: 'pontos' },
          { k: 'score.quedaUso.pctPorPonto', r: 'Mais 1 ponto a cada', u: '%' },
          { k: 'score.quedaUso.maximo', r: 'No máximo', u: 'pontos' },
        ],
      },
    ],
  },
  {
    id: 'registradora',
    nome: 'Registradora',
    sobre: 'A nota separada da registradora e quando ela vira caso crítico.',
    g: [
      {
        t: 'Parcelas sem UR',
        c: [
          { k: 'score.registradora.carenciaDiasUteis', r: 'Espera antes de cobrar', u: 'dias úteis' },
          { k: 'score.registradora.coberturaMinima', r: 'Cobertura esperada', u: '%' },
          { k: 'score.registradora.pontosPorPctCobertura', r: 'Cada 1% abaixo tira', u: 'pontos' },
          { k: 'score.registradora.maximoCobertura', r: 'No máximo', u: 'pontos' },
        ],
      },
      {
        t: 'URs paradas',
        c: [
          { k: 'score.registradora.toleranciaParadasPct', r: 'Tolerância', u: '%' },
          { k: 'score.registradora.pontosPorPctParadas', r: 'Cada 1% acima tira', u: 'pontos' },
          { k: 'score.registradora.maximoParadas', r: 'No máximo', u: 'pontos' },
        ],
      },
      {
        t: 'Vendendo sem UR nova',
        c: [
          {
            k: 'score.registradora.toleranciaDiasSemUr',
            r: 'Tolerância',
            u: 'dias úteis',
            a: 'Passou disso, é caso crítico',
          },
          { k: 'score.registradora.pontosPorDiaSemUr', r: 'Cada dia a mais tira', u: 'pontos' },
          { k: 'score.registradora.maximoDiasSemUr', r: 'No máximo', u: 'pontos' },
        ],
      },
      {
        t: 'Caso crítico',
        c: [
          {
            k: 'score.registradora.paradasCriticoPct',
            r: 'URs paradas a partir de',
            u: '%',
            a: 'Credencial recusada ou sem token também é crítico',
          },
          { k: 'score.registradora.notaMaximaCritico', r: 'Limita a nota a', u: 'pontos' },
          {
            k: 'score.registradora.descontoSaude',
            r: 'Tira da saúde geral',
            u: 'pontos',
            a: 'Zero = não mexe na saúde',
          },
        ],
      },
    ],
  },
  { id: 'tpv', nome: 'TPV', sobre: 'Os níveis que organizam a carteira e o aviso de queda.', g: [] },
  { id: 'excecoes', nome: 'Exceções', sobre: 'Clientes com nível fixo, sempre com motivo.', g: [] },
];

type Valores = Record<string, string>;
const chaves = (g: Grupo) => [
  ...(g.c ?? []).map((c) => c.k),
  ...(g.m?.linhas ?? []).flatMap(([, ...ks]) => ks),
];
const numero = (t: string) => (t.trim() === '' ? Number.NaN : Number(t.trim().replace(',', '.')));
const texto = (v: unknown) => String(v ?? '').replace('.', ',');

function achatar(d: PainelRegras): Valores {
  const r: Valores = { 'uso.prioridade_por': d.uso.prioridade_por };
  const andar = (v: unknown, caminho: string) => {
    if (typeof v === 'number') r[caminho] = texto(v);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) andar(x, `${caminho}.${k}`);
  };
  andar(d.score, 'score');
  andar(d.uso, 'uso');
  andar(d.tpv.config.limites, 'limites');
  return r;
}
/** Volta dos textos para os números, por cima do que veio do servidor. */
function montar<T>(base: T, v: Valores, caminho: string): T {
  if (typeof base === 'number') return (caminho in v ? numero(v[caminho] as string) : base) as T;
  if (Array.isArray(base)) return base.map((x, i) => montar(x, v, `${caminho}.${i}`)) as T;
  if (base && typeof base === 'object')
    return Object.fromEntries(
      Object.entries(base).map(([k, x]) => [k, montar(x, v, `${caminho}.${k}`)]),
    ) as T;
  return base;
}

export function RegrasSaude() {
  const { data, isLoading, error } = usePainelRegras();
  return (
    <>
      <header>
        <h1>Regras</h1>
        <p className="suave" style={{ margin: '4px 0 0' }}>
          Tudo o que define a saúde, a prioridade e os avisos. Só administradores veem esta página.
        </p>
      </header>
      {isLoading ? <Carregando /> : error || !data ? <Falha erro={error} /> : <Conteudo d={data} />}
    </>
  );
}

function Conteudo({ d }: { d: PainelRegras }) {
  const [busca, setBusca] = useSearchParams();
  const salvar = useSalvarRegrasSaude();
  const [base, setBase] = useState(() => achatar(d));
  const [v, setV] = useState(base);
  const topico =
    TOPICOS.find((t) => t.id === busca.get('topico')) ?? (TOPICOS[0] as (typeof TOPICOS)[number]);
  const mudou = (k: string) => v[k] !== base[k];
  const mudar = (k: string, x: string) => {
    salvar.reset();
    setV((a) => ({ ...a, [k]: x }));
  };

  const score = montar(d.score, v, 'score');
  const uso = {
    ...montar(d.uso, v, 'uso'),
    prioridade_por: v['uso.prioridade_por'] as RegrasUso['prioridade_por'],
  };
  const limites = montar(d.tpv.config.limites, v, 'limites');
  const vScore = RegrasScore.safeParse(score);
  const vUso = SimularUso.safeParse({ uso, limites });

  // onde está o erro: o primeiro campo que a regra recusou
  const problema =
    (vScore.success ? null : vScore.error.issues[0]) ?? (vUso.success ? null : vUso.error.issues[0]);
  const prefixo = !vScore.success ? 'score.' : '';
  const caminhoErro = problema ? prefixo + problema.path.join('.') : '';
  const topicoErro =
    problema &&
    TOPICOS.find((t) =>
      t.g.some((g) => chaves(g).some((k) => k === caminhoErro || k.startsWith(`${caminhoErro}.`))),
    );
  const conta = (t: (typeof TOPICOS)[number]) =>
    t.g.flatMap(chaves).filter(mudou).length + (t.id === 'uso' && mudou('uso.prioridade_por') ? 1 : 0);
  const total = TOPICOS.reduce((a, t) => a + conta(t), 0);

  const enviar = () => {
    if (!vScore.success || !vUso.success) return;
    const em = (p: string) => Object.keys(v).some((k) => k.startsWith(p) && mudou(k));
    salvar.mutate(
      {
        metodo: 'PUT',
        corpo: {
          ...(em('score.') ? { score: vScore.data } : {}),
          ...(em('uso.') ? { uso: vUso.data.uso } : {}),
          ...(em('limites.') ? { limites: vUso.data.limites } : {}),
        },
      },
      {
        onSuccess: (r) => {
          const n = achatar(r);
          setBase(n);
          setV(n);
        },
      },
    );
  };
  const ultima = d.historico[0];

  return (
    <div className="regras-pagina">
      <div className="cartao regras-topicos" role="group" aria-label="Tópicos">
        {TOPICOS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={t === topico}
            onClick={() => setBusca({ topico: t.id }, { replace: true })}
          >
            {t.nome}
            {conta(t) > 0 && (
              <small aria-label={conta(t) === 1 ? '1 mudança não salva' : `${conta(t)} mudanças não salvas`}>
                {conta(t)}
              </small>
            )}
          </button>
        ))}
      </div>
      <div className="regras-conteudo">
        <div className="linha entre" style={{ alignItems: 'flex-end' }}>
          <div>
            <h2 style={{ fontSize: 20 }}>{topico.nome}</h2>
            <span className="suave" style={{ fontSize: 14 }}>
              {topico.sobre}
            </span>
          </div>
          {ultima?.criada_por && (
            <span className="suave" style={{ fontSize: 12 }}>
              Score mudado por {ultima.criada_por} em {new Date(ultima.criada_em).toLocaleDateString('pt-BR')}
            </span>
          )}
        </div>

        {topico.id === 'uso' && (
          <div role="radiogroup" aria-label="Quem dá o peso da prioridade" className="cartao">
            <h2 style={{ marginBottom: 8 }}>Quem dá o peso da prioridade</h2>
            {(
              [
                ['tpv', 'TPV', 'Como é hoje: quem movimenta mais dinheiro sobe na fila'],
                ['uso', 'Uso do sistema', 'Transações e URs; o TPV fica só para consulta'],
              ] as const
            ).map(([id, nome, nota]) => (
              <label key={id} className="linha" style={{ gap: 10, fontSize: 14, minHeight: 40 }}>
                <input
                  type="radio"
                  name="prioridade_por"
                  checked={v['uso.prioridade_por'] === id}
                  onChange={() => mudar('uso.prioridade_por', id)}
                />
                <span>
                  <strong>{nome}</strong> <span className="suave">{nota}</span>
                </span>
              </label>
            ))}
          </div>
        )}

        {topico.g.length > 0 && (
          <div className="regras-grade">
            {topico.g.map((g) => (
              <section
                key={g.t}
                className="cartao"
                style={{ display: 'grid', gap: 14, alignContent: 'start' }}
              >
                <h2>{g.t}</h2>
                {g.m && (
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th aria-label={g.t} />
                        {g.m.colunas.map((c) => (
                          <th key={c}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {g.m.linhas.map(([nome, ...ks]) => (
                        <tr key={nome}>
                          <td style={{ fontWeight: 600 }}>{nome}</td>
                          {ks.map((k, i) => (
                            <td key={k} style={{ padding: '6px 16px' }}>
                              <Numero
                                k={k}
                                v={v}
                                mudou={mudou(k)}
                                mudar={mudar}
                                rotulo={`${nome}, ${g.m?.colunas[i]}`}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {g.c?.map((c) => (
                  <div key={c.k} className="regra-campo">
                    <label htmlFor={c.k}>
                      {c.r}
                      {c.a && <small>{c.a}</small>}
                    </label>
                    <span>
                      <Numero id={c.k} k={c.k} v={v} mudou={mudou(c.k)} mudar={mudar} />
                      <em>{c.u ?? ''}</em>
                    </span>
                  </div>
                ))}
              </section>
            ))}
          </div>
        )}
        {topico.id === 'uso' && <Simulacao uso={uso} limites={limites} valido={vUso.success} />}
        {topico.id === 'tpv' && (
          <>
            <NiveisTpv d={d.tpv} />
            <RegrasTpv d={d.tpv} />
          </>
        )}
        {topico.id === 'excecoes' && (
          <>
            <ExcecoesUso d={d} />
            <ExcecoesTpv d={d.tpv} />
          </>
        )}

        {(topico.g.length > 0 || total > 0) && (
          <div className="regras-salvar">
            <span
              role="status"
              style={{ marginRight: 'auto', fontSize: 14 }}
              className={problema || salvar.error ? 'erro' : ''}
            >
              {problema
                ? `${topicoErro ? `Em ${topicoErro.nome}: ` : ''}${problema.code === 'custom' ? problema.message : 'confira os números; há campo vazio ou fora do limite'}.`
                : salvar.error
                  ? mensagemErro(salvar.error)
                  : total
                    ? total === 1
                      ? '1 mudança não salva'
                      : `${total} mudanças não salvas`
                    : salvar.isSuccess
                      ? 'Salvo. A saúde de todos é recalculada em alguns minutos.'
                      : 'Nenhuma mudança'}
            </span>
            <button
              type="button"
              className="botao"
              disabled={!total || salvar.isPending}
              onClick={() => setV(base)}
            >
              Descartar
            </button>
            <button
              type="button"
              className="botao primario"
              disabled={!total || !!problema || salvar.isPending}
              onClick={enviar}
            >
              Salvar regras
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Numero({
  id,
  k,
  v,
  mudou,
  mudar,
  rotulo,
}: {
  id?: string;
  k: string;
  v: Valores;
  mudou: boolean;
  mudar: (k: string, x: string) => void;
  rotulo?: string;
}) {
  return (
    <input
      id={id}
      aria-label={rotulo}
      className={`campo curto${mudou ? ' mudou' : ''}`}
      inputMode="decimal"
      value={v[k] ?? ''}
      aria-invalid={Number.isNaN(numero(v[k] ?? ''))}
      onChange={(e) => mudar(k, e.target.value)}
    />
  );
}

function Selo({ p }: { p: { classe: ClassePrioridade; valor: number } }) {
  const [fundo, cor] = CORES_PRIORIDADE[p.classe];
  return (
    <span className="selo-prioridade" style={{ background: fundo, color: cor }}>
      {p.classe} · {p.valor}
    </span>
  );
}

/** Como a carteira fica com o que está na tela, antes de salvar. */
function Simulacao({
  uso,
  limites,
  valido,
}: { uso: RegrasUso; limites: SimularUso['limites']; valido: boolean }) {
  const [pedido, setPedido] = useState({ uso, limites });
  const [soMuda, setSoMuda] = useState(true);
  const chave = JSON.stringify({ uso, limites });
  useEffect(() => {
    if (!valido) return;
    const t = setTimeout(() => setPedido(JSON.parse(chave)), 400);
    return () => clearTimeout(t);
  }, [chave, valido]);
  const { data, error, isLoading } = useSimulacaoUso(pedido.uso, pedido.limites, true);
  if (isLoading) return <Carregando />;
  if (error || !data) return <Falha erro={error} />;
  const semUso = data.com_transacoes === 0 && data.com_urs === 0;
  const muda = data.linhas.filter((l) => l.por_tpv.classe !== l.por_uso.classe);
  const sobem = muda.filter((l) => l.por_uso.valor > l.por_tpv.valor).length;
  const linhas = (soMuda ? muda : data.linhas).slice(0, 100);
  return (
    <section className="cartao" style={{ padding: 0 }}>
      <div className="filtros-linha">
        <div>
          <h2>Como a carteira ficaria pelo uso</h2>
          <span className="suave" style={{ fontSize: 13 }}>
            {semUso
              ? 'Ainda não chegaram transações nem URs. A simulação aparece depois da primeira rodada da rotina de uso.'
              : `${muda.length} clientes mudam de classe: ${sobem} sobem e ${muda.length - sobem} descem. Dados de ${nomeMesLongo(data.mes)}: ${data.com_transacoes} com transações, ${data.com_urs} com URs.`}
          </span>
        </div>
        {!semUso && (
          <label className="linha" style={{ gap: 8, fontSize: 14, minHeight: 40 }}>
            <input type="checkbox" checked={soMuda} onChange={(e) => setSoMuda(e.target.checked)} />
            Só quem muda
          </label>
        )}
      </div>
      {!semUso && (
        <div className="rolagem">
          <table className="tabela" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Cliente</th>
                <th className="dir">Saúde</th>
                <th className="dir">Transações</th>
                <th className="dir">URs</th>
                <th className="dir">Índice de uso</th>
                <th>Nível TPV → uso</th>
                <th>Prioridade TPV → uso</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontWeight: 600 }}>{l.nome}</td>
                  <td className="dir">{l.score ?? '—'}</td>
                  <td className="dir">{l.transacoes?.toLocaleString('pt-BR') ?? '—'}</td>
                  <td className="dir">{l.urs?.toLocaleString('pt-BR') ?? '—'}</td>
                  <td className="dir">{l.indice ?? '—'}</td>
                  <td>
                    {l.nivel_tpv ?? '—'} → <strong>{l.nivel_uso ?? '—'}</strong>
                    {l.fixo ? ' (fixo)' : ''}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <Selo p={l.por_tpv} /> → <Selo p={l.por_uso} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {linhas.length === 0 && (
            <p className="suave" style={{ padding: '0 24px' }}>
              Ninguém muda de classe com estas regras.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function ExcecoesUso({ d }: { d: PainelRegras }) {
  const salvar = useSalvarRegrasSaude();
  const empresas = useEmpresasCadastro('', false);
  const vazio = { empresa_id: '', letra: 'A', motivo: '', valido_ate: '' };
  const [nova, setNova] = useState(vazio);
  return (
    <section className="cartao" style={{ display: 'grid', gap: 14 }}>
      <div>
        <h2>Nível de uso fixo</h2>
        <span className="suave" style={{ fontSize: 13 }}>
          Para quem é estratégico, mas usa pouco o sistema. Vale na prioridade quando ela é pelo uso.
        </span>
      </div>
      {d.excecoes_uso.map((x) => (
        <div key={x.empresa_id} className="lancamento-item" style={{ opacity: x.vencida ? 0.55 : 1 }}>
          <span className="selo-nivel" style={{ background: '#eff4ff', color: 'var(--primaria)' }}>
            {x.letra}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Link to={`/empresas/${x.empresa_id}`} style={{ fontWeight: 600 }}>
              {x.empresa_nome}
            </Link>
            <div style={{ fontSize: 13 }}>{x.motivo}</div>
            <div className="suave" style={{ fontSize: 12 }}>
              {x.valido_ate
                ? `${x.vencida ? 'venceu em' : 'até'} ${new Date(`${x.valido_ate}T12:00:00`).toLocaleDateString('pt-BR')}`
                : 'sem data para acabar'}{' '}
              · por {x.criado_por}
            </div>
          </div>
          <button
            type="button"
            className="botao perigo"
            disabled={salvar.isPending}
            onClick={() => salvar.mutate({ caminho: `/excecoes-uso/${x.empresa_id}`, metodo: 'DELETE' })}
          >
            Remover
          </button>
        </div>
      ))}
      <form
        className="linha"
        style={{ alignItems: 'flex-end' }}
        onSubmit={(e) => {
          e.preventDefault();
          salvar.mutate(
            {
              caminho: '/excecoes-uso',
              metodo: 'POST',
              corpo: { ...nova, motivo: nova.motivo.trim(), valido_ate: nova.valido_ate || null },
            },
            { onSuccess: () => setNova(vazio) },
          );
        }}
      >
        <label className="rotulo-campo" style={{ flex: '1 1 200px' }}>
          Empresa
          <select
            className="campo"
            required
            value={nova.empresa_id}
            onChange={(e) => setNova({ ...nova, empresa_id: e.target.value })}
          >
            <option value="">Selecione</option>
            {empresas.data?.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nome}
              </option>
            ))}
          </select>
        </label>
        <label className="rotulo-campo">
          Nível
          <select
            className="campo"
            value={nova.letra}
            onChange={(e) => setNova({ ...nova, letra: e.target.value })}
          >
            {['A', 'B', 'C', 'D', 'E'].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label className="rotulo-campo" style={{ flex: '2 1 220px' }}>
          Motivo
          <input
            className="campo"
            required
            minLength={3}
            value={nova.motivo}
            onChange={(e) => setNova({ ...nova, motivo: e.target.value })}
          />
        </label>
        <label className="rotulo-campo">
          Vale até (opcional)
          <input
            className="campo"
            type="date"
            value={nova.valido_ate}
            onChange={(e) => setNova({ ...nova, valido_ate: e.target.value })}
          />
        </label>
        <button type="submit" className="botao primario" disabled={salvar.isPending}>
          Fixar nível
        </button>
      </form>
      {salvar.error && <span className="erro">{mensagemErro(salvar.error)}</span>}
    </section>
  );
}
