import { type ConfigScore, PRIORIDADE_PADRAO, type SinaisSaude, calcularSaude } from '@saude/score-engine';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { usePainelTpv, useRegrasEmVigor } from '../api/consultas';
import { useAdmin } from '../api/conta';
import type { PainelTpv } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { Icone, type NomeIcone } from '../componentes/Icone';
import { SimuladorPrioridade, SimuladorRegistradora } from '../componentes/regras/simuladores';
import { CORES_PRIORIDADE, TEXTO_PRIORIDADE, corNivel, nomeMesLongo, reais } from '../componentes/tpv';

/**
 * Explica as contas com os números em vigor (os salvos em Regras), nunca com os do código: mudou lá, muda aqui.
 * O exemplo e os simuladores usam o próprio motor.
 */
const f = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

interface Regra {
  icone: NomeIcone;
  sinal: string;
  fonte: string;
  regra: string;
  maximo: number;
  bonus?: boolean;
}

const regrasDaSaude = (c: ConfigScore): Regra[] => [
  {
    icone: 'alerta',
    sinal: 'Atritos em aberto',
    fonte: 'Lançado pelo time',
    regra: `Tira ${f(c.atritos.pesos.altissima)}, ${f(c.atritos.pesos.alta)}, ${f(c.atritos.pesos.media)} ou ${f(c.atritos.pesos.baixa)} no dia, da gravidade altíssima à baixa, e perde peso até sumir em ${f(c.atritos.diasAteZerar.altissima)}, ${f(c.atritos.diasAteZerar.alta)}, ${f(c.atritos.diasAteZerar.media)} e ${f(c.atritos.diasAteZerar.baixa)} dias. Resolvido, sai na hora.`,
    maximo: c.atritos.maximo,
  },
  {
    icone: 'ticket',
    sinal: 'SUP aberto com prioridade alta',
    fonte: 'Jira',
    regra: `−${f(c.ticketsAbertos.porCritico)} por Altíssima e −${f(c.ticketsAbertos.porAlto)} por Alta. Não conta o que espera o cliente nem o que virou DSMM.`,
    maximo: c.ticketsAbertos.maximo,
  },
  {
    icone: 'alerta',
    sinal: 'Bug em DSMM',
    fonte: 'Jira',
    regra: `Pesa depois de um prazo: Altíssima −${f(c.dsmm.pesos.critica)} (${prazo(c.dsmm.carenciaDias.critica)}), Alta −${f(c.dsmm.pesos.alta)} (${prazo(c.dsmm.carenciaDias.alta)}), Média −${f(c.dsmm.pesos.media)} (${prazo(c.dsmm.carenciaDias.media)}), Baixa −${f(c.dsmm.pesos.baixa)} (${prazo(c.dsmm.carenciaDias.baixa)}). DSMMs ligados entre si contam uma vez.`,
    maximo: c.dsmm.maximo,
  },
  {
    icone: 'mensagem',
    sinal: 'Conversas acima do normal',
    fonte: 'WhatsApp e Jira',
    regra: `Contra a média do próprio cliente. A partir de ${f(c.volume.inicio)} vezes, −${f(c.volume.pontosPorPasso)} a cada ${f(c.volume.passo)} vezes a mais.`,
    maximo: c.volume.maximo,
  },
  {
    icone: 'desce',
    sinal: 'Queda de uso',
    fonte: 'Console',
    regra: `Transações do mês ${f(c.quedaUso.inicioPct)}% ou mais abaixo da média dos 3 meses anteriores do próprio cliente, descontado o que a carteira variou: −${f(c.quedaUso.pontos)}, e mais 1 a cada ${f(c.quedaUso.pctPorPonto)}%.`,
    maximo: c.quedaUso.maximo,
  },
  {
    icone: 'registradora',
    sinal: 'Caso crítico na registradora',
    fonte: 'Registradora',
    regra: 'O cliente vende, mas as URs não chegam à registradora. Veja a parte da registradora abaixo.',
    maximo: c.registradora.descontoSaude,
  },
  {
    icone: 'relogio',
    sinal: '1ª resposta no WhatsApp',
    fonte: 'WhatsApp',
    regra: `−1 a cada ${f(c.primeiraResposta.minutosPorPonto)} minutos acima da média da carteira.`,
    maximo: c.primeiraResposta.maximo,
  },
  {
    icone: 'ticket',
    sinal: 'SUP reaberto',
    fonte: 'Jira',
    regra: `−${f(c.reaberturas.porReabertura)} por SUP reaberto nos últimos 30 dias.`,
    maximo: c.reaberturas.maximo,
  },
  {
    icone: 'relogio',
    sinal: 'SUP parado',
    fonte: 'Jira',
    regra: `−${f(c.supParado.porTicket)} por SUP em andamento há mais de ${f(c.supParado.diasLimite)} dias.`,
    maximo: c.supParado.maximo,
  },
  {
    icone: 'relogio',
    sinal: '1ª resposta nos SUP',
    fonte: 'Jira',
    regra: `−1 a cada ${f(c.primeiraRespostaJira.horasPorPonto)} horas acima da média da carteira, com pelo menos ${f(c.primeiraRespostaJira.minimoTickets)} SUPs em 30 dias.`,
    maximo: c.primeiraRespostaJira.maximo,
  },
  {
    icone: 'usuarios',
    sinal: 'Ajuste de quem cuida da conta',
    fonte: 'Lançado pelo time',
    regra: 'Para mais ou para menos, sempre com uma nota.',
    maximo: c.ajusteManual.maximo,
  },
  {
    icone: 'estrela',
    sinal: 'Pedido entregue',
    fonte: 'Jira',
    regra: `Melhoria ou função que o cliente pediu e recebeu: +${f(c.entregas.porEntrega)} por ${f(c.entregas.dias)} dias. Pedido aberto não tira ponto.`,
    maximo: c.entregas.maximo,
    bonus: true,
  },
  {
    icone: 'estrela',
    sinal: 'Elogio do cliente',
    fonte: 'Lançado pelo time',
    regra: `+${f(c.elogios.porElogio)} por ${f(c.elogios.dias)} dias.`,
    maximo: c.elogios.maximo,
    bonus: true,
  },
];
const prazo = (d: number) => (d ? `após ${f(d)} dias` : 'desde o 1º dia');

