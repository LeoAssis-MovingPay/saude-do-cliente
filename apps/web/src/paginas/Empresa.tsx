import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useEmpresa } from '../api/consultas';
import { useAdmin } from '../api/conta';
import type { UsuarioLista } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { BadgeFaixa, Tendencia } from '../componentes/Faixa';
import { GraficoSaude } from '../componentes/GraficoSaude';
import { PorQue } from '../componentes/PorQue';
import { SecaoTpv } from '../componentes/SecaoTpv';
import { FormEmpresa } from '../componentes/cadastro/FormEmpresa';
import { FormUsuario } from '../componentes/cadastro/FormUsuario';
import { estiloGravidade, nomeGravidade } from '../componentes/gravidade';
import { ListaTickets } from '../componentes/tickets/Tickets';
import { SeloPrioridade, reais } from '../componentes/tpv';

export function Empresa() {
  const admin = useAdmin();
  const { id = '' } = useParams();
  const [dias, setDias] = useState(84);
  const [aba, setAba] = useState<'usuarios' | 'atritos' | 'tickets'>('usuarios');
  const [busca, setBusca] = useState('');
  const [editandoEmpresa, setEditandoEmpresa] = useState(false);
  const [usuarioAberto, setUsuarioAberto] = useState<UsuarioLista | 'novo' | null>(null);
  const navegar = useNavigate();
  const { data, isLoading, error } = useEmpresa(id, dias);
  if (isLoading) return <Carregando />;
  if (error || !data) return <Falha erro={error} />;

  const { empresa, saude } = data;
  const usuarios = data.usuarios.filter((u) => u.nome.toLowerCase().includes(busca.toLowerCase()));

  return (
    <>
      <nav className="suave">
        <Link to="/empresas">Empresas</Link> / {empresa.nome}
      </nav>
      <header className="cartao linha entre">
        <div>
          <h1>{empresa.nome}</h1>
          <span className="suave">Responsável: {empresa.responsavel ?? '—'}</span>
          {data.tpv?.nivel && (
            <div style={{ marginTop: 6 }}>
              <span className="selo-tipo" style={{ background: '#ede9fe', color: '#5b21b6' }}>
                TPV nível {data.tpv.nivel.letra} · {data.tpv.nivel.nome}
                {data.tpv.atual != null ? ` · ${reais(data.tpv.atual)}/mês` : ''}
              </span>
            </div>
          )}
        </div>
        <div className="linha" style={{ gap: 20 }}>
          {saude && (
            <div className="linha" style={{ alignItems: 'baseline' }}>
              <span style={{ fontSize: 48, fontWeight: 700 }}>{saude.score ?? '—'}</span>
              <BadgeFaixa faixa={saude.faixa} />
              {saude.score !== null && <Tendencia valor={saude.tendencia_7d} />}
            </div>
          )}
          {data.tpv && <SeloPrioridade tpv={data.tpv} grande />}
          {admin && (
            <button type="button" className="botao" onClick={() => setEditandoEmpresa(true)}>
              Editar empresa
            </button>
          )}
        </div>
      </header>

      {editandoEmpresa && (
        <FormEmpresa
          empresa={empresa}
          aoFechar={() => setEditandoEmpresa(false)}
          aoExcluir={() => navegar('/empresas')}
        />
      )}
      {usuarioAberto && (
        <FormUsuario
          usuario={usuarioAberto === 'novo' ? undefined : usuarioAberto}
          empresaId={empresa.id}
          aoFechar={() => setUsuarioAberto(null)}
        />
      )}

      {data.tpv && <SecaoTpv tpv={data.tpv} score={saude?.score ?? null} />}

      <section className="grade" style={{ ['--min' as string]: '380px' }}>
        <GraficoSaude pontos={data.historico} dias={dias} aoMudar={setDias} />
        {saude ? <PorQue saude={saude} /> : <div className="cartao suave">Score ainda não calculado.</div>}
      </section>

      <section className="cartao" style={{ padding: 0 }}>
        <div className="abas" role="tablist" style={{ padding: '0 16px' }}>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'usuarios'}
            onClick={() => setAba('usuarios')}
          >
            Usuários ({data.usuarios.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'atritos'}
            onClick={() => setAba('atritos')}
          >
            Atritos ({data.atritos.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'tickets'}
            onClick={() => setAba('tickets')}
          >
            Tickets (Jira)
          </button>
        </div>
        {aba === 'tickets' && (
          <div style={{ padding: 16, background: 'var(--fundo)' }}>
            <ListaTickets empresaId={id} />
          </div>
        )}
        {aba === 'usuarios' && (
          <div>
            <div className="linha entre" style={{ padding: 16 }}>
              <input
                className="campo"
                type="search"
                aria-label="Pesquisar usuário"
                placeholder="Pesquisar usuário"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
              <button
                type="button"
                className="botao primario"
                hidden={!admin}
                onClick={() => setUsuarioAberto('novo')}
              >
                Novo usuário
              </button>
            </div>
            <div className="rolagem">
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Usuário</th>
                    <th>Área</th>
                    <th>Saúde</th>
                    <th>Tendência</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {usuarios.map((u) => (
                    <tr key={u.id} className="clicavel">
                      <td>
                        <Link to={`/usuarios/${u.id}`} style={{ fontWeight: 600, color: 'inherit' }}>
                          {u.nome}
                        </Link>
                        <div className="suave" style={{ fontSize: 12 }}>
                          {u.telefone}
                        </div>
                      </td>
                      <td>{u.area ?? '—'}</td>
                      <td>
                        <span className="linha" style={{ gap: 8 }}>
                          <strong>{u.score ?? '—'}</strong>
                          <BadgeFaixa faixa={u.faixa} />
                        </span>
                      </td>
                      <td>{u.score !== null && <Tendencia valor={u.tendencia_7d} />}</td>
                      <td>
                        <button
                          type="button"
                          className="botao"
                          hidden={!admin}
                          onClick={() => setUsuarioAberto(u)}
                        >
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {aba === 'atritos' && (
          <div style={{ padding: '8px 24px 16px' }}>
            <div className="linha entre" style={{ padding: '8px 0' }}>
              <span className="suave">
                Atritos pesam no score até serem resolvidos ou perderem o peso com o tempo.
              </span>
              {admin && (
                <Link className="botao primario" to={`/lancar?empresa=${id}`}>
                  Registrar atrito
                </Link>
              )}
            </div>
            {data.atritos.length === 0 && <p className="suave">Nenhum atrito registrado.</p>}
            {data.atritos.map((a) => (
              <div
                key={a.id}
                className="linha entre"
                style={{ padding: '14px 0', borderBottom: '1px solid #f2f4f7', alignItems: 'flex-start' }}
              >
                <div>
                  <strong>{a.titulo}</strong>
                  {a.descricao && <div style={{ fontSize: 13 }}>{a.descricao}</div>}
                  <div className="suave" style={{ fontSize: 12 }}>
                    {new Date(a.ocorrido_em).toLocaleDateString('pt-BR')} ·{' '}
                    {a.origem === 'grok' ? 'sugerido pelo Grok' : 'manual'} · {a.criado_por}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={estiloGravidade(a.gravidade)}>{nomeGravidade(a.gravidade)}</span>
                  <div className="suave" style={{ fontSize: 12, marginTop: 6 }}>
                    {a.resolvido_em ? 'Resolvido' : 'Em aberto'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
