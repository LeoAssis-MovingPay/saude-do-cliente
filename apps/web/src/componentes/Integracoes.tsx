import { Link } from 'react-router-dom';
import { type Luz, type PainelLogs, useIntegracoes, useResumoLogs } from '../api/logs';

export const ESTADO_LUZ: Record<Luz, string> = {
  verde: 'Funcionando normalmente',
  amarelo: 'Com erro ou atrasado',
  vermelho: 'Parado',
  cinza: 'Desligado',
};

/** Nome curto para caber na linha do rodapé. */
const CURTO: Record<string, string> = { sync: 'Sync', dsmm: 'DSMM' };

export const quandoCurto = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

/**
 * Rodapé da barra lateral, em forma de tabelinha: uma célula por fonte de dados (luz + nome, o motivo ao
 * passar o mouse) e, embaixo, "Ver logs" com quantos erros houve nas últimas 24 h.
 */
export function Integracoes({ painel }: { painel: PainelLogs }) {
  const { data } = useIntegracoes(painel);
  const { data: resumo } = useResumoLogs(painel);
  const erros = resumo?.erros_24h ?? 0;
  return (
    <div className="saude-fontes">
      {data && (
        <ul
          className="saude-fontes-linha"
          aria-label={painel === 'suporte' ? 'Situação das rotinas' : 'Situação das fontes de dados'}
        >
          {data.map((i) => (
            // biome-ignore lint/a11y/noNoninteractiveTabindex: o foco pelo teclado abre a explicação, como o mouse
            <li key={i.id} tabIndex={0} className="saude-fonte">
              <span className={`luz ${i.luz}`} aria-hidden="true" />
              <span>{CURTO[i.id] ?? i.nome}</span>
              <span className="integracao-dica" role="tooltip">
                <strong>
                  {i.nome}: {ESTADO_LUZ[i.luz]}
                </strong>
                <span>{i.descricao}</span>
                <span>{i.motivo}</span>
                <span className="suave">Último: {quandoCurto(i.ultimo)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link to={painel === 'suporte' ? '/suporte/logs' : '/logs'} className="saude-fontes-logs">
        Ver logs
        {erros > 0 && (
          <span className="saude-fontes-erros" title="Erros nas últimas 24 horas">
            {erros} erro{erros > 1 ? 's' : ''}
          </span>
        )}
        <span aria-hidden="true" className="saude-fontes-seta">
          →
        </span>
      </Link>
    </div>
  );
}
