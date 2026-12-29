import { useState } from 'react';
import { reduzirFoto, useAtualizarEu, useEu, useSair, useTrocarSenha } from '../api/conta';
import { Avatar } from '../componentes/Avatar';
import { Carregando } from '../componentes/Estado';
import { mensagemErro } from './cadastro/comum';

/** Minha conta: nome, foto e senha. */
export function MinhaConta() {
  const { data: eu } = useEu();
  const atualizar = useAtualizarEu();
  const trocar = useTrocarSenha();
  const sair = useSair();
  const [nome, setNome] = useState(eu?.nome ?? '');
  const [s, setS] = useState({ atual: '', nova: '', confirma: '' });
  const [erroFoto, setErroFoto] = useState<string | null>(null);
  if (!eu) return <Carregando />;
  const porToken = eu.via === 'token';

  return (
    <>
      <header>
        <h1>Minha conta</h1>
      </header>
      {porToken && (
        <p className="cartao suave">
          Você está usando o painel pelo token de desenvolvimento ({eu.nome}), sem conta. Entre com e-mail e
          senha para editar a conta.
        </p>
      )}
      {!porToken && (
        <section className="grade" style={{ ['--min' as string]: '360px' }}>
          <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h2 style={{ margin: 0 }}>Perfil</h2>
            <div className="linha" style={{ gap: 16 }}>
              <Avatar nome={eu.nome} foto={eu.foto} tamanho={72} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label className="botao" style={{ cursor: 'pointer' }}>
                  Trocar foto
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setErroFoto(null);
                      try {
                        atualizar.mutate({ foto: await reduzirFoto(f) });
                      } catch {
                        setErroFoto('Não consegui ler essa imagem.');
                      }
                    }}
                  />
                </label>
                {eu.foto && (
                  <button type="button" className="botao" onClick={() => atualizar.mutate({ foto: null })}>
                    Tirar foto
                  </button>
                )}
              </div>
            </div>
            {erroFoto && <span className="erro">{erroFoto}</span>}
            <div className="suave" style={{ fontSize: 13 }}>
              {eu.email} ·{' '}
              <span className={`selo-papel ${eu.papel}`}>
                {eu.papel === 'admin' ? 'Admin' : 'Visualização'}
              </span>
            </div>
            <form
              className="linha"
              style={{ alignItems: 'flex-end' }}
              onSubmit={(e) => {
                e.preventDefault();
                atualizar.mutate({ nome: nome.trim() });
              }}
            >
              <label className="rotulo-campo" style={{ flex: '1 1 220px' }}>
                Nome
                <input
                  className="campo"
                  required
                  minLength={2}
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                />
              </label>
              <button type="submit" className="botao primario" disabled={atualizar.isPending}>
                Salvar
              </button>
            </form>
            {atualizar.error && <span className="erro">{mensagemErro(atualizar.error)}</span>}
            {atualizar.isSuccess && (
              <span style={{ color: 'var(--verde-texto)', fontWeight: 600 }}>Salvo.</span>
            )}
          </article>

          <form
            className="cartao"
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (s.nova !== s.confirma) return;
              trocar.mutate(
                { atual: s.atual, nova: s.nova },
                { onSuccess: () => setS({ atual: '', nova: '', confirma: '' }) },
              );
            }}
          >
            <h2 style={{ margin: 0 }}>Senha</h2>
            <label className="rotulo-campo">
              Senha atual
              <input
                className="campo"
                type="password"
                autoComplete="current-password"
                required
                value={s.atual}
                onChange={(e) => setS({ ...s, atual: e.target.value })}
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
                value={s.nova}
                onChange={(e) => setS({ ...s, nova: e.target.value })}
              />
            </label>
            <label className="rotulo-campo">
              Repita a nova senha
              <input
                className="campo"
                type="password"
                autoComplete="new-password"
                required
                value={s.confirma}
                onChange={(e) => setS({ ...s, confirma: e.target.value })}
              />
            </label>
            {s.confirma && s.nova !== s.confirma && <span className="erro">As senhas não são iguais.</span>}
            <div className="linha">
              <button type="submit" className="botao primario" disabled={trocar.isPending}>
                Trocar senha
              </button>
              {trocar.error && <span className="erro">{mensagemErro(trocar.error)}</span>}
              {trocar.isSuccess && (
                <span style={{ color: 'var(--verde-texto)', fontWeight: 600 }}>
                  Senha trocada. Outros navegadores foram desconectados.
                </span>
              )}
            </div>
          </form>
        </section>
      )}
      <div>
        <button type="button" className="botao perigo" onClick={() => sair.mutate()}>
          Sair do painel
        </button>
      </div>
    </>
  );
}
