import { REGRAS_USO_PADRAO, RegrasScore, RegrasUso, SimularUso } from '@saude/contracts';
import { type ConfigScore, PRIORIDADE_PADRAO } from '@saude/score-engine';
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
import { CabecalhoTopico, CartaoResumo, type ItemMenu, MenuRegras } from '../componentes/regras/pecas';
import { SimuladorPrioridade, SimuladorRegistradora } from '../componentes/regras/simuladores';
import { CORES_PRIORIDADE, nomeMesLongo, reais } from '../componentes/tpv';
import { mensagemErro } from './cadastro/comum';

/**
 * Tudo o que define a saúde, a prioridade e os avisos, por tópico. Só admin (a API recusa os outros).
 * Cada regra é uma frase com os números dentro: "{score.faixas.atencao}" vira o campo daquele número.
 */
interface Grupo {
  t: string;
  frases?: string[];
  tabela?: { colunas: string[]; linhas: [string, ...string[]][] };
  /** Liga e desliga: [nome, chave]. */
  marcas?: [string, string][];
  /** Um caso concreto com os números que estão na tela. */
  exemplo?: (s: RegrasScore) => string;
}
interface Topico {
  id: string;
  nome: string;
  grupo?: string;
  sobre: string;
  resumo: (d: PainelRegras) => string;
  g: Grupo[];
}

const f = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const pts = (n: number) => `${f(n)} ${n === 1 ? 'ponto' : 'pontos'}`;
/** Como o motor fecha cada sinal: arredonda e respeita o teto. */
const teto = (pontos: number, maximo: number) => Math.min(maximo, Math.max(0, Math.round(pontos)));

const GRAV: [string, string][] = [
  ['Altíssima', 'altissima'],
  ['Alta', 'alta'],
  ['Média', 'media'],
  ['Baixa', 'baixa'],
];
const PRIO: [string, string][] = [['Altíssima', 'critica'], ...GRAV.slice(1)];

