import { type ReactNode, useEffect, useId, useRef } from 'react';

/** Janela sobre a tela. Fecha com Esc ou clicando fora. */
export function Modal({
  titulo,
  aoFechar,
  children,
  largura = 760,
}: { titulo: string; aoFechar: () => void; children: ReactNode; largura?: number }) {
  const id = useId();
  const caixa = useRef<HTMLDivElement>(null);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  // só na abertura: foca o primeiro campo e escuta o Esc (sem roubar o foco a cada digitação)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && fechar.current();
    window.addEventListener('keydown', tecla);
    caixa.current?.querySelector<HTMLElement>('input:not([type=checkbox]), select')?.focus();
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(16,24,40,.45)',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        zIndex: 50,
      }}
      onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}
    >
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className="cartao"
        style={{
          width: `min(${largura}px, 100%)`,
          maxHeight: 'calc(100vh - 48px)',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div className="linha entre">
          <h2 id={id} style={{ fontSize: 18 }}>
            {titulo}
          </h2>
          <button type="button" className="botao" aria-label="Fechar" onClick={aoFechar}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
