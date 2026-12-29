import { Fragment, type ReactNode, useEffect, useRef } from 'react';

/** Item do menu de tópicos das páginas Regras (Saúde e Suporte). */
export interface ItemMenu {
  id: string;
  nome: string;
  /** Como está hoje, em poucas palavras: dá para achar sem abrir. */
  resumo?: string;
  /** Título que abre um grupo antes deste item. */
  grupo?: string;
  /** Aviso no canto: mudança não salva, por exemplo. */
  marca?: string;
}

export function MenuRegras({
  itens,
  atual,
  aoEscolher,
}: { itens: ItemMenu[]; atual: string; aoEscolher: (id: string) => void }) {
  const menu = useRef<HTMLDivElement>(null);
  // no celular o menu é uma linha que rola: deixa o tópico aberto à vista
  useEffect(() => {
    const m = menu.current;
    const b = m?.querySelector<HTMLElement>(`[data-topico="${atual}"]`);
    if (m && b) m.scrollLeft = b.offsetLeft - m.offsetLeft - 16;
  }, [atual]);
  return (
    <div ref={menu} className="cartao regras-topicos" role="group" aria-label="Tópicos">
      {itens.map((t) => (
        <Fragment key={t.id}>
          {t.grupo && <span className="regras-grupo">{t.grupo}</span>}
          <button
            type="button"
            data-topico={t.id}
            aria-pressed={t.id === atual}
            onClick={() => aoEscolher(t.id)}
          >
            <span>
              {t.nome}
              {t.resumo && <em>{t.resumo}</em>}
            </span>
            {t.marca && <small>{t.marca}</small>}
          </button>
        </Fragment>
      ))}
    </div>
  );
}

/** Cartão da página inicial de Regras: o que é, como está hoje e o botão para mexer. */
export function CartaoResumo({
  titulo,
  sobre,
  linhas,
  acao = 'Ver e ajustar',
  aoAbrir,
}: { titulo: string; sobre: string; linhas: [string, ReactNode][]; acao?: string; aoAbrir: () => void }) {
  return (
    <section className="cartao resumo-regra">
      <div>
        <h2>{titulo}</h2>
        <p className="suave">{sobre}</p>
      </div>
      <dl>
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo}>
            <dt>{rotulo}</dt>
            <dd>{valor}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="botao" aria-label={`${acao}: ${titulo}`} onClick={aoAbrir}>
        {acao}
      </button>
    </section>
  );
}

export function CabecalhoTopico({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div>
      <h2 style={{ fontSize: 20 }}>{titulo}</h2>
      <p className="suave" style={{ margin: '4px 0 0', maxWidth: 720 }}>
        {children}
      </p>
    </div>
  );
}
