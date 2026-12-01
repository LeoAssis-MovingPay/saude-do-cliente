import { ErroApi } from '../api/cliente';

export function Carregando() {
  return <p className="suave">Carregando…</p>;
}

export function Falha({ erro }: { erro: unknown }) {
  const msg =
    erro instanceof ErroApi ? `Erro ${erro.status} ao falar com a API.` : 'Não foi possível carregar.';
  return <p className="erro">{msg}</p>;
}