const TOPICOS: Topico[] = [
  {
    id: 'saude',
    nome: 'Faixas da nota',
    grupo: 'Saúde (0 a 100)',
    sobre:
      'Todo cliente começa em 100 e perde pontos pelos sinais dos próximos tópicos. Aqui fica o corte de cada cor.',
    resumo: (d) => `Saudável ${d.score.faixas.saudavel}, atenção ${d.score.faixas.atencao}`,
    g: [
      {
        t: 'Cores',
        frases: [
          'Saudável a partir de {score.faixas.saudavel} pontos.',
          'Atenção a partir de {score.faixas.atencao} pontos. Abaixo disso é Risco.',
        ],
        exemplo: (s) =>
          `Risco vai de 0 a ${f(s.faixas.atencao - 1)}, Atenção de ${f(s.faixas.atencao)} a ${f(s.faixas.saudavel - 1)} e Saudável de ${f(s.faixas.saudavel)} a 100.`,
      },
      {
        t: 'Ajuste de quem cuida da conta',
        frases: ['A pessoa pode somar ou tirar até {score.ajusteManual.maximo} pontos, sempre com uma nota.'],
      },
    ],
  },
  {
    id: 'tickets',
    nome: 'Tickets e DSMM',
    sobre: 'Quanto cada ticket do Jira tira da saúde enquanto está aberto.',
    resumo: (d) =>
      `até −${f(d.score.ticketsAbertos.maximo + d.score.supParado.maximo + d.score.dsmm.maximo + d.score.reaberturas.maximo)} somados`,
    g: [
      {
        t: 'Tickets SUP abertos',
        frases: [
          'Cada SUP de prioridade Altíssima tira {score.ticketsAbertos.porCritico} pontos.',
          'Cada SUP de prioridade Alta tira {score.ticketsAbertos.porAlto} pontos.',
          'Somados, tiram no máximo {score.ticketsAbertos.maximo} pontos.',
        ],
        exemplo: ({ ticketsAbertos: t }) =>
          `2 SUPs Altíssima e 1 Alta abertos tiram ${pts(teto(2 * t.porCritico + t.porAlto, t.maximo))}.`,
      },
      {
        t: 'SUP parado',
        frases: [
          'Conta quando está em andamento há mais de {score.supParado.diasLimite} dias.',
          'Cada um tira {score.supParado.porTicket} pontos.',
          'Somados, tiram no máximo {score.supParado.maximo} pontos.',
        ],
        exemplo: ({ supParado: t }) =>
          `3 SUPs abertos há ${f(t.diasLimite + 2)} dias tiram ${pts(teto(3 * t.porTicket, t.maximo))}.`,
      },
      {
        t: 'Bug em DSMM',
        tabela: {
          colunas: ['Tira (pontos)', 'Só depois de (dias)'],
          linhas: PRIO.map(([n, k]) => [n, `score.dsmm.pesos.${k}`, `score.dsmm.carenciaDias.${k}`]),
        },
        frases: ['Somados, tiram no máximo {score.dsmm.maximo} pontos.'],
        exemplo: ({ dsmm: t }) =>
          `Um bug de prioridade Alta não pesa nos primeiros ${f(t.carenciaDias.alta)} dias; depois tira ${pts(teto(t.pesos.alta, t.maximo))}.`,
      },
      {
        t: 'SUP reaberto',
        frases: [
          'Cada SUP reaberto nos últimos 30 dias tira {score.reaberturas.porReabertura} pontos.',
          'Somados, tiram no máximo {score.reaberturas.maximo} pontos.',
        ],
        exemplo: ({ reaberturas: t }) =>
          `2 reaberturas no mês tiram ${pts(teto(2 * t.porReabertura, t.maximo))}.`,
      },
    ],
  },
  {
    id: 'atendimento',
    nome: 'Atendimento',
    sobre: 'Quanto a demora para responder e o excesso de conversas tiram da saúde.',
    resumo: (d) =>
      `até −${f(d.score.primeiraResposta.maximo + d.score.primeiraRespostaJira.maximo + d.score.volume.maximo)} somados`,
    g: [
      {
        t: '1ª resposta no WhatsApp',
        frases: [
          'Tira 1 ponto a cada {score.primeiraResposta.minutosPorPonto} minutos acima da média da carteira.',
          'Tira no máximo {score.primeiraResposta.maximo} pontos.',
        ],
        exemplo: ({ primeiraResposta: t }) =>
          `Quem espera 30 minutos a mais que a média perde ${pts(teto(30 / t.minutosPorPonto, t.maximo))}.`,
      },
      {
        t: '1ª resposta nos SUP',
        frases: [
          'Tira 1 ponto a cada {score.primeiraRespostaJira.horasPorPonto} horas acima da média da carteira.',
          'Só vale com pelo menos {score.primeiraRespostaJira.minimoTickets} SUPs em 30 dias.',
          'Tira no máximo {score.primeiraRespostaJira.maximo} pontos.',
        ],
        exemplo: ({ primeiraRespostaJira: t }) =>
          `6 horas a mais que a média tiram ${pts(teto(6 / t.horasPorPonto, t.maximo))}.`,
      },
      {
        t: 'Conversas acima do normal',
        frases: [
          'Conta a partir de {score.volume.inicio} vezes a média do próprio cliente.',
          'A cada {score.volume.passo} vezes a mais, tira {score.volume.pontosPorPasso} pontos.',
          'Tira no máximo {score.volume.maximo} pontos.',
        ],
        exemplo: ({ volume: t }) =>
          `Quem fala 2 vezes o normal perde ${pts(teto(((2 - t.inicio) / t.passo) * t.pontosPorPasso, t.maximo))}.`,
      },
    ],
  },
  {
    id: 'atritos',
    nome: 'Atritos e elogios',
    sobre: 'O que a relação com o cliente tira e o que ela devolve.',
    resumo: (d) =>
      `até −${f(d.score.atritos.maximo)} e +${f(d.score.elogios.maximo + d.score.entregas.maximo)}`,
    g: [
      {
        t: 'Atritos',
        tabela: {
          colunas: ['Tira no dia (pontos)', 'Some em (dias)'],
          linhas: GRAV.map(([n, k]) => [n, `score.atritos.pesos.${k}`, `score.atritos.diasAteZerar.${k}`]),
        },
        frases: ['Somados, tiram no máximo {score.atritos.maximo} pontos.'],
        exemplo: ({ atritos: t }) =>
          `Um atrito de gravidade Alta tira ${pts(teto(t.pesos.alta, t.maximo))} no dia, ${pts(teto(t.pesos.alta / 2, t.maximo))} depois de ${f(t.diasAteZerar.alta / 2)} dias e some em ${f(t.diasAteZerar.alta)}.`,
      },
      {
        t: 'Elogios',
        frases: [
          'Cada elogio devolve {score.elogios.porElogio} pontos e vale por {score.elogios.dias} dias.',
          'Somados, devolvem no máximo {score.elogios.maximo} pontos.',
        ],
        exemplo: ({ elogios: t }) => `2 elogios devolvem ${pts(teto(2 * t.porElogio, t.maximo))}.`,
      },
      {
        t: 'Pedidos entregues',
        frases: [
          'Cada pedido do cliente entregue devolve {score.entregas.porEntrega} pontos e vale por {score.entregas.dias} dias.',
          'Somados, devolvem no máximo {score.entregas.maximo} pontos.',
        ],
        exemplo: ({ entregas: t }) => `3 entregas devolvem ${pts(teto(3 * t.porEntrega, t.maximo))}.`,
      },
    ],
  },
  {
    id: 'queda',
    nome: 'Queda de uso',
    sobre:
      'Cliente que passa a transacionar bem menos pode estar saindo. A conta é contra a média dele mesmo nos 3 meses anteriores, já descontado o que a carteira toda variou.',
    resumo: (d) => `a partir de ${f(d.score.quedaUso.inicioPct)}% de queda`,
    g: [
      {
        t: 'Queda nas transações do mês',
        frases: [
          'Conta a partir de {score.quedaUso.inicioPct} % de queda e já tira {score.quedaUso.pontos} pontos.',
          'Tira mais 1 ponto a cada {score.quedaUso.pctPorPonto} % a mais de queda.',
          'Tira no máximo {score.quedaUso.maximo} pontos.',
        ],
        exemplo: ({ quedaUso: t }) =>
          40 < t.inicioPct
            ? 'Uma queda de 40% ainda não tira pontos.'
            : `Uma queda de 40% tira ${pts(teto(t.pontos + (40 - t.inicioPct) / t.pctPorPonto, t.maximo))}.`,
      },
    ],
  },
  {
    id: 'peso_uso',
    nome: 'Peso pelo uso',
    sobre:
      'O mesmo problema tira mais pontos de quem mais usa o sistema. Os pontos do sinal são multiplicados pelo peso do nível de uso do cliente; o limite de cada sinal continua o mesmo.',
    resumo: ({ score: { pesoUso: p } }) =>
      Object.values(p.sinais).some(Boolean)
        ? `de ${f(Math.min(...Object.values(p.niveis)))} a ${f(Math.max(...Object.values(p.niveis)))} vezes`
        : 'desligado',
    g: [
      {
        t: 'Multiplicador por nível',
        tabela: {
          colunas: ['Multiplica por'],
          linhas: [
            ['A (usa mais)', 'score.pesoUso.niveis.A'],
            ['B', 'score.pesoUso.niveis.B'],
            ['C', 'score.pesoUso.niveis.C'],
            ['D', 'score.pesoUso.niveis.D'],
            ['E (usa menos)', 'score.pesoUso.niveis.E'],
          ],
        },
        exemplo: ({ atritos: a, pesoUso: { niveis: n, sinais } }) =>
          sinais.atritos
            ? `o mesmo atrito de gravidade Alta tira ${pts(teto(a.pesos.alta * n.A, a.maximo))} de um cliente nível A e ${pts(teto(a.pesos.alta * n.E, a.maximo))} de um nível E.`
            : 'atritos estão desmarcados ao lado, então pesam igual para todos.',
      },
      {
        t: 'Em quais sinais vale',
        marcas: [
          ['Tickets SUP abertos', 'score.pesoUso.sinais.tickets_abertos'],
          ['SUP parado', 'score.pesoUso.sinais.sup_parado'],
          ['Bug em DSMM', 'score.pesoUso.sinais.dsmm'],
          ['SUP reaberto', 'score.pesoUso.sinais.reaberturas'],
          ['Demora na 1ª resposta do WhatsApp', 'score.pesoUso.sinais.primeira_resposta'],
          ['Demora na 1ª resposta dos SUP', 'score.pesoUso.sinais.primeira_resposta_jira'],
          ['Conversas acima do normal', 'score.pesoUso.sinais.volume'],
          ['Atritos', 'score.pesoUso.sinais.atritos'],
          ['Queda de uso', 'score.pesoUso.sinais.queda_uso'],
          ['Caso crítico na registradora', 'score.pesoUso.sinais.registradora'],
        ],
      },
    ],
  },
  {
    id: 'uso',
    nome: 'Uso e classes P1 a P5',
    grupo: 'Prioridade',
    sobre:
      'Quem atender primeiro. A prioridade é o que falta de saúde vezes o peso do nível de uso: com a mesma saúde, quem mais usa o sistema vem antes.',
    resumo: (d) => (d.uso.prioridade_por === 'uso' ? 'pelo uso do sistema' : 'pelo TPV'),
    g: [
      {
        t: 'Nível de uso',
        tabela: {
          colunas: ['A partir do índice', 'Peso na prioridade'],
          linhas: ['A', 'B', 'C', 'D', 'E'].map((l, i) => [
            l,
            `uso.niveis.${i}.minimo`,
            `uso.niveis.${i}.peso`,
          ]),
        },
        frases: ['No índice, as transações do mês valem {uso.peso_transacoes} % e as URs, o resto.'],
      },
      {
        t: 'Classes',
        frases: [
          'P1 a partir de {limites.p1} de prioridade.',
          'P2 a partir de {limites.p2} de prioridade.',
          'P3 a partir de {limites.p3} de prioridade.',
          'P4 a partir de {limites.p4} de prioridade. Abaixo disso é P5.',
        ],
      },
    ],
  },
  {
    id: 'registradora',
    nome: 'Nota da registradora',
    grupo: 'Registradora',
    sobre:
      'Nota separada, de 0 a 100, sobre as vendas que viram UR e chegam à registradora. Só mexe na saúde quando é caso crítico.',
    resumo: (d) => `caso crítico tira ${f(d.score.registradora.descontoSaude)} da saúde`,
    g: [
      {
        t: 'Vendas sem UR',
        frases: [
          'Espera {score.registradora.carenciaDiasUteis} dias úteis antes de cobrar a UR de uma venda.',
          'O esperado é {score.registradora.coberturaMinima} % das parcelas com UR.',
          'Cada 1% abaixo disso tira {score.registradora.pontosPorPctCobertura} pontos da nota, no máximo {score.registradora.maximoCobertura} pontos.',
        ],
      },
      {
        t: 'URs paradas',
        frases: [
          'Até {score.registradora.toleranciaParadasPct} % de URs paradas não desconta.',
          'Cada 1% acima tira {score.registradora.pontosPorPctParadas} pontos da nota, no máximo {score.registradora.maximoParadas} pontos.',
        ],
      },
      {
        t: 'Vende e não gera UR nova',
        frases: [
          'Até {score.registradora.toleranciaDiasSemUr} dias úteis é tolerado. Passou disso, é caso crítico.',
          'Cada dia a mais tira {score.registradora.pontosPorDiaSemUr} pontos da nota, no máximo {score.registradora.maximoDiasSemUr} pontos.',
        ],
      },
      {
        t: 'Caso crítico',
        frases: [
          'É crítico com {score.registradora.paradasCriticoPct} % ou mais das URs paradas, credencial recusada ou cliente sem token.',
          'A nota fica em no máximo {score.registradora.notaMaximaCritico} pontos.',
          'A saúde do cliente perde {score.registradora.descontoSaude} pontos (zero = não mexe na saúde).',
        ],
      },
    ],
  },
  {
    id: 'tpv',
    nome: 'Níveis e alerta de queda',
    grupo: 'TPV (consulta)',
    sobre:
      'Quanto o cliente movimenta em dinheiro. Serve para consulta, filtro e alerta de queda: não muda a saúde.',
    resumo: (d) => `avisa com ${d.tpv.config.alerta_queda_pct}% de queda`,
    g: [],
  },
  {
    id: 'excecoes',
    nome: 'Clientes com nível fixo',
    grupo: 'Exceções',
    sobre: 'Para quando o nível calculado não representa o cliente. Sempre com motivo.',
    resumo: (d) => {
      const n = [...d.excecoes_uso, ...d.tpv.excecoes].filter((x) => !x.vencida).length;
      return n ? `${n} valendo` : 'nenhum';
    },
    g: [],
  },
];

