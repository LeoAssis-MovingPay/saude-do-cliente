/** Foto da conta ou as iniciais. */
export function Avatar({
  nome,
  foto,
  tamanho = 32,
}: { nome: string; foto: string | null | undefined; tamanho?: number }) {
  const iniciais = nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  const estilo = { width: tamanho, height: tamanho, fontSize: Math.round(tamanho * 0.38) };
  return foto ? (
    <img className="avatar" src={foto} alt="" style={estilo} />
  ) : (
    <span className="avatar" aria-hidden="true" style={estilo}>
      {iniciais || '?'}
    </span>
  );
}
