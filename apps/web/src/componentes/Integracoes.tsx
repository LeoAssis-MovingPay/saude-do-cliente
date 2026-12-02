import { useQuery } from '@tanstack/react-query';
import { api } from '../api/cliente';

type Luz = 'verde' | 'amarelo' | 'vermelho' | 'cinza';
interface Integracao {
  id: string;
  nome: string;
  descricao: string;
  luz: Luz;
  motivo: string;
  ultimo: string | null;
}

const ESTADO: Record<Luz, { rotulo: string; texto: string }> = {
  verde: { rotulo: 'on', texto: 'Funcionando normalmente' },
  amarelo: { rotulo: 'on', texto: 'Com erro ou atrasado' },
  vermelho: { rotulo: 'off', texto: 'Parado' },
  cinza: { rotulo: 'off', texto: 'Desligado' },
};

/** Rodapé da barra lateral: uma luz por fonte de dados, com o motivo ao passar o mouse. */
export function Integracoes() {
  const { data } = useQuery({
    queryKey: ['integracoes'],
    queryFn: () => api<Integracao[]>('/painel/integracoes'),
    refetchInterval: 5 * 60_000,
  });
  if (!data) return null;
  return (
    <ul className="integracoes" aria-label="Situação das fontes de dados">
      {data.map((i) => {
        const e = ESTADO[i.luz];
        const quando = i.ultimo
          ? new Date(i.ultimo).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
          : 'nunca';
        return (
          // biome-ignore lint/a11y/noNoninteractiveTabindex: o foco pelo teclado abre a explicação, como o mouse
          <li key={i.id} tabIndex={0} className="integracao">
            <span className={`luz ${i.luz}`} aria-hidden="true" />
            <span className="integracao-nome">{i.nome}</span>
            <span className={`integracao-estado ${i.luz}`}>{e.rotulo}</span>
            <span className="integracao-dica" role="tooltip">
              <strong>
                {i.nome}: {e.texto}
              </strong>
              <span>{i.descricao}</span>
              <span>{i.motivo}</span>
              <span className="suave">Último: {quando}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
