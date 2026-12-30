import { useState } from 'react';
import { ErroApi } from '../api/cliente';
import {
  type Conta,
  type Papel,
  reduzirFoto,
  useAtualizarConta,
  useConfigLogin,
  useContas,
  useCriarConta,
  useEncerrarSessoes,
  useEu,
  useRedefinirSenha,
  useReenviarConvite,
} from '../api/conta';
import { Avatar } from '../componentes/Avatar';
import { Carregando, Falha } from '../componentes/Estado';
import { Modal } from '../componentes/cadastro/Modal';
import { mensagemErro } from './cadastro/comum';

type ResultadoEnvio = {
  email: string;
  senha: string | null;
  enviado: 'convite' | 'reenvio' | 'redefinir' | null;
  aviso?: string;
};

/** Conta nova: criada e nunca entrou (ainda não criou a senha pelo convite). */
const pendente = (c: Conta) => c.ativo && !c.ultimo_login_em;

const quando = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

/** Gerência (admin): quem acessa o painel, com que papel, e as ações sobre cada conta. */
export function Gerencia() {
  const { data, isLoading, error } = useContas();
  const { data: eu } = useEu();
  const [busca, setBusca] = useState('');
  const [nova, setNova] = useState(false);
  const [reenviando, setReenviando] = useState<Conta | null>(null);
  const [editando, setEditando] = useState<Conta | null>(null);
  // resultado de criar conta / nova senha: link enviado por e-mail, ou senha provisória (sem e-mail ou se falhou)
  const [senha, setSenha] = useState<ResultadoEnvio | null>(null);
  const config = useConfigLogin();
  const comEmail = !!config.data?.email;
  const redefinir = useRedefinirSenha();
  const convite = useReenviarConvite();
  const encerrar = useEncerrarSessoes();
  const atualizar = useAtualizarConta();

  if (isLoading) return <Carregando />;
  if (error || !data) return <Falha erro={error} />;
  const lista = data.filter((c) => `${c.nome} ${c.email}`.toLowerCase().includes(busca.toLowerCase()));
  const admins = data.filter((c) => c.papel === 'admin' && c.ativo).length;

  return (
    <>
      <header className="linha entre" style={{ alignItems: 'flex-end' }}>
        <div>
          <span className="suave" style={{ fontSize: 13 }}>
            {data.filter((c) => c.ativo).length} contas ativas · {admins} admin{admins === 1 ? '' : 's'}
          </span>
          <h1>Contas do painel</h1>
          <p className="suave" style={{ margin: '4px 0 0', maxWidth: 760 }}>
            Contas internas da MovingPay. <strong>Visualização</strong> vê tudo e não altera nada;{' '}
            <strong>Admin</strong> altera dados (cadastro, lançamentos, sugestões, níveis de TPV) e gerencia
            estas contas.
          </p>
        </div>
        <button type="button" className="botao primario" onClick={() => setNova(true)}>
          Nova conta
        </button>
      </header>

      <section className="cartao" style={{ padding: 0 }}>
        <div style={{ padding: '16px 24px' }}>
          <input
            className="campo"
            type="search"
            aria-label="Pesquisar conta"
            placeholder="Pesquisar por nome ou e-mail"
            style={{ width: 'min(380px, 100%)' }}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="tabela" style={{ minWidth: 900 }}>
            <thead>
              <tr>
                <th>Conta</th>
                <th>Papel</th>
                <th>Situação</th>
                <th>Último acesso</th>
                <th>Criada por</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id} style={{ opacity: c.ativo ? 1 : 0.55 }}>
                  <td>
                    <span className="linha" style={{ gap: 10, flexWrap: 'nowrap' }}>
                      <Avatar nome={c.nome} foto={c.foto} tamanho={34} />
                      <span>
                        <strong style={{ fontWeight: 600 }}>{c.nome}</strong>
                        {c.id === eu?.id && <span className="suave"> (você)</span>}
                        <div className="suave" style={{ fontSize: 12 }}>
                          {c.email}
                        </div>
                      </span>
                    </span>
                  </td>
                  <td>
                    <span className={`selo-papel ${c.papel}`}>
                      {c.papel === 'admin' ? 'Admin' : 'Visualização'}
                    </span>
                  </td>
                  <td style={{ fontSize: 13 }}>
                    {!c.ativo ? (
                      'Desativada'
                    ) : pendente(c) ? (
                      <span
                        className="selo-pendente"
                        title="Conta criada; a pessoa ainda não criou a senha nem entrou"
                      >
                        Convite pendente
                      </span>
                    ) : c.trocar_senha ? (
                      'Aguardando troca de senha'
                    ) : (
                      'Ativa'
                    )}
                    {!!c.sessoes_ativas && (
                      <div className="suave" style={{ fontSize: 12 }}>
                        {c.sessoes_ativas} sessão{c.sessoes_ativas > 1 ? 'ões' : ''} aberta
                        {c.sessoes_ativas > 1 ? 's' : ''}
                      </div>
                    )}
                  </td>
                  <td style={{ fontSize: 13 }}>{quando(c.ultimo_login_em)}</td>
                  <td style={{ fontSize: 13 }}>{c.criado_por ?? '—'}</td>
                  <td>
                    <span
                      className="linha"
                      style={{ gap: 6, justifyContent: 'flex-end', flexWrap: 'nowrap' }}
                    >
                      <button type="button" className="botao" onClick={() => setEditando(c)}>
                        Editar
                      </button>
                      {c.ativo && pendente(c) ? (
                        <button
                          type="button"
                          className="botao"
                          disabled={convite.isPending}
                          title="Manda um link novo para criar a senha (o anterior deixa de valer)"
                          onClick={() =>
                            comEmail
                              ? setReenviando(c)
                              : convite.mutate(
                                  { id: c.id },
                                  {
                                    onSuccess: (r) =>
                                      setSenha({
                                        email: c.email,
                                        senha: r.senha_provisoria,
                                        enviado: r.email_enviado ? 'reenvio' : null,
                                        aviso: r.aviso,
                                      }),
                                  },
                                )
                          }
                        >
                          {comEmail ? 'Reenviar convite' : 'Nova senha'}
                        </button>
                      ) : c.ativo ? (
                        <button
                          type="button"
                          className="botao"
                          disabled={redefinir.isPending}
                          title="Manda um link para a pessoa escolher uma senha nova"
                          onClick={() =>
                            redefinir.mutate(c.id, {
                              onSuccess: (r) =>
                                setSenha({
                                  email: c.email,
                                  senha: r.senha_provisoria,
                                  enviado: r.email_enviado ? 'redefinir' : null,
                                  aviso: r.aviso,
                                }),
                            })
                          }
                        >
                          {comEmail ? 'Enviar troca de senha' : 'Nova senha'}
                        </button>
                      ) : null}
                      {c.id !== eu?.id && (
                        <button
                          type="button"
                          className={c.ativo ? 'botao perigo' : 'botao'}
                          disabled={atualizar.isPending}
                          onClick={() => atualizar.mutate({ id: c.id, ativo: !c.ativo })}
                        >
                          {c.ativo ? 'Desativar' : 'Reativar'}
                        </button>
                      )}
                      {!!c.sessoes_ativas && c.id !== eu?.id && (
                        <button type="button" className="botao" onClick={() => encerrar.mutate(c.id)}>
                          Desconectar
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(atualizar.error || redefinir.error || convite.error) && (
          <p className="erro" style={{ padding: '0 24px 16px' }}>
            {mensagemErro(atualizar.error || redefinir.error || convite.error)}
          </p>
        )}
      </section>

      {nova && (
        <FormConta
          aoFechar={() => setNova(false)}
          aoEnviar={(r) => {
            setNova(false);
            setSenha(r);
          }}
          aoCriar={(r) => {
            setNova(false);
            setSenha({
              email: r.conta.email,
              senha: r.senha_provisoria,
              enviado: r.convite_enviado ? 'convite' : null,
              aviso: r.aviso,
            });
          }}
        />
      )}
      {reenviando && (
        <ReenviarConvite
          conta={reenviando}
          aoFechar={() => setReenviando(null)}
          aoEnviar={(r) => {
            setReenviando(null);
            setSenha(r);
          }}
        />
      )}
      {editando && <FormConta conta={editando} aoFechar={() => setEditando(null)} />}
      {senha?.enviado && (
        <Modal
          titulo={
            senha.enviado === 'convite'
              ? 'Convite enviado'
              : senha.enviado === 'reenvio'
                ? 'Convite reenviado'
                : 'Troca de senha enviada'
          }
          aoFechar={() => setSenha(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, lineHeight: 1.6 }}>
              {senha.enviado === 'convite' ? (
                <>
                  Mandamos para <strong>{senha.email}</strong> um e-mail com o link para criar a senha. O link
                  vale 7 dias.
                </>
              ) : senha.enviado === 'reenvio' ? (
                <>
                  Mandamos um convite novo para <strong>{senha.email}</strong>. O link vale 7 dias; os
                  convites anteriores deixaram de valer.
                </>
              ) : (
                <>
                  Mandamos para <strong>{senha.email}</strong> um link para escolher uma senha nova (vale 24
                  horas). Até usar o link, a senha atual continua valendo.
                </>
              )}
            </p>
            <div className="linha">
              <button type="button" className="botao primario" onClick={() => setSenha(null)}>
                Pronto
              </button>
            </div>
          </div>
        </Modal>
      )}
      {senha?.senha && (
        <Modal titulo="Senha provisória" aoFechar={() => setSenha(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0 }}>
              Passe esta senha para <strong>{senha.email}</strong>. Ela aparece só agora; no primeiro acesso a
              pessoa escolhe a própria senha.
            </p>
            {senha.aviso && (
              <p className="erro" style={{ margin: 0 }}>
                {senha.aviso}
              </p>
            )}
            <div className="senha-gerada">{senha.senha}</div>
            <div className="linha">
              <button
                type="button"
                className="botao"
                onClick={() => void navigator.clipboard?.writeText(senha.senha ?? '')}
              >
                Copiar
              </button>
              <button type="button" className="botao primario" onClick={() => setSenha(null)}>
                Pronto
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

/** O texto padrão do convite não muda: isto entra acima dele. */
function MensagemConvite({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  return (
    <label className="rotulo-campo">
      Sua mensagem (opcional)
      <textarea
        className="campo"
        rows={5}
        maxLength={1000}
        placeholder={'Bom dia, Ana\n\nSegue o acesso ao painel. Fico no aguardo do seu retorno.'}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
      />
      <span className="suave" style={{ fontSize: 13, fontWeight: 400 }}>
        Aparece no topo do e-mail, antes do texto do convite, com o seu nome. A resposta vai para o seu
        e-mail.
      </span>
    </label>
  );
}

function ReenviarConvite({
  conta,
  aoFechar,
  aoEnviar,
}: { conta: Conta; aoFechar: () => void; aoEnviar: (r: ResultadoEnvio) => void }) {
  const [mensagem, setMensagem] = useState('');
  const convite = useReenviarConvite();
  return (
    <Modal titulo={`Reenviar convite para ${conta.nome}`} aoFechar={aoFechar} largura={560}>
      <form
        style={{ display: 'grid', gap: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          convite.mutate(
            { id: conta.id, mensagem },
            {
              onSuccess: (r) =>
                aoEnviar({
                  email: conta.email,
                  senha: r.senha_provisoria,
                  enviado: r.email_enviado ? 'reenvio' : null,
                  aviso: r.aviso,
                }),
            },
          );
        }}
      >
        <p className="suave" style={{ margin: 0 }}>
          Vai para {conta.email}, com um link novo que vale 7 dias. O link anterior deixa de valer.
        </p>
        <MensagemConvite valor={mensagem} aoMudar={setMensagem} />
        {convite.error ? <p className="erro">{mensagemErro(convite.error)}</p> : null}
        <div className="linha">
          <button type="submit" className="botao primario" disabled={convite.isPending}>
            {convite.isPending ? 'Enviando…' : 'Reenviar convite'}
          </button>
          <button type="button" className="botao" onClick={aoFechar}>
            Cancelar
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FormConta({
  conta,
  aoFechar,
  aoCriar,
  aoEnviar,
}: {
  conta?: Conta;
  aoFechar: () => void;
  aoEnviar?: (r: ResultadoEnvio) => void;
  aoCriar?: (r: {
    conta: Conta;
    senha_provisoria: string | null;
    convite_enviado: boolean;
    aviso?: string;
  }) => void;
}) {
  const [d, setD] = useState({
    nome: conta?.nome ?? '',
    email: conta?.email ?? '',
    papel: (conta?.papel ?? 'usuario') as Papel,
    foto: conta?.foto ?? null,
  });
  const [mensagem, setMensagem] = useState('');
  const criar = useCriarConta();
  const comEmail = !!useConfigLogin().data?.email;
  const atualizar = useAtualizarConta();
  const convite = useReenviarConvite();
  const redefinir = useRedefinirSenha();
  const erro = criar.error || atualizar.error;
  // e-mail já cadastrado: a API diz se a conta é nova (convite) ou já usada (troca de senha)
  const existente =
    criar.error instanceof ErroApi && criar.error.status === 409
      ? (criar.error.corpo as { conta_id?: string; ativo?: boolean; pendente?: boolean })
      : null;
  const enviarParaExistente = () => {
    if (!existente?.conta_id) return;
    const email = d.email.trim();
    const tratar = (tipo: 'reenvio' | 'redefinir') => ({
      onSuccess: (r: { senha_provisoria: string | null; email_enviado: boolean; aviso?: string }) =>
        aoEnviar?.({
          email,
          senha: r.senha_provisoria,
          enviado: r.email_enviado ? tipo : null,
          aviso: r.aviso,
        }),
    });
    if (existente.pendente) convite.mutate({ id: existente.conta_id, mensagem }, tratar('reenvio'));
    else redefinir.mutate(existente.conta_id, tratar('redefinir'));
  };

  return (
    <Modal titulo={conta ? `Editar ${conta.nome}` : 'Nova conta'} aoFechar={aoFechar}>
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (conta) atualizar.mutate({ id: conta.id, ...d }, { onSuccess: aoFechar });
          else
            criar.mutate(
              { ...d, mensagem: comEmail ? mensagem : undefined },
              { onSuccess: (r) => aoCriar?.(r) },
            );
        }}
      >
        <div className="linha" style={{ gap: 14 }}>
          <Avatar nome={d.nome || '?'} foto={d.foto} tamanho={56} />
          <label className="botao" style={{ cursor: 'pointer' }}>
            {d.foto ? 'Trocar foto' : 'Colocar foto'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setD({ ...d, foto: await reduzirFoto(f) });
              }}
            />
          </label>
          {d.foto && (
            <button type="button" className="botao" onClick={() => setD({ ...d, foto: null })}>
              Tirar
            </button>
          )}
          <span className="suave" style={{ fontSize: 12 }}>
            Opcional
          </span>
        </div>
        <label className="rotulo-campo">
          Nome *
          <input
            className="campo"
            required
            minLength={2}
            value={d.nome}
            onChange={(e) => setD({ ...d, nome: e.target.value })}
          />
        </label>
        <label className="rotulo-campo">
          E-mail (@movingpay.com.br) *
          <input
            className="campo"
            type="email"
            required
            value={d.email}
            onChange={(e) => setD({ ...d, email: e.target.value })}
          />
        </label>
        <fieldset className="escolha-gravidade">
          <legend>Papel *</legend>
          <div className="linha" style={{ gap: 8 }}>
            {(
              [
                ['usuario', 'Visualização', 'Vê tudo, não altera nada'],
                ['admin', 'Admin', 'Altera dados e gerencia contas'],
              ] as const
            ).map(([v, r, dica]) => (
              <button
                key={v}
                type="button"
                aria-pressed={d.papel === v}
                title={dica}
                onClick={() => setD({ ...d, papel: v })}
                style={{
                  background:
                    d.papel === v
                      ? v === 'admin'
                        ? 'var(--roxo-fundo)'
                        : 'var(--superficie-3)'
                      : 'var(--superficie)',
                  color: v === 'admin' ? 'var(--roxo-texto)' : 'var(--texto-2)',
                  borderColor:
                    d.papel === v
                      ? v === 'admin'
                        ? 'var(--roxo-texto)'
                        : 'var(--texto-2)'
                      : 'var(--borda-forte)',
                  fontWeight: d.papel === v ? 600 : 400,
                }}
              >
                {r}
              </button>
            ))}
          </div>
          <span className="suave" style={{ fontSize: 13 }}>
            {d.papel === 'admin'
              ? 'Altera dados e gerencia as contas.'
              : 'Vê todas as telas, sem alterar nada.'}
          </span>
        </fieldset>
        {!conta && comEmail && <MensagemConvite valor={mensagem} aoMudar={setMensagem} />}
        {!conta && (
          <span className="suave" style={{ fontSize: 13 }}>
            {comEmail
              ? 'A pessoa recebe um e-mail com o link para criar a própria senha. O link vale 7 dias.'
              : 'O painel gera uma senha provisória e mostra uma vez; no primeiro acesso a pessoa escolhe a dela.'}
          </span>
        )}
        {!!erro && <span className="erro">{mensagemErro(erro)}</span>}
        {existente?.conta_id && existente.ativo && comEmail && (
          <div className="aviso-existente">
            <span>
              {existente.pendente
                ? 'Quer mandar o convite de novo? O link anterior deixa de valer.'
                : 'Quer mandar um e-mail para a pessoa escolher uma senha nova?'}
            </span>
            <button
              type="button"
              className="botao primario"
              disabled={convite.isPending || redefinir.isPending}
              onClick={enviarParaExistente}
            >
              {existente.pendente ? 'Reenviar convite' : 'Enviar troca de senha'}
            </button>
          </div>
        )}
        {!!(convite.error || redefinir.error) && (
          <span className="erro">{mensagemErro(convite.error || redefinir.error)}</span>
        )}
        <div className="linha">
          <button type="submit" className="botao primario" disabled={criar.isPending || atualizar.isPending}>
            {conta ? 'Salvar' : 'Criar conta'}
          </button>
          <button type="button" className="botao" onClick={aoFechar}>
            Cancelar
          </button>
        </div>
      </form>
    </Modal>
  );
}