type Valores = Record<string, string>;
const CAMPO = /\{([^}]+)\}/g;
const chavesDaFrase = (t: string) => [...t.matchAll(CAMPO)].map((m) => m[1] as string);
const chaves = (g: Grupo) => [
  ...(g.frases ?? []).flatMap(chavesDaFrase),
  ...(g.tabela?.linhas ?? []).flatMap(([, ...ks]) => ks),
  ...(g.marcas ?? []).map(([, k]) => k),
];
const numero = (t: string) => (t.trim() === '' ? Number.NaN : Number(t.trim().replace(',', '.')));
const texto = (v: unknown) => String(v ?? '').replace('.', ',');

function achatar(d: {
  score: RegrasScore;
  uso: RegrasUso;
  limites: SimularUso['limites'];
}): Valores {
  const r: Valores = { 'uso.prioridade_por': d.uso.prioridade_por };
  const andar = (v: unknown, caminho: string) => {
    if (typeof v === 'number') r[caminho] = texto(v);
    else if (typeof v === 'boolean') r[caminho] = v ? '1' : '0';
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) andar(x, `${caminho}.${k}`);
  };
  andar(d.score, 'score');
  andar(d.uso, 'uso');
  andar(d.limites, 'limites');
  return r;
}
const doPainel = (d: PainelRegras) => achatar({ score: d.score, uso: d.uso, limites: d.tpv.config.limites });