const EXEMPLO: SinaisSaude = {
  referencia: new Date('2026-12-01T11:00:00-03:00'),
  ticketsAbertos: [{ chave: 'SUP-8806', prioridade: 'critica' }],
  supParados: [{ chave: 'SUP-8806', dias: 6 }],
  reaberturas30d: 0,
  volume: { atual: 200, mediaBase: 100 },
  primeiraResposta: { mediaSeg: 60 * 60, mediaGeralSeg: 38 * 60 },
  primeiraRespostaJira: { mediaSeg: null, n: 0, mediaGeralSeg: null },
  atritos: [
    {
      id: 'a',
      titulo: 'Repasse atrasado',
      gravidade: 'alta',
      ocorridoEm: new Date('2026-11-19T11:00:00-03:00'),
      resolvido: false,
    },
  ],
  dsmmBugs: [],
  entregas: [{ chave: 'DSMM-1398', resolvidoEm: new Date('2026-11-20T11:00:00-03:00') }],
  elogios: [],
  ajusteManual: null,
  variacaoUso: { pct: -31, medianaCarteira: -1 },
  nivelUso: 'A',
};

const PARTES = [
  ['contas', 'As contas'],
  ['saude', 'Saúde'],
  ['prioridade', 'Prioridade'],
  ['registradora', 'Registradora'],
  ['tpv', 'TPV'],
  ['duvidas', 'Dúvidas'],
] as const;

export function Sobre() {
  const admin = useAdmin();
  const regras = useRegrasEmVigor();
  const tpv = usePainelTpv();
  const erro = regras.error ?? tpv.error;
  return (
    <>
      <header className="linha entre">
        <div>
          <h1>Como o score funciona</h1>
          <p className="suave" style={{ margin: '4px 0 0', maxWidth: 720, fontSize: 15 }}>
            De onde vem cada número do painel, com as regras que estão valendo hoje.
          </p>
        </div>
        {admin && (
          <Link className="botao" to="/regras">
            Mudar as regras
          </Link>
        )}
      </header>
      <nav className="indice-sobre" aria-label="Nesta página">
        {PARTES.map(([id, nome]) => (
          <a key={id} href={`#${id}`}>
            {nome}
          </a>
        ))}
      </nav>
      {erro ? (
        <Falha erro={erro} />
      ) : !regras.data || !tpv.data ? (
        <Carregando />
      ) : (
        <Conteudo c={regras.data.score} uso={regras.data.uso} tpv={tpv.data} />
      )}
    </>
  );
}

