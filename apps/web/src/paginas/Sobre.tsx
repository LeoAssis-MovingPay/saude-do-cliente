import { CONFIG_PADRAO as C, type SinaisSaude, calcularSaude } from '@saude/score-engine';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icone, type NomeIcone } from '../componentes/Icone';
import { SobreTpv } from '../componentes/SobreTpv';

/**
 * Tudo nesta tela sai de CONFIG_PADRAO e do próprio motor (packages/score-engine): mudou um peso lá,
 * a explicação e o exemplo mudam junto.
 */

const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

type Fonte =
  | 'Console'
  | 'Registradora'
  | 'Jira · SUP'
  | 'Jira · DSMM'
  | 'WhatsApp'
  | 'WhatsApp + Jira'
  | 'Manual';
const COR_FONTE: Record<Fonte, string> = {
  'Jira · SUP': 'tom-b',
  'Jira · DSMM': 'tom-roxo',
  WhatsApp: 'tom-g',
  'WhatsApp + Jira': 'tom-cinza',
  Manual: 'tom-a',
  Console: 'tom-b',
  Registradora: 'tom-roxo',
};

interface Regra {
  icone: NomeIcone;
  sinal: string;
  fonte: Fonte;
  regra: ReactNode;
  maximo: number;
  bonus?: boolean;
}

const REGRAS: Regra[] = [
  {
    icone: 'ticket',
    sinal: 'SUP Altíssima e Alta abertos',
    fonte: 'Jira · SUP',
    regra: `−${fmt(C.ticketsAbertos.porCritico)} por Altíssima e −${fmt(C.ticketsAbertos.porAlto)} por Alta em andamento. Não conta se o SUP está esperando um DSMM (quem pesa é o DSMM) nem se está esperando o cliente.`,
    maximo: C.ticketsAbertos.maximo,
  },
  {
    icone: 'relogio',
    sinal: 'SUP parado',
    fonte: 'Jira · SUP',
    regra: `SUP é o primeiro atendimento e tem que ser rápido: em andamento há mais de ${C.supParado.diasLimite} dias, −${C.supParado.porTicket} cada.`,
    maximo: C.supParado.maximo,
  },
  {
    icone: 'relogio',
    sinal: '1ª resposta nos SUP',
    fonte: 'Jira · SUP',
    regra: `−1 a cada ${C.primeiraRespostaJira.horasPorPonto}h acima da média da carteira nos últimos 30 dias (com pelo menos ${C.primeiraRespostaJira.minimoTickets} SUPs).`,
    maximo: C.primeiraRespostaJira.maximo,
  },
  {
    icone: 'ticket',
    sinal: 'SUP reabertos',
    fonte: 'Jira · SUP',
    regra: `−${C.reaberturas.porReabertura} por SUP reaberto nos últimos 30 dias.`,
    maximo: C.reaberturas.maximo,
  },
  {
    icone: 'alerta',
    sinal: 'Bug em desenvolvimento',
    fonte: 'Jira · DSMM',
    regra: `Bug DSMM aberto que afeta o cliente. Pesa só depois da carência: Altíssima −${C.dsmm.pesos.critica} desde o ${C.dsmm.carenciaDias.critica ? `${C.dsmm.carenciaDias.critica}º` : '1º'} dia, Alta −${C.dsmm.pesos.alta} após ${C.dsmm.carenciaDias.alta} dias, Média −${C.dsmm.pesos.media} após ${C.dsmm.carenciaDias.media} dias. DSMMs ligados entre si são a mesma falha e contam uma vez.`,
    maximo: C.dsmm.maximo,
  },
  {
    icone: 'estrela',
    sinal: 'Pedido entregue',
    fonte: 'Jira · DSMM',
    regra: `Melhoria, Feature ou Nova função pedida pelo cliente e entregue: +${C.entregas.porEntrega} por ${C.entregas.dias} dias. Pedido aberto não tira ponto: é pedido, não falha.`,
    maximo: C.entregas.maximo,
    bonus: true,
  },
  {
    icone: 'mensagem',
    sinal: 'Volume acima do normal',
    fonte: 'WhatsApp + Jira',
    regra: `Mensagens + SUPs comparados com a média do próprio cliente nas 12 semanas anteriores. A partir de ${fmt(C.volume.inicio)}×, −${C.volume.pontosPorPasso} a cada ${fmt(C.volume.passo)}× a mais.`,
    maximo: C.volume.maximo,
  },
  {
    icone: 'mensagem',
    sinal: '1ª resposta no WhatsApp',
    fonte: 'WhatsApp',
    regra: `−1 a cada ${C.primeiraResposta.minutosPorPonto} min acima da média geral.`,
    maximo: C.primeiraResposta.maximo,
  },
  {
    icone: 'alerta',
    sinal: 'Atritos ativos',
    fonte: 'Manual',
    regra: `Altíssimo −${C.atritos.pesos.altissima}, alto −${C.atritos.pesos.alta}, médio −${C.atritos.pesos.media}, baixo −${C.atritos.pesos.baixa} no dia; perdem peso até zerar em ${C.atritos.diasAteZerar.altissima}, ${C.atritos.diasAteZerar.alta}, ${C.atritos.diasAteZerar.media} e ${C.atritos.diasAteZerar.baixa} dias. Resolvido sai do cálculo.`,
    maximo: C.atritos.maximo,
  },
  {
    icone: 'estrela',
    sinal: 'Elogio do cliente',
    fonte: 'Manual',
    regra: `Elogio lançado à mão: +${C.elogios.porElogio} por ${C.elogios.dias} dias, no usuário que elogiou e na empresa dele. Feedback sem elogio fica só registrado.`,
    maximo: C.elogios.maximo,
    bonus: true,
  },
  {
    icone: 'tpv',
    sinal: 'Queda de uso',
    fonte: 'Console',
    regra: `Transações do mês mais de ${C.quedaUso.inicioPct}% abaixo da média dos 3 anteriores do próprio cliente, descontada a variação da carteira: −${C.quedaUso.pontos}, e mais 1 a cada ${C.quedaUso.pctPorPonto}%.`,
    maximo: C.quedaUso.maximo,
  },
  {
    icone: 'registradora',
    sinal: 'Registradora crítica',
    fonte: 'Registradora',
    regra: `−${C.registradora.descontoSaude} quando o cliente vende, mas as URs não chegam à registradora: credencial recusada, ${C.registradora.paradasCriticoPct}% ou mais das URs paradas, ou mais de ${C.registradora.toleranciaDiasSemUr} dias úteis sem UR.`,
    maximo: C.registradora.descontoSaude,
  },
  {
    icone: 'usuarios',
    sinal: 'Ajuste manual',
    fonte: 'Manual',
    regra: `Percepção de quem cuida da conta, de −${C.ajusteManual.maximo} a +${C.ajusteManual.maximo}. Sempre com nota.`,
    maximo: C.ajusteManual.maximo,
  },
];
const MAIOR = Math.max(...REGRAS.map((r) => r.maximo));

