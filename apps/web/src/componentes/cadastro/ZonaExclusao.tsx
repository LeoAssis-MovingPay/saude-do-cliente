import { confirmacaoConfere } from '@saude/contracts';
import { useState } from 'react';
import { mensagemErro } from '../../paginas/cadastro/comum';

interface Props {
  /** "empresa" ou "usuário": aparece nos textos. */
  oQue: string;
  nome: string;
  consequencias: string[];
  pendente: boolean;
  erro: unknown;
  aoExcluir: (confirmacao: string) => void;
}

/** Exclusão em dois passos: abrir a área e digitar o nome exato. O servidor confere o nome de novo. */
export function ZonaExclusao({ oQue, nome, consequencias, pendente, erro, aoExcluir }: Props) {
  const [aberta, setAberta] = useState(false);
  const [digitado, setDigitado] = useState('');
  const confere = confirmacaoConfere(digitado, nome);

  if (!aberta) {
    return (
      <div className="linha entre" style={{ borderTop: '1px solid var(--borda)', paddingTop: 16 }}>
        <span className="suave">
          Excluir apaga este cadastro. Para só tirar do painel, desmarque “ativo”.
        </span>
        <button type="button" className="botao perigo" onClick={() => setAberta(true)}>
          Excluir {oQue}…
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label={`Excluir ${oQue}`}
      style={{
        border: '1px solid var(--vermelho-borda)',
        background: 'var(--vermelho-suave)',
        borderRadius: 12,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      <strong style={{ color: 'var(--risco-texto)' }}>
        Excluir {oQue} “{nome}”
      </strong>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--texto-2)', lineHeight: 1.6 }}>
        {consequencias.map((c) => (
          <li key={c}>{c}</li>
        ))}
        <li>Não dá para desfazer.</li>
      </ul>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 500 }}>
        Para confirmar, digite o nome: <code>{nome}</code>
        <input
          className="campo"
          value={digitado}
          onChange={(e) => setDigitado(e.target.value)}
          autoComplete="off"
          aria-invalid={digitado !== '' && !confere}
        />
      </label>
      {erro ? <p className="erro">{mensagemErro(erro)}</p> : null}
      <div className="linha">
        <button
          type="button"
          className="botao"
          style={{
            background: confere ? 'var(--risco)' : undefined,
            color: confere ? '#fff' : undefined,
            borderColor: 'var(--risco)',
          }}
          disabled={!confere || pendente}
          onClick={() => aoExcluir(digitado)}
        >
          {pendente ? 'Excluindo…' : 'Excluir definitivamente'}
        </button>
        <button
          type="button"
          className="botao"
          onClick={() => {
            setAberta(false);
            setDigitado('');
          }}
        >
          Cancelar
        </button>
      </div>
    </section>
  );
}
