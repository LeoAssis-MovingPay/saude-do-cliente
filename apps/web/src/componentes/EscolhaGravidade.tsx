import type { Gravidade } from '@saude/contracts';
import { GRAVIDADES } from './gravidade';

/** Quatro botões coloridos (Baixa → Altíssima) e, abaixo, o que a escolhida faz no score. */
export function EscolhaGravidade({ valor, aoMudar }: { valor: Gravidade; aoMudar: (g: Gravidade) => void }) {
  const atual = GRAVIDADES.find((g) => g.valor === valor);
  return (
    <fieldset className="escolha-gravidade">
      <legend>Gravidade *</legend>
      <div className="linha" style={{ gap: 8 }}>
        {GRAVIDADES.map((g) => {
          const ativo = g.valor === valor;
          return (
            <button
              key={g.valor}
              type="button"
              aria-pressed={ativo}
              onClick={() => aoMudar(g.valor)}
              style={{
                background: ativo ? g.fundo : 'var(--superficie)',
                color: ativo ? g.texto : g.valor === 'altissima' ? 'var(--vermelho-texto)' : g.texto,
                borderColor: ativo
                  ? g.valor === 'altissima'
                    ? 'var(--vermelho-texto)'
                    : g.texto
                  : 'var(--borda-forte)',
                fontWeight: ativo ? 600 : 400,
              }}
            >
              {g.rotulo}
            </button>
          );
        })}
      </div>
      {atual && (
        <span className="suave" style={{ fontSize: 13 }}>
          {atual.dica}
        </span>
      )}
    </fieldset>
  );
}
