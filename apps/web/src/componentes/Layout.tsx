import type { ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useVisaoGeral } from '../api/consultas';
import { Icone, type NomeIcone } from './Icone';

function Item({
  para,
  icone,
  fim,
  children,
}: { para: string; icone: NomeIcone; fim?: boolean; children: ReactNode }) {
  return (
    <NavLink to={para} end={fim} className={({ isActive }) => (isActive ? 'ativo' : '')}>
      <Icone nome={icone} />
      {children}
    </NavLink>
  );
}

function quando(iso: string | undefined) {
  if (!iso) return 'ainda não chegou';
  const d = new Date(iso);
  const hoje = new Date().toDateString() === d.toDateString();
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return hoje
    ? `hoje ${hora}`
    : `${d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })} ${hora}`;
}

export function Layout() {
  const { data } = useVisaoGeral();
  return (
    <div className="app">
      <nav className="nav" aria-label="Menu principal">
        <div className="nav-marca">
          <div className="nav-logo">SC</div>
          <div>
            <div style={{ fontWeight: 600, color: '#fff' }}>Saúde dos Clientes</div>
            <div style={{ fontSize: 12, color: '#98a2b3' }}>Suporte · MovingPay</div>
          </div>
        </div>
        <span className="nav-secao">Monitoramento</span>
        <Item para="/" icone="inicio" fim>
          Visão geral
        </Item>
        <Item para="/empresas" icone="empresas">
          Empresas
        </Item>
        <Item para="/usuarios" icone="usuarios">
          Usuários
        </Item>
        <Item para="/tickets" icone="ticket">
          Tickets
        </Item>
        <span className="nav-secao">Entrada de dados</span>
        <Item para="/sugestoes" icone="grok">
          Sugestões do Grok
          {!!data?.sugestoes_pendentes && <span className="contador">{data.sugestoes_pendentes}</span>}
        </Item>
        <Item para="/lancar" icone="lancar">
          Lançar manualmente
        </Item>
        <Item para="/entrada" icone="entrada">
          Entrada de clientes
          {!!data?.pendencias_entrada && <span className="contador">{data.pendencias_entrada}</span>}
        </Item>
        <Item para="/cadastro" icone="cadastro">
          Cadastro
        </Item>
        <span className="nav-secao">Administração</span>
        <Item para="/tpv" icone="tpv">
          Níveis de TPV
        </Item>
        <span className="nav-secao">Ajuda</span>
        <Item para="/sobre" icone="ajuda">
          Como o score funciona
        </Item>
        <div className="nav-rodape">
          WhatsApp (Grok): {quando(data?.ultimo_lote?.whatsapp)}
          <br />
          Jira (Grok): {quando(data?.ultimo_lote?.jira)}
        </div>
      </nav>
      <main className="conteudo">
        <Outlet />
      </main>
    </div>
  );
}
