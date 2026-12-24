import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { EVENTO_SESSAO, ErroApi } from '../api/cliente';
import { useVisaoGeral } from '../api/consultas';
import { type Eu, useAdmin, useEu, useSair } from '../api/conta';
import { useResumoSuporte } from '../api/suporte';
import { DefinirSenha } from '../paginas/DefinirSenha';
import { Login, TrocarSenhaObrigatoria } from '../paginas/Login';
import { Avatar } from './Avatar';
import { Carregando, Falha } from './Estado';
import { Icone, type NomeIcone } from './Icone';
import { Integracoes } from './Integracoes';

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

/** Porta de entrada: sem sessão mostra o login; com senha provisória, a troca obrigatória. */
export function Layout() {
  const qc = useQueryClient();
  const local = useLocation();
  const eu = useEu();
  useEffect(() => {
    // sessão expirou ou a senha precisa ser trocada: relê quem sou (e cai no login)
    const ao = () => void qc.invalidateQueries({ queryKey: ['eu'] });
    window.addEventListener(EVENTO_SESSAO, ao);
    return () => window.removeEventListener(EVENTO_SESSAO, ao);
  }, [qc]);

  // link do e-mail (convite / nova senha): abre sem login
  if (local.pathname === '/definir-senha') return <DefinirSenha />;
  if (eu.isLoading) return <Carregando />;
  if (eu.error instanceof ErroApi && eu.error.status === 401) return <Login />;
  if (eu.error || !eu.data) return <Falha erro={eu.error} />;
  if (eu.data.trocar_senha) return <TrocarSenhaObrigatoria eu={eu.data} />;
  return <Painel eu={eu.data} />;
}

/**
 * Tela de entrada de dados: o admin usa normal; a conta de visualização vê tudo, com um aviso no topo,
 * e a própria tela esconde os botões que alteram dados (a API recusa a escrita de qualquer forma).
 */
export function LeituraParaVisualizacao({ children }: { children: ReactNode }) {
  const admin = useAdmin();
  if (admin) return <>{children}</>;
  return (
    <>
      <p className="aviso-leitura" role="note">
        Conta de visualização: você vê tudo nesta tela, mas não pode alterar nada.
      </p>
      {children}
    </>
  );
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

/** Saúde (como está cada cliente) ⇄ Suporte (o que o time precisa fazer agora). Mesma base, outra lente. */
function TrocaModo({ suporte }: { suporte: boolean }) {
  return (
    <div className="troca-modo" role="group" aria-label="Modo do painel">
      <Link to="/" aria-current={!suporte ? 'page' : undefined} className={!suporte ? 'ativo' : ''}>
        <Icone nome="pulso" tamanho={16} />
        Saúde
      </Link>
      <Link
        to="/suporte/meu-dia"
        aria-current={suporte ? 'page' : undefined}
        className={suporte ? 'ativo' : ''}
      >
        <Icone nome="suporte" tamanho={16} />
        Suporte
      </Link>
    </div>
  );
}

function MenuSaude({ admin }: { admin: boolean }) {
  const { data } = useVisaoGeral();
  return (
    <>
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
      <Item para="/tpv" icone="tpv">
        TPV
      </Item>
      <Item para="/registradora" icone="registradora">
        Registradora
      </Item>
      <span className="nav-secao">Entrada de dados</span>
      <Item para="/sugestoes" icone="grok">
        Sugestões do Grok
        {!!data?.sugestoes_pendentes && <span className="contador">{data.sugestoes_pendentes}</span>}
      </Item>
      {admin && (
        <Item para="/lancar" icone="lancar">
          Lançar manualmente
        </Item>
      )}
      <Item para="/entrada" icone="entrada">
        Entrada de clientes
        {!!data?.pendencias_entrada && <span className="contador">{data.pendencias_entrada}</span>}
      </Item>
      <Item para="/cadastro" icone="cadastro">
        Cadastro
      </Item>
      {admin && (
        <>
          <span className="nav-secao">Administração</span>
          <Item para="/regras" icone="regras">
            Regras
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
    </>
  );
}

function MenuSuporte() {
  const { data } = useResumoSuporte();
  return (
    <>
      <span className="nav-secao">Trabalho</span>
      <Item para="/suporte/meu-dia" icone="sol">
        Meu dia
        {!!data?.avisos && (
          <span className="contador" title="Avisos não lidos">
            {data.avisos}
          </span>
        )}
      </Item>
      <Item para="/suporte" icone="fila" fim>
        Fila
        {!!data?.sem_dono && (
          <span className="contador" title="Demandas sem dono">
            {data.sem_dono}
          </span>
        )}
      </Item>
      <Item para="/suporte/triagem" icone="triagem">
        Triagem
        {!!data?.triagem && <span className="contador">{data.triagem}</span>}
      </Item>
      <Item para="/suporte/sem-resposta" icone="mensagem">
        Sem resposta
        {!!data?.sem_resposta && <span className="contador">{data.sem_resposta}</span>}
      </Item>
      <Item para="/suporte/massa" icone="massa">
        Em massa
        {!!data?.massa_abertos && <span className="contador contador-risco">{data.massa_abertos}</span>}
      </Item>
      <Item para="/suporte/impedimentos" icone="impedimento">
        Impedimentos
        {!!data?.impedimentos_abertos && (
          <span className="contador contador-risco">{data.impedimentos_abertos}</span>
        )}
      </Item>
      <span className="nav-secao">Configuração</span>
      <Item para="/suporte/regras" icone="regras">
        Regras
      </Item>
    </>
  );
}

function Painel({ eu }: { eu: Eu }) {
  const local = useLocation();
  const suporte = local.pathname === '/suporte' || local.pathname.startsWith('/suporte/');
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
        <TrocaModo suporte={suporte} />
        {suporte ? <MenuSuporte /> : <MenuSaude admin={admin} />}
        <div className="nav-rodape">
          <Integracoes painel={suporte ? 'suporte' : 'saude'} />
        </div>
        <ContaNoMenu eu={eu} />
      </nav>
      <main className="conteudo">
        <Outlet />
      </main>
    </div>
  );
}