// Exemplo calculado pelo motor de verdade
const REF = new Date('2026-12-01T11:00:00-03:00');
const EXEMPLO: SinaisSaude = {
  referencia: REF,
  ticketsAbertos: [{ chave: 'SUP-8806', prioridade: 'critica' }],
  supParados: [
    { chave: 'SUP-8806', dias: 6 },
    { chave: 'SUP-8730', dias: 9 },
  ],
  reaberturas30d: 2,
  volume: { atual: 240, mediaBase: 100 },
  primeiraResposta: { mediaSeg: 72 * 60, mediaGeralSeg: 38 * 60 },
  primeiraRespostaJira: { mediaSeg: 9 * 3600, n: 6, mediaGeralSeg: 4 * 3600 },
  atritos: [
    {
      id: 'a',
      titulo: 'Repasse atrasado',
      gravidade: 'alta',
      ocorridoEm: new Date('2026-11-19T11:00:00-03:00'),
      resolvido: false,
    },
  ],
  dsmmBugs: [{ chave: 'DSMM-1432', prioridade: 'critica', diasAberto: 4, grupo: 'g' }],
  entregas: [{ chave: 'DSMM-1398', resolvidoEm: new Date('2026-11-20T11:00:00-03:00') }],
  elogios: [],
  ajusteManual: null,
};
const RESULTADO = calcularSaude(EXEMPLO);
const NOME_REGRA: Record<string, string> = {
  tickets_abertos: 'SUP Altíssima',
  sup_parado: 'SUP parado',
  volume: 'Volume 2,4×',
  atritos: 'Atrito alto',
  reaberturas: 'Reabertos',
  primeira_resposta: '1ª resp. Whats',
  primeira_resposta_jira: '1ª resp. SUP',
  dsmm: 'Bug DSMM',
  entregas: 'Entrega',
  elogios: 'Elogio',
  ajuste_manual: 'Ajuste',
  queda_uso: 'Uso',
  registradora: 'Registradora',
};