type Regras = NonNullable<ReturnType<typeof useRegrasEmVigor>['data']>;

function Conteudo({ c, uso, tpv }: { c: ConfigScore; uso: Regras['uso']; tpv: PainelTpv }) {
  const peloUso = uso.prioridade_por === 'uso';
  return (
    <>
      <section id="contas" className="parte-sobre">
        <div className="contas-sobre">
          <Conta icone="pulso" nome="Saúde" pergunta="O cliente está bem?" escala="0 a 100" alvo="saude">
            Começa em 100. Problemas tiram pontos; entregas e elogios devolvem.
          </Conta>
          <Conta
            icone="alerta"
            nome="Prioridade"
            pergunta="Quem atender primeiro?"
            escala="P1 a P5"
            alvo="prioridade"
          >
            {peloUso
              ? 'Junta a saúde com o quanto o cliente usa o sistema.'
              : 'Junta a saúde com o TPV do cliente.'}
          </Conta>
          <Conta
            icone="registradora"
            nome="Registradora"
            pergunta="As vendas estão virando UR?"
            escala="0 a 100"
            alvo="registradora"
          >
            {c.registradora.descontoSaude
              ? `Nota à parte. Em caso crítico, tira ${f(c.registradora.descontoSaude)} pontos da saúde.`
              : 'Nota à parte, que não mexe na saúde.'}
          </Conta>
          <Conta icone="tpv" nome="TPV" pergunta="Quanto ele movimenta?" escala="R$ por mês" alvo="tpv">
            {peloUso
              ? 'Só consulta e alerta de queda. Não muda a saúde nem a prioridade.'
              : 'Dá o peso da prioridade. Não muda a saúde.'}
          </Conta>
        </div>
      </section>

      <Saude c={c} />
      <Prioridade uso={uso} tpv={tpv} />
      <Registradora c={c} />
      <Tpv tpv={tpv} c={c} peloUso={peloUso} />
      <Duvidas c={c} />
    </>
  );
}

function Conta({
  icone,
  nome,
  pergunta,
  escala,
  alvo,
  children,
}: { icone: NomeIcone; nome: string; pergunta: string; escala: string; alvo: string; children: ReactNode }) {
  return (
    <a className="cartao" href={`#${alvo}`}>
      <span className="linha entre">
        <span className="linha" style={{ gap: 8 }}>
          <Icone nome={icone} tamanho={18} />
          <strong>{nome}</strong>
        </span>
        <span className="etiqueta tom-cinza">{escala}</span>
      </span>
      <strong className="pergunta">{pergunta}</strong>
      <span className="suave">{children}</span>
    </a>
  );
}

function Parte({
  id,
  titulo,
  children,
  intro,
}: { id: string; titulo: string; intro: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="cartao parte-sobre">
      <div>
        <h2>{titulo}</h2>
        <p>{intro}</p>
      </div>
      {children}
    </section>
  );
}