/** Volta dos textos para os números, por cima do que veio do servidor. */
function montar<T>(base: T, v: Valores, caminho: string): T {
  if (typeof base === 'number') return (caminho in v ? numero(v[caminho] as string) : base) as T;
  if (typeof base === 'boolean') return (caminho in v ? v[caminho] === '1' : base) as T;
  if (Array.isArray(base)) return base.map((x, i) => montar(x, v, `${caminho}.${i}`)) as T;
  if (base && typeof base === 'object')
    return Object.fromEntries(
      Object.entries(base).map(([k, x]) => [k, montar(x, v, `${caminho}.${k}`)]),
    ) as T;
  return base;
}

/** O nome de um número para quem lê: a frase dele, com o campo marcado, ou "linha, coluna" da tabela. */
function nomeDoCampo(k: string): { topico: string; nome: string } | null {
  if (k === 'uso.prioridade_por') return { topico: 'uso', nome: 'Quem dá o peso da prioridade' };
  for (const t of TOPICOS)
    for (const g of t.g) {
      const frase = g.frases?.find((x) => chavesDaFrase(x).includes(k));
      // vários números na mesma frase: o que está em jogo vira "…", os outros somem
      if (frase)
        return {
          topico: t.id,
          nome: `${g.t}: ${frase.replace(CAMPO, (_, c) => (c === k ? '…' : '')).replace(/ +/g, ' ')}`,
        };
      const marca = g.marcas?.find(([, c]) => c === k);
      if (marca) return { topico: t.id, nome: `${t.nome}: ${marca[0]}` };
      const linha = g.tabela?.linhas.find(([, ...ks]) => ks.includes(k));
      if (linha)
        return {
          topico: t.id,
          nome: `${g.t}: ${linha[0]}, ${g.tabela?.colunas[linha.indexOf(k) - 1]?.toLowerCase()}`,
        };
    }
  return null;
}