function Cartao({ children, estilo }: { children: ReactNode; estilo?: React.CSSProperties }) {
  return (
    <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12, ...estilo }}>
      {children}
    </article>
  );
}

export function Sobre() {
  const passos = [
    { nome: 'Início', v: 100, total: true },
    ...RESULTADO.componentes.map((c) => ({
      nome: NOME_REGRA[c.regra] ?? c.regra,
      v: c.pontos,
      total: false,
    })),
    { nome: 'Score', v: RESULTADO.score, total: true },
  ];
  const esc = 1.8;
  let nivel = 100;

  return (
    <>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="suave">Ajuda</span>
        <h1>Como o score de saúde é calculado</h1>
        <p style={{ margin: 0, fontSize: 15, color: 'var(--texto-2)', lineHeight: 1.65, maxWidth: 780 }}>
          Cada empresa e cada usuário começa com 100 pontos. Cada sinal de problema tira pontos, até um limite
          por tipo; entregar o que o cliente pediu devolve alguns. O que sobra é o score, e dá para ver de
          onde veio cada ponto.
        </p>
      </header>

      <section className="grade" style={{ ['--min' as string]: '220px' }}>
        <Cartao>
          <span className="kpi-icone" style={{ background: '#f2f4f7', color: 'var(--texto)' }}>
            <Icone nome="pulso" tamanho={16} />
          </span>
          <strong style={{ fontSize: 32 }}>100</strong>
          <strong>Ponto de partida</strong>
          <span className="suave">Sem nenhum sinal negativo, o cliente fica em 100.</span>
        </Cartao>
        <Cartao>
          <span className="kpi-icone tom-r">
            <Icone nome="desce" tamanho={16} />
          </span>
          <strong style={{ fontSize: 32, color: 'var(--risco)' }}>− pontos</strong>
          <strong>Penalidades com teto</strong>
          <span className="suave">
            Cada tipo de sinal tem um máximo: nenhum sozinho derruba o score inteiro.
          </span>
        </Cartao>
        <Cartao>
          <span className="kpi-icone tom-g">
            <Icone nome="estrela" tamanho={16} />
          </span>
          <strong style={{ fontSize: 32, color: '#067647' }}>+ pontos</strong>
          <strong>Entregas e elogios contam</strong>
          <span className="suave">
            Pedido do cliente entregue devolve até {C.entregas.maximo} pontos e elogio até {C.elogios.maximo}.
            Nunca passa de 100.
          </span>
        </Cartao>
        <Cartao>
          <strong>Faixas</strong>
          <div
            aria-hidden="true"
            style={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 }}
          >
            <div style={{ flex: C.faixas.atencao, background: '#b42318' }} />
            <div style={{ flex: C.faixas.saudavel - C.faixas.atencao, background: '#f79009' }} />
            <div style={{ flex: 100 - C.faixas.saudavel, background: '#32d583' }} />
          </div>
          <span style={{ fontSize: 13 }}>
            <strong style={{ color: '#b42318' }}>Risco</strong> · 0 a {C.faixas.atencao - 1}
          </span>
          <span style={{ fontSize: 13 }}>
            <strong style={{ color: '#b54708' }}>Atenção</strong> · {C.faixas.atencao} a{' '}
            {C.faixas.saudavel - 1}
          </span>
          <span style={{ fontSize: 13 }}>
            <strong style={{ color: '#067647' }}>Saudável</strong> · {C.faixas.saudavel} a 100
          </span>
          <span style={{ fontSize: 13 }}>
            <strong style={{ color: 'var(--texto-3)' }}>Sem dados</strong> · nada para medir em 4 meses
          </span>
        </Cartao>
      </section>

      <section className="grade" style={{ ['--min' as string]: '360px' }}>
        <Cartao estilo={{ borderColor: '#bfdbfe', background: 'linear-gradient(180deg, #eff6ff, #fff 45%)' }}>
          <div className="linha" style={{ gap: 10 }}>
            <span className="kpi-icone tom-b">
              <Icone nome="ticket" tamanho={16} />
            </span>
            <h2>SUP · suporte</h2>
            <span className="etiqueta tom-b">tem que ser rápido</span>
          </div>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--texto-2)', lineHeight: 1.6 }}>
            Primeiro contato com o cliente. Pesa quando está aberto com prioridade alta, quando fica parado
            mais de {C.supParado.diasLimite} dias, quando a 1ª resposta demora mais que a média e quando
            reabre.
          </p>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--texto-2)', lineHeight: 1.7 }}>
            <li>“Aguardando cliente” não conta como parado.</li>
            <li>SUP que virou DSMM aberto sai da conta do SUP: quem pesa é o DSMM.</li>
            <li>“Nova função” é pedido, não falha: não pesa aberta.</li>
          </ul>
        </Cartao>
        <Cartao estilo={{ borderColor: '#ddd6fe', background: 'linear-gradient(180deg, #f5f3ff, #fff 45%)' }}>
          <div className="linha" style={{ gap: 10 }}>
            <span className="kpi-icone tom-roxo">
              <Icone nome="alerta" tamanho={16} />
            </span>
            <h2>DSMM · desenvolvimento</h2>
            <span className="etiqueta tom-roxo">pode demorar</span>
          </div>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--texto-2)', lineHeight: 1.6 }}>
            Bug pesa só depois de um prazo de carência que depende da prioridade. Melhoria e Feature abertas
            não tiram ponto; entregues, devolvem.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(['critica', 'alta', 'media'] as const).map((p) => {
              const nome = { critica: 'Altíssima', alta: 'Alta', media: 'Média' }[p];
              const car = C.dsmm.carenciaDias[p];
              return (
                <div
                  key={p}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '84px 1fr 40px',
                    gap: 10,
                    alignItems: 'center',
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{nome}</span>
                  <div
                    role="img"
                    aria-label={`${nome}: carência de ${car} dias, depois −${C.dsmm.pesos[p]}`}
                    style={{
                      display: 'flex',
                      height: 12,
                      borderRadius: 6,
                      overflow: 'hidden',
                      background: '#f2f4f7',
                    }}
                  >
                    <div style={{ width: `${(car / 45) * 100}%`, background: '#e9d5ff' }} />
                    <div style={{ flex: 1, background: '#7c3aed' }} />
                  </div>
                  <strong style={{ fontSize: 13, color: '#6d28d9', textAlign: 'right' }}>
                    −{C.dsmm.pesos[p]}
                  </strong>
                </div>
              );
            })}
            <span className="suave" style={{ fontSize: 12 }}>
              Lilás claro: carência (0, {C.dsmm.carenciaDias.alta} e {C.dsmm.carenciaDias.media} dias). Roxo:
              já pesa.
            </span>
          </div>
        </Cartao>
      </section>

      <Cartao>
        <h2>Vínculos: quem é afetado por um DSMM</h2>
        <p style={{ margin: 0, fontSize: 14, color: 'var(--texto-2)', lineHeight: 1.6, maxWidth: 820 }}>
          O DSMM normalmente não tem o cliente como solicitante. Ele afeta a empresa do SUP ligado a ele,
          mesmo que o SUP já tenha sido resolvido, e também os DSMMs ligados a esse (até 2 saltos). Um SUP
          nunca passa a ser de outra empresa por causa de um vínculo.
        </p>
        <div className="linha" style={{ gap: 10, alignItems: 'center', padding: '6px 0' }}>
          <span
            className="etiqueta"
            style={{ background: '#f2f4f7', color: 'var(--texto)', fontSize: 13, padding: '6px 12px' }}
          >
            Alfa Pay
          </span>
          <span aria-hidden="true">→</span>
          <span className="etiqueta tom-b" style={{ fontSize: 13, padding: '6px 12px' }}>
            SUP-8812 · resolvido
          </span>
          <span className="suave">relates to</span>
          <span className="etiqueta tom-roxo" style={{ fontSize: 13, padding: '6px 12px' }}>
            DSMM-1432 · bug aberto
          </span>
          <span className="suave">relates to</span>
          <span className="etiqueta tom-roxo" style={{ fontSize: 13, padding: '6px 12px', opacity: 0.8 }}>
            DSMM-1440 · bug aberto
          </span>
        </div>
        <span className="suave">
          Resultado: os dois DSMMs afetam a Alfa Pay e, como estão ligados entre si, contam como uma falha só.
          Veja na tela <Link to="/tickets">Tickets</Link>.
        </span>
      </Cartao>

      <section className="cartao" style={{ padding: 0 }}>
        <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--borda)' }}>
          <h2>Todas as regras</h2>
          <span className="suave">
            Janela móvel de 30 dias (volume compara com as 12 semanas anteriores), recalculada todo dia às
            08:00 e a cada lote novo. Valores padrão ({C.versao}); o que um admin mudar em Regras vale por
            cima.
          </span>
        </div>
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Sinal</th>
                <th>Fonte</th>
                <th>Regra</th>
                <th style={{ minWidth: 150 }}>Máximo</th>
              </tr>
            </thead>
            <tbody>
              {REGRAS.map((r) => (
                <tr key={r.sinal}>
                  <td style={{ minWidth: 190 }}>
                    <span className="linha" style={{ gap: 10, flexWrap: 'nowrap' }}>
                      <span className={`kpi-icone ${r.bonus ? 'tom-g' : COR_FONTE[r.fonte]}`}>
                        <Icone nome={r.icone} tamanho={15} />
                      </span>
                      <strong>{r.sinal}</strong>
                    </span>
                  </td>
                  <td>
                    <span className={`etiqueta ${COR_FONTE[r.fonte]}`} style={{ whiteSpace: 'nowrap' }}>
                      {r.fonte}
                    </span>
                  </td>
                  <td style={{ color: 'var(--texto-2)', lineHeight: 1.55, minWidth: 320 }}>{r.regra}</td>
                  <td>
                    <div className="linha" style={{ gap: 8, flexWrap: 'nowrap' }}>
                      <div
                        style={{ flex: 1, height: 8, borderRadius: 4, background: '#f2f4f7', minWidth: 60 }}
                      >
                        <div
                          style={{
                            height: 8,
                            borderRadius: 4,
                            width: `${(r.maximo / MAIOR) * 100}%`,
                            background: r.bonus ? '#32d583' : '#f97066',
                          }}
                        />
                      </div>
                      <strong
                        style={{
                          color: r.bonus ? '#067647' : 'var(--risco)',
                          minWidth: 32,
                          textAlign: 'right',
                        }}
                      >
                        {r.bonus ? '+' : r.sinal === 'Ajuste manual' ? '±' : '−'}
                        {fmt(r.maximo)}
                      </strong>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Cartao>
        <div className="linha entre" style={{ alignItems: 'baseline' }}>
          <h2>Exemplo: uma empresa em {RESULTADO.score}</h2>
          <span className="suave">
            100{' '}
            {RESULTADO.componentes.map((c) => (c.pontos > 0 ? `− ${c.pontos} ` : `+ ${-c.pontos} `)).join('')}
            = {RESULTADO.score} (calculado pelo motor)
          </span>
        </div>
        <div
          role="img"
          aria-label={`Cascata do score, de 100 até ${RESULTADO.score}`}
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: 10,
            height: 210,
            borderBottom: '1px solid var(--borda-forte)',
            padding: '0 4px',
          }}
        >
          {passos.map((p) => {
            if (p.total) {
              const cor =
                p.v < C.faixas.atencao ? '#b42318' : p.v < C.faixas.saudavel ? '#f79009' : '#32d583';
              return (
                <div
                  key={p.nome}
                  style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}
                >
                  <span style={{ fontSize: 12, fontWeight: 700 }}>{p.v}</span>
                  <div
                    style={{
                      width: '100%',
                      maxWidth: 56,
                      height: p.v * esc,
                      borderRadius: '5px 5px 0 0',
                      background: p.nome === 'Início' ? '#475467' : cor,
                    }}
                  />
                </div>
              );
            }
            const bonus = p.v < 0;
            const antes = nivel;
            nivel -= p.v;
            const base = Math.min(antes, nivel);
            return (
              <div
                key={p.nome}
                style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}
              >
                <span style={{ fontSize: 12, fontWeight: 700, color: bonus ? '#067647' : '#b42318' }}>
                  {bonus ? `+${-p.v}` : `−${p.v}`}
                </span>
                <div
                  style={{
                    width: '100%',
                    maxWidth: 56,
                    height: Math.abs(p.v) * esc,
                    borderRadius: 4,
                    background: bonus ? '#6ce9a6' : '#fda29b',
                  }}
                />
                <div style={{ height: base * esc }} />
              </div>
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: 10, padding: '0 4px' }}>
          {passos.map((p) => (
            <span
              key={p.nome}
              className="suave"
              style={{ flex: 1, textAlign: 'center', fontSize: 11, lineHeight: 1.35 }}
            >
              {p.nome}
            </span>
          ))}
        </div>
      </Cartao>

      <section className="grade" style={{ ['--min' as string]: '320px' }}>
        <Cartao>
          <h2>Atritos perdem peso com o tempo</h2>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--texto-2)', lineHeight: 1.6 }}>
            Pesa tudo no dia em que acontece e vai perdendo peso até sumir. Resolvido, sai do cálculo e fica
            só no histórico.
          </p>
          {(['altissima', 'alta', 'media', 'baixa'] as const).map((g) => (
            <div key={g} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="linha entre" style={{ fontSize: 13 }}>
                <strong>
                  {{ altissima: 'Altíssimo', alta: 'Alto', media: 'Médio', baixa: 'Baixo' }[g]} ·{' '}
                  {C.atritos.pesos[g]} pts
                </strong>
                <span className="suave">some em {C.atritos.diasAteZerar[g]} dias</span>
              </div>
              <div style={{ height: 12, borderRadius: 6, background: '#f2f4f7', overflow: 'hidden' }}>
                <div
                  style={{
                    height: 12,
                    width: `${(C.atritos.diasAteZerar[g] / C.atritos.diasAteZerar.altissima) * 100}%`,
                    background: 'linear-gradient(90deg, #b42318, #fee4e2)',
                    borderRadius: 6,
                  }}
                />
              </div>
            </div>
          ))}
        </Cartao>
        <Cartao>
          <h2>Empresa × usuário</h2>
          <div className="grade" style={{ ['--min' as string]: '150px', gap: 12 }}>
            <div style={{ border: '1px solid var(--borda)', borderRadius: 12, padding: 14 }}>
              <strong>Score da empresa</strong>
              <p className="suave" style={{ margin: '6px 0 0', lineHeight: 1.55 }}>
                Mesmas regras sobre tudo da empresa junto. Não é a média dos usuários: quem fala mais pesa
                mais.
              </p>
            </div>
            <div style={{ border: '1px solid var(--borda)', borderRadius: 12, padding: 14 }}>
              <strong>Score do usuário</strong>
              <p className="suave" style={{ margin: '6px 0 0', lineHeight: 1.55 }}>
                Só as mensagens, os SUPs dele e os DSMMs ligados a esses SUPs.
              </p>
            </div>
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--texto-2)', lineHeight: 1.7 }}>
            <li>Número de WhatsApp sem cadastro conta na empresa do grupo, em nenhum usuário.</li>
            <li>Usuários internos (MovingPay) aparecem, mas não pesam na empresa.</li>
          </ul>
        </Cartao>
      </section>

      <SobreTpv />

      <section className="grade" style={{ ['--min' as string]: '300px' }}>
        <Cartao>
          <h2>O que não entra no score</h2>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, color: 'var(--texto-2)', lineHeight: 1.75 }}>
            <li>Sugestões do Grok ainda não aprovadas.</li>
            <li>Mensagens do próprio suporte.</li>
            <li>DSMM interno (Tarefa, Implantação) e DSMM sem cliente ligado.</li>
            <li>Ticket cancelado, duplicado ou “não será feito”.</li>
            <li>TPV: ele só muda a prioridade (quem atender primeiro), não a saúde.</li>
            <li>Feedback do cliente sem elogio (fica só registrado).</li>
          </ul>
        </Cartao>
        <Cartao>
          <h2>Gráficos e filtros de tempo</h2>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--texto-2)', lineHeight: 1.65 }}>
            O score de hoje sempre usa os últimos 30 dias. Nos gráficos, cada barra é a média no fechamento da
            semana ou do mês; o filtro só muda quanto do histórico aparece.
          </p>
        </Cartao>
        <Cartao estilo={{ background: '#fffaeb', borderColor: '#fedf89' }}>
          <h2 style={{ color: '#7a2e0e' }}>Pesos são uma primeira versão</h2>
          <p style={{ margin: 0, fontSize: 14, color: '#7a2e0e', lineHeight: 1.65 }}>
            Depois de 2 a 3 meses, compare o score com os clientes que de fato reclamaram, escalaram ou
            saíram, e ajuste. Cada snapshot guarda a versão das regras usada.
          </p>
        </Cartao>
      </section>
    </>
  );
}
