import { ErroApi } from '../../api/cliente';

export function mensagemErro(e: unknown): string | null {
  if (!e) return null;
  if (e instanceof ErroApi) {
    const c = e.corpo as {
      mensagem?: string;
      erro?: string;
      detalhes?: { campo: string; mensagem: string }[];
    };
    if (c?.detalhes) return c.detalhes.map((d) => `${d.campo}: ${d.mensagem}`).join(' · ');
    return c?.mensagem ?? c?.erro ?? `Erro ${e.status}`;
  }
  return 'Não foi possível salvar.';
}

export function Campo({
  rotulo,
  valor,
  aoMudar,
  tipo = 'text',
  obrigatorio = false,
  dica,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  tipo?: string;
  obrigatorio?: boolean;
  dica?: string;
}) {
  return (
    <label
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        fontSize: 13,
        fontWeight: 500,
        color: 'var(--texto-2)',
        flex: '1 1 220px',
      }}
    >
      {rotulo}
      {obrigatorio ? ' *' : ''}
      <input
        className="campo"
        type={tipo}
        value={valor}
        required={obrigatorio}
        onChange={(e) => aoMudar(e.target.value)}
        placeholder={dica}
      />
    </label>
  );
}
