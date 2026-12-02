import { useState } from 'react';
import { type Eu, useConfigLogin, useEsqueci, useLogin, useSair, useTrocarSenha } from '../api/conta';
import { mensagemErro } from './cadastro/comum';

export function Marca() {
  return (
    <div className="linha" style={{ gap: 12 }}>
      <div className="nav-logo">SC</div>
      <div>
        <div style={{ fontWeight: 700, fontSize: 18 }}>Saúde dos Clientes</div>
        <div className="suave" style={{ fontSize: 13 }}>
          Suporte · MovingPay
        </div>
      </div>
    </div>
  );
}

/** Entrada do painel: e-mail e senha da conta interna. */
export function Login() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [esqueci, setEsqueci] = useState(false);
  const entrar = useLogin();
  if (esqueci) return <EsqueciSenha emailInicial={email} aoVoltar={() => setEsqueci(false)} />;
  return (
    <div className="tela-login">
      <form
        className="cartao"
        onSubmit={(e) => {
          e.preventDefault();
          entrar.mutate({ email: email.trim(), senha });
        }}
      >
        <Marca />
        <h1 style={{ fontSize: 22, margin: '8px 0 0' }}>Entrar</h1>
        <label className="rotulo-campo">
          E-mail
          <input
            className="campo"
            type="email"
            autoComplete="username"
            required
            placeholder="voce@movingpay.com.br"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="rotulo-campo">
          Senha
          <input
            className="campo"
            type="password"
            autoComplete="current-password"
            required
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </label>
        {entrar.error && (
          <p className="erro" role="alert" style={{ margin: 0 }}>
            {mensagemErro(entrar.error)}
          </p>
        )}
        <button
          type="submit"
          className="botao primario"
          disabled={entrar.isPending}
          style={{ justifyContent: 'center' }}
        >
          {entrar.isPending ? 'Entrando…' : 'Entrar'}
        </button>
        <button type="button" className="botao-link-claro" onClick={() => setEsqueci(true)}>
          Esqueci minha senha
        </button>
        <span className="suave" style={{ fontSize: 12 }}>
          Sem acesso? Peça a um administrador do painel.
        </span>
      </form>
    </div>
  );
}

/** Primeiro acesso ou senha redefinida pelo admin: troca obrigatória antes de usar o painel. */
export function TrocarSenhaObrigatoria({ eu }: { eu: Eu }) {
  const [d, setD] = useState({ atual: '', nova: '', confirma: '' });
  const trocar = useTrocarSenha();
  const sair = useSair();
  const diferente = d.confirma.length > 0 && d.nova !== d.confirma;
  return (
    <div className="tela-login">
      <form
        className="cartao"
        onSubmit={(e) => {
          e.preventDefault();
          if (d.nova === d.confirma) trocar.mutate({ atual: d.atual, nova: d.nova });
        }}
      >
        <Marca />
        <div>
          <h1 style={{ fontSize: 22, margin: '8px 0 4px' }}>Crie sua senha</h1>
          <span className="suave" style={{ fontSize: 13 }}>
            Olá, {eu.nome}. Você entrou com uma senha provisória; escolha a sua para continuar.
          </span>
        </div>
        <label className="rotulo-campo">
          Senha provisória
          <input
            className="campo"
            type="password"
            autoComplete="current-password"
            required
            value={d.atual}
            onChange={(e) => setD({ ...d, atual: e.target.value })}
          />
        </label>
        <label className="rotulo-campo">
          Nova senha (mínimo 8 caracteres)
          <input
            className="campo"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={d.nova}
            onChange={(e) => setD({ ...d, nova: e.target.value })}
          />
        </label>
        <label className="rotulo-campo">
          Repita a nova senha
          <input
            className="campo"
            type="password"
            autoComplete="new-password"
            required
            value={d.confirma}
            onChange={(e) => setD({ ...d, confirma: e.target.value })}
          />
        </label>
        {diferente && (
          <p className="erro" style={{ margin: 0 }}>
            As senhas não são iguais.
          </p>
        )}
        {trocar.error && (
          <p className="erro" role="alert" style={{ margin: 0 }}>
            {mensagemErro(trocar.error)}
          </p>
        )}
        <button
          type="submit"
          className="botao primario"
          disabled={trocar.isPending || diferente}
          style={{ justifyContent: 'center' }}
        >
          Salvar senha e entrar
        </button>
        <button
          type="button"
          className="botao"
          onClick={() => sair.mutate()}
          style={{ justifyContent: 'center' }}
        >
          Sair
        </button>
      </form>
    </div>
  );
}

/** Esqueci minha senha: manda o link por e-mail (a resposta é a mesma exista a conta ou não). */
function EsqueciSenha({ emailInicial, aoVoltar }: { emailInicial: string; aoVoltar: () => void }) {
  const [email, setEmail] = useState(emailInicial);
  const config = useConfigLogin();
  const pedir = useEsqueci();
  const semEmail = config.data && !config.data.email;
  return (
    <div className="tela-login">
      <form
        className="cartao"
        onSubmit={(e) => {
          e.preventDefault();
          pedir.mutate(email.trim());
        }}
      >
        <Marca />
        <h1 style={{ fontSize: 22, margin: '8px 0 0' }}>Esqueci minha senha</h1>
        {semEmail ? (
          <p className="suave" style={{ margin: 0 }}>
            O envio de e-mail ainda não está configurado. Peça a um administrador do painel uma senha nova.
          </p>
        ) : pedir.isSuccess ? (
          <p style={{ margin: 0, lineHeight: 1.6 }}>
            Se existir uma conta com <strong>{email.trim()}</strong>, enviamos um link para escolher uma senha
            nova. Ele vale 1 hora. Confira também o spam.
          </p>
        ) : (
          <>
            <span className="suave" style={{ fontSize: 13 }}>
              Informe o e-mail da conta. Enviamos um link para você escolher uma senha nova.
            </span>
            <label className="rotulo-campo">
              E-mail
              <input
                className="campo"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            {pedir.error && (
              <p className="erro" role="alert" style={{ margin: 0 }}>
                {mensagemErro(pedir.error)}
              </p>
            )}
            <button
              type="submit"
              className="botao primario"
              disabled={pedir.isPending}
              style={{ justifyContent: 'center' }}
            >
              Enviar link
            </button>
          </>
        )}
        <button type="button" className="botao" onClick={aoVoltar} style={{ justifyContent: 'center' }}>
          Voltar para o login
        </button>
      </form>
    </div>
  );
}
