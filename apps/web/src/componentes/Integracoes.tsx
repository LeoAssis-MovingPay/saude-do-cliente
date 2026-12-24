import { Link } from 'react-router-dom';
import { type Integracao, type Luz, type PainelLogs, useIntegracoes } from '../api/logs';

export const quandoCurto = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

/** Uma luz só para tudo: vale a pior. O que está desligado de propósito não conta. */
function resumir(itens: Integracao[]): { luz: Luz; texto: string } {
  const n = (l: Luz) => itens.filter((i) => i.luz === l).length;
  const parados = n('vermelho');
  const atencao = n('amarelo');
  if (parados) return { luz: 'vermelho', texto: parados === 1 ? '1 parado' : `${parados} parados` };
  if (atencao) return { luz: 'amarelo', texto: `${atencao} com atenção` };
  if (n('verde')) return { luz: 'verde', texto: 'Tudo funcionando' };
  return { luz: 'cinza', texto: 'Nada ligado' };
}

/** Rodapé do menu: "Ver logs" com a situação geral. Cada fonte e cada conexão ficam na tela Logs. */
export function Integracoes({ painel }: { painel: PainelLogs }) {
  const { data, error } = useIntegracoes(painel);
  const r = data
    ? resumir(data)
    : { luz: 'cinza' as Luz, texto: error ? 'Não deu para verificar' : 'Verificando…' };
  return (
    <Link to={painel === 'suporte' ? '/suporte/logs' : '/logs'} className="saude-fontes">
      <span className={`luz ${r.luz}`} aria-hidden="true" />
      <span>
        <strong>Ver logs</strong>
        <small>{r.texto}</small>
      </span>
      <span aria-hidden="true" className="saude-fontes-seta">
        →
      </span>
    </Link>
  );
}
