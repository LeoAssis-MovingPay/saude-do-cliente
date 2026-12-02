import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDefinirSenha, useLink } from '../api/conta';
import { Carregando } from '../componentes/Estado';
import { Marca } from './Login';
import { mensagemErro } from './cadastro/comum';

/** Página do link do e-mail: criar a senha (convite) ou escolher uma nova (esqueci minha senha). */
export function DefinirSenha() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const link = useLink(token);
  const definir = useDefinirSenha();
  const navegar = useNavigate();
  const [d, setD] = useState({ nova: '', confirma: '' });
  const diferente = d.confirma.length > 0 && d.nova !== d.confirma;

  return (
    <div className="tela-login">
      <div className="cartao">
        <Marca />
        {!token || link.error ? (
          <>
            <h1 style={{ fontSize: 22, margin: '8px 0 0' }}>Link inválido</h1>
            <p className="suave" style={{ margin: 0 }}>
              {link.error ? mensagemErro(link.error) : 'Abra o link exatamente como veio no e-mail.'}
            </p>
            <a className="botao primario" href="/" style={{ justifyContent: 'center' }}>
              Ir para o login
            </a>
          </>
        ) : link.isLoading || !link.data ? (
          <Carregando />
        ) : (
          <form
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (d.nova === d.confirma)
                definir.mutate(
                  { token, senha: d.nova },
                  { onSuccess: () => navegar('/', { replace: true }) },
                );
            }}
          >
            <div>
              <h1 style={{ fontSize: 22, margin: '8px 0 4px' }}>
                {link.data.tipo === 'convite' ? `Bem-vindo, ${link.data.nome.split(' ')[0]}` : 'Nova senha'}
              </h1>
              <span className="suave" style={{ fontSize: 13 }}>
                {link.data.tipo === 'convite' ? 'Crie a senha da sua conta' : 'Escolha a nova senha da conta'}{' '}
                <strong>{link.data.email}</strong>.
              </span>
            </div>
            {/* para o gerenciador de senhas do navegador associar a senha ao e-mail */}
            <input type="email" autoComplete="username" value={link.data.email} readOnly hidden />
            <label className="rotulo-campo">
              Senha (mínimo 8 caracteres)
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
              Repita a senha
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
            {definir.error && (
              <p className="erro" role="alert" style={{ margin: 0 }}>
                {mensagemErro(definir.error)}
              </p>
            )}
            <button
              type="submit"
              className="botao primario"
              disabled={definir.isPending || diferente}
              style={{ justifyContent: 'center' }}
            >
              Salvar senha e entrar
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
