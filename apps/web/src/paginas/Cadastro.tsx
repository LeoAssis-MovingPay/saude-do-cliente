import { useState } from 'react';
import { useAdmin } from '../api/conta';
import { TabEmpresas } from './cadastro/TabEmpresas';
import { TabImportar } from './cadastro/TabImportar';
import { TabUsuarios } from './cadastro/TabUsuarios';

const ABAS = [
  { id: 'empresas', rotulo: 'Empresas', C: TabEmpresas },
  { id: 'usuarios', rotulo: 'Usuários', C: TabUsuarios },
  { id: 'importar', rotulo: 'Importar planilha', C: TabImportar },
] as const;

export function Cadastro() {
  const [aba, setAba] = useState<(typeof ABAS)[number]['id']>('empresas');
  const admin = useAdmin();
  // importar planilha só grava: some para a conta de visualização
  const abas = ABAS.filter((a) => admin || a.id !== 'importar');
  const Atual = abas.find((a) => a.id === aba)?.C ?? TabEmpresas;
  return (
    <>
      <header>
        <h1>Cadastro</h1>
        <p className="suave" style={{ margin: '6px 0 0' }}>
          Empresas, usuários e grupos de WhatsApp. É por aqui que o painel sabe de quem é cada mensagem.
        </p>
      </header>
      <section className="cartao" style={{ padding: 0 }}>
        <div className="abas" role="tablist" style={{ padding: '0 16px' }}>
          {abas.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={aba === a.id}
              onClick={() => setAba(a.id)}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
        <Atual />
      </section>
    </>
  );
}