const MARCAS = new Set(TOPICOS.flatMap((t) => t.g.flatMap((g) => (g.marcas ?? []).map(([, k]) => k))));
const mostrar = (k: string, x?: string) =>
  MARCAS.has(k) ? (x === '1' ? 'ligado' : 'desligado') : x || 'vazio';

export function RegrasSaude() {
  const { data, isLoading, error } = usePainelRegras();
  return (
    <>
      <header className="linha entre">
        <div>
          <h1>Regras da Saúde</h1>
          <p className="suave" style={{ margin: '4px 0 0', maxWidth: 720 }}>
            Os números que definem a saúde, a prioridade e a nota da registradora. Só administradores veem
            esta página.
          </p>
        </div>
        <Link className="botao" to="/sobre">
          Como o score funciona
        </Link>
      </header>
      {isLoading ? <Carregando /> : error || !data ? <Falha erro={error} /> : <Conteudo d={data} />}
    </>
  );
}

function Conteudo({ d }: { d: PainelRegras }) {
  const [busca, setBusca] = useSearchParams();
  const salvar = useSalvarRegrasSaude();
  const [base, setBase] = useState(() => doPainel(d));
  const [v, setV] = useState(base);
  const padrao = achatar({
    score: d.score_padrao,
    uso: REGRAS_USO_PADRAO,
    limites: PRIORIDADE_PADRAO.limites,
  });
  const topico = TOPICOS.find((t) => t.id === busca.get('topico'));
  const abrir = (id: string) => setBusca(id === 'inicio' ? {} : { topico: id }, { replace: true });
  const mudou = (k: string) => numeroOuTexto(v[k]) !== numeroOuTexto(base[k]);
  const mudar = (novos: Valores) => {
    salvar.reset();
    setV((a) => ({ ...a, ...novos }));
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
  const caminhoErro = problema ? (vScore.success ? '' : 'score.') + problema.path.join('.') : '';
  const topicoErro =
    problema &&
    TOPICOS.find((t) =>
      t.g.some((g) => chaves(g).some((k) => k === caminhoErro || k.startsWith(`${caminhoErro}.`))),
    );
  const mudancas = Object.keys(v).filter(mudou);
  const noTopico = (t: Topico) => mudancas.filter((k) => nomeDoCampo(k)?.topico === t.id).length;
  const foraDoPadrao = (t: Topico) =>
    t.g.flatMap(chaves).filter((k) => numeroOuTexto(base[k]) !== numeroOuTexto(padrao[k])).length;

  const enviar = () => {
    if (!vScore.success || !vUso.success) return;
    const em = (p: string) => mudancas.some((k) => k.startsWith(p));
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
          const n = doPainel(r);
          setBase(n);
          setV(n);
        },
      },
    );
  };

  const itens: ItemMenu[] = [
    { id: 'inicio', nome: 'Visão geral', resumo: 'como está tudo hoje' },
    ...TOPICOS.map((t) => ({
      id: t.id,
      nome: t.nome,
      grupo: t.grupo,
      resumo: t.resumo(d),
      marca: noTopico(t) ? `${noTopico(t)} não salva${noTopico(t) > 1 ? 's' : ''}` : undefined,
    })),
  ];

  return (
    <div className="regras-pagina">
      <MenuRegras itens={itens} atual={topico?.id ?? 'inicio'} aoEscolher={abrir} />
      <div className="regras-conteudo">
        {!topico ? (
          <VisaoDasRegras d={d} abrir={abrir} foraDoPadrao={foraDoPadrao} />
        ) : (
          <>
            <CabecalhoTopico titulo={topico.nome}>{topico.sobre}</CabecalhoTopico>
            {topico.id === 'uso' && uso.prioridade_por === 'tpv' && (
              <p className="aviso-leitura" role="note">
                A prioridade está pelo TPV. Os níveis de uso abaixo só valem depois de voltar para o uso, no
                fim da página.
              </p>
            )}
            {topico.g.length > 0 && (
              <div className="regras-grade">
                {topico.g.map((g) => (
                  <CartaoGrupo
                    key={g.t}
                    g={g}
                    v={v}
                    padrao={padrao}
                    mudou={mudou}
                    mudar={mudar}
                    score={vScore.success ? vScore.data : null}
                  />
                ))}
                {topico.id === 'uso' && vUso.success && (
                  <div className="cartao">
                    <SimuladorPrioridade uso={vUso.data.uso} limites={vUso.data.limites} />
                  </div>
                )}
                {topico.id === 'registradora' && vScore.success && (
                  <div className="cartao">
                    <SimuladorRegistradora config={{ versao: '', ...vScore.data } as ConfigScore} />
                  </div>
                )}
              </div>
            )}
            {topico.id === 'uso' && (
              <>
                <Simulacao
                  uso={uso}
                  limites={limites}
                  valido={vUso.success}
                  temMudanca={mudancas.length > 0}
                />
                <QuemDaOPeso valor={uso.prioridade_por} aoMudar={(x) => mudar({ 'uso.prioridade_por': x })} />
              </>
            )}
            {topico.id === 'tpv' && (
              <>
                <NiveisTpv d={d.tpv} comPeso={d.uso.prioridade_por === 'tpv'} />
                <RegrasTpv d={d.tpv} />
              </>
            )}
            {topico.id === 'excecoes' && (
              <>
                <ExcecoesUso d={d} />
                <ExcecoesTpv d={d.tpv} />
              </>
            )}
          </>
        )}

        {(mudancas.length > 0 || salvar.isSuccess || salvar.error) && (
          <div className={`regras-salvar ${mudancas.length ? 'mudou' : ''}`}>
            {mudancas.length > 0 && (
              <details className="lista-mudancas">
                <summary>
                  {mudancas.length === 1 ? '1 mudança não salva' : `${mudancas.length} mudanças não salvas`}
                </summary>
                <ul>
                  {mudancas.map((k) => (
                    <li key={k}>
                      {nomeDoCampo(k)?.nome ?? k}{' '}
                      <strong>
                        {mostrar(k, base[k])} → {mostrar(k, v[k])}
                      </strong>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <span role="status" className={problema || salvar.error ? 'erro' : ''}>
              {problema
                ? `${topicoErro ? `Em ${topicoErro.nome}: ` : ''}${problema.code === 'custom' ? problema.message : 'confira os números; há campo vazio ou fora do limite'}.`
                : salvar.error
                  ? mensagemErro(salvar.error)
                  : salvar.isSuccess
                    ? 'Salvo. A saúde de todos é recalculada em alguns minutos.'
                    : ''}
            </span>
            {mudancas.length > 0 && (
              <>
                <button
                  type="button"
                  className="botao"
                  disabled={salvar.isPending}
                  onClick={() => setV(base)}
                >
                  Descartar
                </button>
                <button
                  type="button"
                  className="botao primario"
                  disabled={!!problema || salvar.isPending}
                  onClick={enviar}
                >
                  {salvar.isPending ? 'Salvando…' : 'Salvar regras'}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** "7,50" e "7,5" são o mesmo número: não conta como mudança. */
const numeroOuTexto = (t: string | undefined) => {
  const n = numero(t ?? '');
  return Number.isNaN(n) ? (t ?? '') : n;
};

function CartaoGrupo({
  g,
  v,
  padrao,
  mudou,
  mudar,
  score,
}: {
  g: Grupo;
  v: Valores;
  padrao: Valores;
  mudou: (k: string) => boolean;
  mudar: (novos: Valores) => void;
  score: RegrasScore | null;
}) {
  const diferentes = chaves(g).filter((k) => numeroOuTexto(v[k]) !== numeroOuTexto(padrao[k]));
  const campo = (k: string) => (
    <Numero k={k} v={v} padrao={padrao[k]} mudou={mudou(k)} mudar={(x) => mudar({ [k]: x })} />
  );
  return (
    <section className="cartao grupo-regra">
      <h2>{g.t}</h2>
      {g.tabela && (
        <table className="tabela">
          <thead>
            <tr>
              <th aria-label={g.t} />
              {g.tabela.colunas.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {g.tabela.linhas.map(([nome, ...ks]) => (
              <tr key={nome}>
                <td style={{ fontWeight: 600 }}>{nome}</td>
                {ks.map((k) => (
                  <td key={k}>{campo(k)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {g.marcas && (
        <div className="marcas-regra">
          {g.marcas.map(([nome, k]) => (
            <label key={k} className={`regras-marcar${mudou(k) ? ' mudou' : ''}`}>
              <input
                type="checkbox"
                checked={v[k] === '1'}
                onChange={(e) => mudar({ [k]: e.target.checked ? '1' : '0' })}
              />
              <span>{nome}</span>
            </label>
          ))}
        </div>
      )}
      {!!g.frases?.length && (
        <ul className="frases-regra">
          {g.frases.map((frase) => (
            <li key={frase}>
              {/* pedaços ímpares são os campos */}
              {frase.split(/\{([^}]+)\}/).map((p, i) => (
                <span key={`${frase}-${p}`}>{i % 2 ? campo(p) : p}</span>
              ))}
            </li>
          ))}
        </ul>
      )}
      {g.exemplo && score && (
        <p className="exemplo-regra">
          <strong>Exemplo:</strong> {g.exemplo(score)}
        </p>
      )}
      {diferentes.length > 0 && (
        <button
          type="button"
          className="botao-link"
          style={{ justifySelf: 'start' }}
          onClick={() => mudar(Object.fromEntries(diferentes.map((k) => [k, padrao[k] as string])))}
        >
          Voltar ao padrão ({diferentes.length === 1 ? '1 item' : `${diferentes.length} itens`})
        </button>
      )}
    </section>
  );
}

function Numero({
  k,
  v,
  padrao,
  mudou,
  mudar,
}: { k: string; v: Valores; padrao?: string; mudou: boolean; mudar: (x: string) => void }) {
  return (
    <input
      aria-label={nomeDoCampo(k)?.nome ?? k}
      title={padrao ? `Padrão: ${padrao}` : undefined}
      className={`campo curto${mudou ? ' mudou' : ''}`}
      inputMode="decimal"
      value={v[k] ?? ''}
      aria-invalid={Number.isNaN(numero(v[k] ?? ''))}
      onChange={(e) => mudar(e.target.value)}
    />
  );
}

/** Primeira tela: cada conta com os números de hoje, e o que já foi mudado. */
function VisaoDasRegras({
  d,
  abrir,
  foraDoPadrao,
}: { d: PainelRegras; abrir: (id: string) => void; foraDoPadrao: (t: Topico) => number }) {
  const { score: s, uso: u } = d;
  const l = d.tpv.config.limites;
  const pelo = u.prioridade_por;
  const mexidos = TOPICOS.map((t) => [t, foraDoPadrao(t)] as const).filter(([, n]) => n > 0);
  const excecoes = [...d.excecoes_uso, ...d.tpv.excecoes].filter((x) => !x.vencida).length;
  return (
    <>
      <CabecalhoTopico titulo="Visão geral">
        O uso do cliente pesa na saúde e na prioridade. A saúde entra na conta da prioridade, então mexer nela
        pode mudar a fila. A registradora tem nota própria e só tira pontos da saúde em caso crítico.
      </CabecalhoTopico>
      <div className="regras-grade">
        <CartaoResumo
          titulo="Saúde"
          sobre="O cliente está bem? De 0 a 100."
          linhas={[
            ['Saudável', `${f(s.faixas.saudavel)} ou mais`],
            ['Atenção', `${f(s.faixas.atencao)} a ${f(s.faixas.saudavel - 1)}`],
            ['O que mais pode tirar', `atritos, até ${pts(s.atritos.maximo)}`],
            [
              'Peso pelo uso',
              Object.values(s.pesoUso.sinais).some(Boolean)
                ? `A × ${f(s.pesoUso.niveis.A)}, E × ${f(s.pesoUso.niveis.E)}`
                : 'desligado',
            ],
          ]}
          aoAbrir={() => abrir('saude')}
        />
        <CartaoResumo
          titulo="Prioridade"
          sobre="Quem atender primeiro? De P1 a P5."
          linhas={[
            ['Peso vem do', pelo === 'uso' ? 'uso do sistema' : 'TPV'],
            ['P1', `${f(l.p1)} ou mais de prioridade`],
            ['Uso', `${f(u.peso_transacoes)}% transações, ${f(100 - u.peso_transacoes)}% URs`],
          ]}
          aoAbrir={() => abrir('uso')}
        />
        <CartaoResumo
          titulo="Registradora"
          sobre="As vendas estão virando UR? De 0 a 100."
          linhas={[
            ['Esperado', `${f(s.registradora.coberturaMinima)}% das parcelas com UR`],
            ['Crítico', `${f(s.registradora.paradasCriticoPct)}% das URs paradas ou credencial recusada`],
            ['Tira da saúde', s.registradora.descontoSaude ? pts(s.registradora.descontoSaude) : 'nada'],
          ]}
          aoAbrir={() => abrir('registradora')}
        />
        <CartaoResumo
          titulo="TPV"
          sobre={pelo === 'uso' ? 'Quanto o cliente movimenta. Só consulta.' : 'Quanto o cliente movimenta.'}
          linhas={[
            [
              'Nível mais alto',
              `${d.tpv.niveis[0]?.nome}, de ${reais(d.tpv.niveis[0]?.minimo_centavos)} por mês`,
            ],
            ['Alerta', `queda de ${d.tpv.config.alerta_queda_pct}% ou mais`],
            ['Níveis fixos', excecoes ? `${excecoes} valendo` : 'nenhum'],
          ]}
          aoAbrir={() => abrir('tpv')}
        />
      </div>
      <section className="cartao" style={{ display: 'grid', gap: 12 }}>
        <h2>O que já foi mudado</h2>
        {mexidos.length ? (
          <p style={{ margin: 0 }}>
            Diferente do padrão:{' '}
            {mexidos.map(([t, n], i) => (
              <span key={t.id}>
                {i > 0 && ', '}
                <button type="button" className="botao-link" onClick={() => abrir(t.id)}>
                  {t.nome} ({n})
                </button>
              </span>
            ))}
            .
          </p>
        ) : (
          <p className="suave" style={{ margin: 0 }}>
            Todos os números estão no padrão.
          </p>
        )}
        {(d.historico.some((h) => h.criada_por) || d.uso_por) && (
          <ul className="historico-regras">
            {d.uso_por && d.uso_em && (
              <li>
                Uso e prioridade: {d.uso_por}, {new Date(d.uso_em).toLocaleString('pt-BR', CURTO)}
              </li>
            )}
            {d.historico
              .filter((h) => h.criada_por)
              .map((h) => (
                <li key={h.versao}>
                  Saúde e registradora: {h.criada_por}, {new Date(h.criada_em).toLocaleString('pt-BR', CURTO)}
                  {h.ativa && <span className="etiqueta tom-g">em vigor</span>}
                </li>
              ))}
          </ul>
        )}
      </section>
    </>
  );
}
const CURTO = { dateStyle: 'short', timeStyle: 'short' } as const;

function QuemDaOPeso({
  valor,
  aoMudar,
}: { valor: RegrasUso['prioridade_por']; aoMudar: (v: RegrasUso['prioridade_por']) => void }) {
  return (
    <details className="cartao" open={valor === 'tpv'}>
      <summary className="resumo-link">Trocar quem dá o peso da prioridade</summary>
      <div role="radiogroup" aria-label="Quem dá o peso da prioridade" style={{ display: 'grid', gap: 12 }}>
        {(
          [
            ['uso', 'Uso do sistema', 'Transações e URs do mês. É a regra atual.'],
            ['tpv', 'TPV', 'A regra antiga: quem movimenta mais dinheiro sobe na fila.'],
          ] as const
        ).map(([id, nome, nota]) => (
          <label key={id} className="regras-marcar">
            <input type="radio" name="prioridade_por" checked={valor === id} onChange={() => aoMudar(id)} />
            <span>
              <strong>{nome}</strong>
              <span className="suave">{nota}</span>
            </span>
          </label>
        ))}
      </div>
    </details>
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

const CLASSES: ClassePrioridade[] = ['P1', 'P2', 'P3', 'P4', 'P5'];

/** A carteira com o que está na tela, contra como está hoje. */
function Simulacao({
  uso,
  limites,
  valido,
  temMudanca,
}: { uso: RegrasUso; limites: SimularUso['limites']; valido: boolean; temMudanca: boolean }) {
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
  const muda = data.linhas.filter((l) => l.antes.classe !== l.depois.classe);
  const sobem = muda.filter((l) => l.depois.classe < l.antes.classe).length;
  const linhas = (temMudanca && soMuda ? muda : data.linhas).slice(0, 100);
  const conta = (c: ClassePrioridade, q: 'antes' | 'depois') =>
    data.linhas.filter((l) => l[q].classe === c).length;
  const semUso = data.com_transacoes === 0 && data.com_urs === 0;
  return (
    <section className="cartao" style={{ padding: 0 }}>
      <div className="filtros-linha">
        <div>
          <h2>{temMudanca ? 'Como a carteira ficaria' : 'Como a carteira está'}</h2>
          <span className="suave" style={{ fontSize: 13 }}>
            {semUso
              ? 'Ainda não chegaram transações nem URs: todos com peso neutro.'
              : `Uso de ${nomeMesLongo(data.mes)}: ${data.com_transacoes} clientes com transações e ${data.com_urs} com URs.`}{' '}
            {temMudanca &&
              (muda.length
                ? `${muda.length} mudam de classe: ${sobem} sobem e ${muda.length - sobem} descem.`
                : 'Ninguém muda de classe com o que está na tela.')}
          </span>
        </div>
        {temMudanca && (
          <label className="linha" style={{ gap: 8, fontSize: 14, minHeight: 40 }}>
            <input type="checkbox" checked={soMuda} onChange={(e) => setSoMuda(e.target.checked)} />
            Só quem muda
          </label>
        )}
      </div>
      <dl className="contagem-classes">
        {CLASSES.map((c) => (
          <div key={c} style={{ background: CORES_PRIORIDADE[c][0], color: CORES_PRIORIDADE[c][1] }}>
            <dt>{c}</dt>
            <dd>
              {temMudanca && conta(c, 'antes') !== conta(c, 'depois')
                ? `${conta(c, 'antes')} → ${conta(c, 'depois')}`
                : conta(c, 'depois')}
            </dd>
          </div>
        ))}
      </dl>
      {linhas.length > 0 && (
        <div className="rolagem" style={{ maxHeight: 460 }}>
          <table className="tabela" style={{ minWidth: 700 }}>
            <thead>
              <tr>
                <th>Cliente</th>
                <th className="dir">Saúde</th>
                <th className="dir">Transações</th>
                <th className="dir">URs</th>
                <th className="dir">Índice de uso</th>
                <th>Nível</th>
                <th>Prioridade</th>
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
                    {l.nivel_antes !== l.nivel_depois && `${l.nivel_antes ?? '—'} → `}
                    <strong>{l.nivel_depois ?? '—'}</strong>
                    {l.fixo ? ' (fixo)' : ''}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {(l.antes.valor !== l.depois.valor || l.antes.classe !== l.depois.classe) && (
                      <>
                        <Selo p={l.antes} /> →{' '}
                      </>
                    )}
                    <Selo p={l.depois} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
          Para quem é estratégico, mas usa pouco o sistema. Muda o peso dele na prioridade.
        </span>
      </div>
      {d.excecoes_uso.map((x) => (
        <div key={x.empresa_id} className="lancamento-item" style={{ opacity: x.vencida ? 0.55 : 1 }}>
          <span className="selo-nivel" style={{ background: 'var(--azul-suave)', color: 'var(--primaria)' }}>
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