function Saude({ c }: { c: ConfigScore }) {
  const regras = regrasDaSaude(c);
  const maior = Math.max(...regras.map((r) => r.maximo), 1);
  const r = calcularSaude(EXEMPLO, c);
  const { atencao, saudavel } = c.faixas;
  return (
    <Parte
      id="saude"
      titulo="Saúde"
      intro="Todo cliente e todo usuário começa com 100 pontos. Cada sinal de problema tira pontos, até um limite por tipo: nenhum sozinho derruba a nota inteira."
    >
      <div className="faixas-sobre">
        <div aria-hidden="true">
          <span style={{ flex: atencao, background: 'var(--risco-solido)' }} />
          <span style={{ flex: saudavel - atencao, background: '#f79009' }} />
          <span style={{ flex: 100 - saudavel, background: '#32d583' }} />
        </div>
        <ul>
          <li>
            <strong style={{ color: 'var(--vermelho-texto)' }}>Risco</strong> 0 a {f(atencao - 1)}
          </li>
          <li>
            <strong style={{ color: 'var(--amarelo-texto)' }}>Atenção</strong> {f(atencao)} a{' '}
            {f(saudavel - 1)}
          </li>
          <li>
            <strong style={{ color: 'var(--verde-texto)' }}>Saudável</strong> {f(saudavel)} a 100
          </li>
          <li>
            <strong>Sem dados</strong> nada para medir em 4 meses
          </li>
        </ul>
      </div>

      <div className="exemplo-sobre">
        <h3>Exemplo: por que um cliente está em {r.score}</h3>
        <ol>
          <li>
            <span>Ponto de partida</span>
            <strong>100</strong>
          </li>
          {r.componentes.map((x) => (
            <li key={x.regra}>
              <span>{x.texto}</span>
              <strong style={{ color: x.pontos > 0 ? 'var(--risco)' : 'var(--verde-texto)' }}>
                {x.pontos > 0 ? `−${x.pontos}` : `+${-x.pontos}`}
              </strong>
            </li>
          ))}
          <li className="total">
            <span>Saúde</span>
            <strong>{r.score}</strong>
          </li>
        </ol>
        <p className="suave">
          A mesma lista, com os números reais, aparece em cada empresa e em cada usuário.
        </p>
      </div>

      <PesoPeloUso c={c} />

      <div>
        <h3>Tudo o que mexe na saúde</h3>
        <div className="rolagem">
          <table className="tabela" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th>Sinal</th>
                <th>Como conta</th>
                <th>Vem de</th>
                <th style={{ minWidth: 150 }}>Limite</th>
              </tr>
            </thead>
            <tbody>
              {regras.map((x) => (
                <tr key={x.sinal}>
                  <td style={{ minWidth: 200 }}>
                    <span className="linha" style={{ gap: 10, flexWrap: 'nowrap' }}>
                      <Icone nome={x.icone} tamanho={16} />
                      <strong>{x.sinal}</strong>
                    </span>
                  </td>
                  <td style={{ color: 'var(--texto-2)', lineHeight: 1.55, minWidth: 300 }}>{x.regra}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.fonte}</td>
                  <td>
                    <span className="limite-sobre">
                      <span aria-hidden="true">
                        <span
                          style={{
                            width: `${(x.maximo / maior) * 100}%`,
                            background: x.bonus ? '#32d583' : '#f97066',
                          }}
                        />
                      </span>
                      <strong>
                        {x.bonus ? '+' : x.sinal.startsWith('Ajuste') ? '±' : '−'}
                        {f(x.maximo)}
                      </strong>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Parte>
  );
}

const NOME_SINAL: Record<keyof ConfigScore['pesoUso']['sinais'], string> = {
  tickets_abertos: 'SUP aberto',
  sup_parado: 'SUP parado',
  dsmm: 'bug em DSMM',
  reaberturas: 'SUP reaberto',
  primeira_resposta: '1ª resposta no WhatsApp',
  primeira_resposta_jira: '1ª resposta nos SUP',
  volume: 'conversas acima do normal',
  atritos: 'atritos',
  queda_uso: 'queda de uso',
  registradora: 'caso crítico na registradora',
};

function PesoPeloUso({ c }: { c: ConfigScore }) {
  const { niveis, sinais } = c.pesoUso;
  const valem = (Object.keys(NOME_SINAL) as (keyof typeof NOME_SINAL)[]).filter((k) => sinais[k]);
  if (!valem.length) return null;
  return (
    <div>
      <h3>O mesmo problema pesa mais em quem usa mais</h3>
      <p>
        Antes de entrar na conta, os pontos são multiplicados pelo nível de uso do cliente. O limite de cada
        sinal não muda, e quem não tem dado de uso fica com peso 1. O usuário segue o nível da empresa dele.
      </p>
      <dl className="pesos-uso">
        {(['A', 'B', 'C', 'D', 'E'] as const).map((l) => (
          <div key={l}>
            <dt>Nível {l}</dt>
            <dd>× {f(niveis[l])}</dd>
          </div>
        ))}
      </dl>
      <p>Vale para: {valem.map((k) => NOME_SINAL[k]).join(', ')}.</p>
    </div>
  );
}

function Prioridade({ uso, tpv }: { uso: Regras['uso']; tpv: PainelTpv }) {
  const peloUso = uso.prioridade_por === 'uso';
  const l = tpv.config.limites;
  const niveis = peloUso ? uso.niveis : tpv.niveis;
  const pesos = niveis.map((n) => n.peso);
  const faixa = {
    P1: `${f(l.p1)} ou mais`,
    P2: `${f(l.p2)} a ${f(l.p1 - 1)}`,
    P3: `${f(l.p3)} a ${f(l.p2 - 1)}`,
    P4: `${f(l.p4)} a ${f(l.p3 - 1)}`,
    P5: `abaixo de ${f(l.p4)}`,
  };
  return (
    <Parte
      id="prioridade"
      titulo="Prioridade"
      intro={
        peloUso
          ? 'Diz quem atender primeiro. Com a mesma saúde ruim, quem mais usa o sistema vem antes, porque o problema dele atinge mais vendas. Antes esse peso vinha do TPV; agora vem do uso: transações e URs.'
          : 'Diz quem atender primeiro. Com a mesma saúde ruim, quem movimenta mais dinheiro vem antes.'
      }
    >
      <div className="conta-prioridade">
        <span style={{ background: 'var(--vermelho-fundo)', color: 'var(--vermelho-texto)' }}>
          <small>O que falta de saúde</small>
          <strong>100 − saúde</strong>
        </span>
        <span aria-hidden="true">×</span>
        <span style={{ background: 'var(--azul-fundo)', color: 'var(--azul-texto)' }}>
          <small>Peso do nível de {peloUso ? 'uso' : 'TPV'}</small>
          <strong>
            {f(Math.min(...pesos))} a {f(Math.max(...pesos))}
          </strong>
        </span>
        <span aria-hidden="true">=</span>
        <span style={{ background: 'var(--critico-solido)', color: '#fff' }}>
          <small>Prioridade, até 100</small>
          <strong>P1 a P5</strong>
        </span>
      </div>

      <div className="grade" style={{ ['--min' as string]: '300px' }}>
        {peloUso && (
          <div>
            <h3>De onde sai o nível de uso</h3>
            <ol className="passos-sobre">
              <li>O painel soma as transações e as URs de cada cliente no último mês fechado.</li>
              <li>
                Coloca todos em fila. O índice é a porcentagem da carteira que fica abaixo do cliente: 90 quer
                dizer que ele usa mais que 90% dos outros.
              </li>
              <li>
                Transações valem {f(uso.peso_transacoes)}% e URs {f(100 - uso.peso_transacoes)}%. A UR só pode
                ajudar: quem não usa registradora não perde posição.
              </li>
              <li>O índice dá o nível, e o nível dá o peso.</li>
            </ol>
          </div>
        )}
        <div>
          <h3>Níveis de {peloUso ? 'uso' : 'TPV'}</h3>
          <table className="tabela">
            <thead>
              <tr>
                <th>Nível</th>
                <th>{peloUso ? 'Índice' : 'TPV no mês'}</th>
                <th className="dir">Peso</th>
              </tr>
            </thead>
            <tbody>
              {peloUso
                ? uso.niveis.map((n, i) => (
                    <tr key={n.letra}>
                      <td>
                        <strong>{n.letra}</strong>
                      </td>
                      <td>
                        {i === 0
                          ? `${f(n.minimo)} ou mais`
                          : `${f(n.minimo)} a ${f((uso.niveis[i - 1]?.minimo ?? 0) - 1)}`}
                      </td>
                      <td className="dir">{f(n.peso)}</td>
                    </tr>
                  ))
                : tpv.niveis.map((n) => (
                    <tr key={n.letra}>
                      <td>
                        <strong>{n.letra}</strong> {n.nome}
                      </td>
                      <td>a partir de {reais(n.minimo_centavos)}</td>
                      <td className="dir">{f(n.peso)}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
        <div>
          <h3>Classes</h3>
          <div className="escala-prioridade">
            {(['P1', 'P2', 'P3', 'P4', 'P5'] as const).map((p) => (
              <div key={p}>
                <span
                  className="selo-prioridade"
                  style={{ background: CORES_PRIORIDADE[p][0], color: CORES_PRIORIDADE[p][1] }}
                >
                  {p}
                </span>
                <span style={{ flex: 1 }}>{TEXTO_PRIORIDADE[p]}</span>
                <span className="suave">{faixa[p]}</span>
              </div>
            ))}
          </div>
        </div>
        {peloUso && <SimuladorPrioridade uso={uso} limites={l} />}
      </div>
      <p className="suave">
        Cliente sem dados de saúde entra na fila como se faltassem {PRIORIDADE_PADRAO.faltaSemDados} pontos.
        Sem dados de {peloUso ? 'uso' : 'TPV'}, o peso é {f(PRIORIDADE_PADRAO.pesoSemTpv)}. Um administrador
        pode fixar o nível de um cliente, com motivo.
      </p>
    </Parte>
  );
}

function Registradora({ c }: { c: ConfigScore }) {
  const r = c.registradora;
  return (
    <Parte
      id="registradora"
      titulo="Registradora"
      intro="O que o lojista tem a receber das vendas no cartão precisa ser registrado (CERC, TAG ou B3) como UR, unidade de recebível. Uma UR junta as parcelas da mesma loja, data de pagamento, bandeira e forma. Por isso a conta não é 'uma UR por parcela', e sim quantas parcelas já têm UR."
    >
      <div className="caminho-ur">
        <div>
          <span>1. O cliente vende</span>
          <strong>Parcelas</strong>
        </div>
        <div>
          <span>2. A parcela ganha UR</span>
          <strong>Com UR</strong>
        </div>
        <div>
          <span>3. A UR é enviada</span>
          <strong>Aceita ou parada</strong>
        </div>
      </div>
      <div className="grade" style={{ ['--min' as string]: '300px' }}>
        <div>
          <h3>O que tira pontos da nota</h3>
          <table className="tabela">
            <tbody>
              <tr>
                <td>
                  <strong>Vendas sem UR</strong>
                  <div className="suave">
                    Menos de {f(r.coberturaMinima)}% das parcelas com UR: −{f(r.pontosPorPctCobertura)} por 1%
                  </div>
                </td>
                <td className="dir" style={{ whiteSpace: 'nowrap' }}>
                  até −{f(r.maximoCobertura)}
                </td>
              </tr>
              <tr>
                <td>
                  <strong>URs paradas</strong>
                  <div className="suave">
                    Mais de {f(r.toleranciaParadasPct)}% não aceitas: −{f(r.pontosPorPctParadas)} por 1%
                  </div>
                </td>
                <td className="dir" style={{ whiteSpace: 'nowrap' }}>
                  até −{f(r.maximoParadas)}
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Vende e não gera UR</strong>
                  <div className="suave">
                    Mais de {f(r.toleranciaDiasSemUr)} dias úteis seguidos: −{f(r.pontosPorDiaSemUr)} por dia
                  </div>
                </td>
                <td className="dir" style={{ whiteSpace: 'nowrap' }}>
                  até −{f(r.maximoDiasSemUr)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <h3>Quando é caso crítico</h3>
          <ul className="passos-sobre">
            <li>A registradora recusa a credencial do cliente, ou ele está sem token.</li>
            <li>{f(r.paradasCriticoPct)}% ou mais das URs estão paradas (com pelo menos 10 URs).</li>
            <li>O cliente vende há mais de {f(r.toleranciaDiasSemUr)} dias úteis sem gerar UR nova.</li>
          </ul>
          <p>
            A nota cai para no máximo {f(r.notaMaximaCritico)}
            {r.descontoSaude > 0 && ` e a saúde do cliente perde ${f(r.descontoSaude)} pontos`}. É o único
            momento em que a registradora mexe na saúde.
          </p>
        </div>
        <SimuladorRegistradora config={c} />
      </div>
      <p className="suave">
        Olha os últimos 21 dias, menos os {f(r.carenciaDiasUteis)} dias úteis mais recentes: a UR deles ainda
        pode estar a caminho. Cliente marcado como "Não usa UR" no cadastro fica de fora e não tem nota. Caso
        crítico entra sozinho na Triagem do Suporte, se isso estiver ligado nas Regras de lá. Veja a{' '}
        <Link to="/registradora">Registradora da carteira</Link>.
      </p>
    </Parte>
  );
}

function Tpv({ tpv, c, peloUso }: { tpv: PainelTpv; c: ConfigScore; peloUso: boolean }) {
  const letras = tpv.niveis.map((n) => n.letra);
  return (
    <Parte
      id="tpv"
      titulo="TPV"
      intro={
        <>
          É o total em dinheiro das transações aprovadas do cliente no mês.{' '}
          {peloUso
            ? 'Ele não muda a saúde e deixou de definir a prioridade: um cliente pode movimentar muito com poucas vendas grandes e usar pouco o sistema. Continua no painel para consulta.'
            : 'Ele não muda a saúde; dá o peso da prioridade.'}
        </>
      }
    >
      <div className="grade" style={{ ['--min' as string]: '300px' }}>
        <div>
          <h3>Para que serve</h3>
          <ul className="passos-sobre">
            <li>Ver o tamanho de cada cliente e a parte dele no total da carteira.</li>
            <li>Agrupar e filtrar empresas por nível.</li>
            <li>
              Avisar quando o mês fecha {tpv.config.alerta_queda_pct}% ou mais abaixo da média dos 3 meses
              anteriores.
            </li>
          </ul>
        </div>
        <div>
          <h3>Níveis</h3>
          <table className="tabela">
            <tbody>
              {tpv.niveis.map((n, i) => {
                const [fundo, cor] = corNivel(n.letra, letras);
                return (
                  <tr key={n.letra}>
                    <td>
                      <span className="linha" style={{ gap: 8, flexWrap: 'nowrap' }}>
                        <span className="selo-nivel" style={{ background: fundo, color: cor }}>
                          {n.letra}
                        </span>
                        {n.nome}
                      </span>
                    </td>
                    <td className="dir">
                      {n.minimo_centavos
                        ? `${reais(n.minimo_centavos)} ou mais`
                        : `abaixo de ${reais(tpv.niveis[i - 1]?.minimo_centavos)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div>
          <h3>TPV caiu ou uso caiu?</h3>
          <p>
            São avisos diferentes. Queda de <strong>TPV</strong> é em dinheiro e só acende o alerta. Queda de{' '}
            <strong>uso</strong> é em número de transações e tira até {f(c.quedaUso.maximo)} pontos da saúde.
          </p>
        </div>
      </div>
      <p className="suave">
        O nível usa{' '}
        {tpv.config.janela === 'media_3m' ? 'a média dos últimos 3 meses fechados' : 'o último mês fechado'} (
        {nomeMesLongo(tpv.mes)}). Veja o <Link to="/tpv">TPV da carteira</Link>.
      </p>
    </Parte>
  );
}

function Duvidas({ c }: { c: ConfigScore }) {
  const itens: [string, ReactNode][] = [
    [
      'Quando os números são recalculados?',
      'Todo dia às 08:00 e sempre que chega dado novo. A saúde olha os últimos 30 dias; o volume de conversas compara com as 12 semanas anteriores.',
    ],
    [
      'O que não entra na saúde?',
      'O TPV, as sugestões do Grok ainda não aprovadas, as mensagens do próprio suporte, pedidos em aberto, DSMM interno ou sem cliente ligado, e ticket cancelado ou duplicado.',
    ],
    [
      'Qual a diferença entre a saúde da empresa e a do usuário?',
      'A da empresa usa tudo dela junto; não é a média dos usuários. A do usuário usa só as mensagens, os SUPs e os atritos dele. Número sem cadastro conta só na empresa. Queda de uso e registradora só existem na empresa.',
    ],
    [
      'Como um DSMM afeta um cliente que não abriu ele?',
      <>
        Pelo SUP. Se o SUP do cliente está ligado a um DSMM, o bug pesa nele, mesmo com o SUP já resolvido, e
        também pesam os DSMMs ligados a esse. Quando estão ligados entre si, contam como uma falha só. Veja em{' '}
        <Link key="t" to="/tickets">
          Tickets
        </Link>
        .
      </>,
    ],
    [
      'Resolvi o problema. Quando os pontos voltam?',
      'No próximo cálculo, para ticket fechado e atrito resolvido. A 1ª resposta e a reabertura saem da conta conforme os 30 dias passam. Um caso crítico da registradora volta quando as URs voltam a ser aceitas.',
    ],
    [
      'O que os filtros de tempo dos gráficos mudam?',
      'Só quanto do histórico aparece. A nota de hoje é sempre a mesma. Cada barra é a média no fechamento da semana ou do mês.',
    ],
    [
      'As regras podem mudar?',
      `Sim. Um administrador muda em Regras, e esta página acompanha. Cada nota guarda a versão das regras usada (hoje: ${c.versao}).`,
    ],
  ];
  return (
    <section id="duvidas" className="cartao parte-sobre">
      <h2>Dúvidas comuns</h2>
      <div className="duvidas">
        {itens.map(([p, r]) => (
          <details key={p}>
            <summary>{p}</summary>
            <p>{r}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
