import { useState } from 'react';
import { Icone } from './Icone';

type Tema = 'escuro' | 'claro';

/** O tema já vem aplicado pelo script do `index.html`, antes da primeira pintura. Aqui só troca e guarda. */
export function BolaTema() {
  const [tema, setTema] = useState<Tema>(() =>
    document.documentElement.dataset.tema === 'claro' ? 'claro' : 'escuro',
  );
  const trocar = () => {
    const novo = tema === 'escuro' ? 'claro' : 'escuro';
    document.documentElement.dataset.tema = novo;
    try {
      localStorage.setItem('tema', novo);
    } catch {
      // navegador sem armazenamento: vale só até recarregar
    }
    setTema(novo);
  };
  const nome = tema === 'escuro' ? 'Tema escuro. Mudar para o claro' : 'Tema claro. Mudar para o escuro';
  return (
    <button type="button" className="bola-tema" title={nome} aria-label={nome} onClick={trocar}>
      <Icone nome={tema === 'escuro' ? 'lua' : 'sol'} tamanho={20} />
    </button>
  );
}
