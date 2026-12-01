import { NavLink, Outlet } from 'react-router-dom';
import { useVisaoGeral } from '../api/consultas';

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
        <NavLink to="/" end className={({ isActive }) => (isActive ? 'ativo' : '')}>
          Visão geral
        </NavLink>
        <NavLink to="/empresas" className={({ isActive }) => (isActive ? 'ativo' : '')}>
          Empresas
        </NavLink>
        <NavLink to="/usuarios" className={({ isActive }) => (isActive ? 'ativo' : '')}>
          Usuários
        </NavLink>
        <span className="nav-secao">Entrada de dados</span>
        <NavLink to="/sugestoes" className={({ isActive }) => (isActive ? 'ativo' : '')}>
          Sugestões do Grok
          {!!data?.sugestoes_pendentes && <span className="contador">{data.sugestoes_pendentes}</span>}
        </NavLink>
        <NavLink to="/entrada" className={({ isActive }) => (isActive ? 'ativo' : '')}>
          Entrada de clientes
          {!!data?.pendencias_entrada && <span className="contador">{data.pendencias_entrada}</span>}
        </NavLink>
        <NavLink to="/cadastro" className={({ isActive }) => (isActive ? 'ativo' : '')}>
          Cadastro
        </NavLink>
        <span className="nav-secao">Ajuda</span>
        <NavLink to="/sobre" className={({ isActive }) => (isActive ? 'ativo' : '')}>
          Como o score funciona
        </NavLink>
      </nav>
      <main className="conteudo">
        <Outlet />
      </main>
    </div>
  );
}
