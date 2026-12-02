import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { EVENTO_SESSAO, ErroApi } from '../api/cliente';
import { useVisaoGeral } from '../api/consultas';
import { type Eu, useAdmin, useEu, useSair } from '../api/conta';
import { Login, TrocarSenhaObrigatoria } from '../paginas/Login';
import { Avatar } from './Avatar';
import { Carregando, Falha } from './Estado';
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

/** Porta de entrada: sem sessão mostra o login; com senha provisória, a troca obrigatória. */
export function Layout() {
  const qc = useQueryClient();
  const eu = useEu();
  useEffect(() => {
    // sessão expirou ou a senha precisa ser trocada: relê quem sou (e cai no login)
    const ao = () => void qc.invalidateQueries({ queryKey: ['eu'] });
    window.addEventListener(EVENTO_SESSAO, ao);
    return () => window.removeEventListener(EVENTO_SESSAO, ao);
  }, [qc]);

  if (eu.isLoading) return <Carregando />;
  if (eu.error instanceof ErroApi && eu.error.status === 401) return <Login />;
  if (eu.error || !eu.data) return <Falha erro={eu.error} />;
  if (eu.data.trocar_senha) return <TrocarSenhaObrigatoria eu={eu.data} />;
  return <Painel eu={eu.data} />;
}

/** Tela só para admin: quem é "Visualização" vê o aviso em vez da tela. */
export function SoAdmin({ children }: { children: ReactNode }) {
  const admin = useAdmin();
  if (admin) return <>{children}</>;
  return (
    <section className="cartao" style={{ maxWidth: 560 }}>
      <h1 style={{ fontSize: 20 }}>Sem permissão</h1>
      <p className="suave" style={{ margin: '6px 0 0' }}>
        Sua conta é de visualização: esta tela altera dados e é só para administradores do painel.
      </p>
      <p style={{ margin: '12px 0 0' }}>
        <Link to="/">Voltar para a visão geral</Link>
      </p>
    </section>
  );
}

function ContaNoMenu({ eu }: { eu: Eu }) {
  const sair = useSair();
  return (
    <div className="nav-conta">
      <Avatar nome={eu.nome} foto={eu.foto} tamanho={36} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          style={{
            color: '#fff',
            fontWeight: 600,
            fontSize: 13,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {eu.nome}
        </div>
        <div style={{ fontSize: 12, color: '#98a2b3' }}>
          {eu.papel === 'admin' ? 'Admin' : 'Visualização'}
        </div>
        <div className="linha" style={{ gap: 10, marginTop: 2 }}>
          <Link to="/conta">Minha conta</Link>
          {eu.via === 'sessao' && (
            <button type="button" className="botao-link" onClick={() => sair.mutate()}>
              Sair
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Painel({ eu }: { eu: Eu }) {
  const { data } = useVisaoGeral();
  const admin = eu.papel === 'admin';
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
        {admin && (
          <>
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
            <Item para="/gerencia" icone="usuarios">
              Contas do painel
            </Item>
          </>
        )}
        <span className="nav-secao">Ajuda</span>
        <Item para="/sobre" icone="ajuda">
          Como o score funciona
        </Item>
        <div className="nav-rodape">
          WhatsApp (Grok): {quando(data?.ultimo_lote?.whatsapp)}
          <br />
          Jira (Grok): {quando(data?.ultimo_lote?.jira)}
        </div>
        <ContaNoMenu eu={eu} />
      </nav>
      <main className="conteudo">
        <Outlet />
      </main>
    </div>
  );
}
