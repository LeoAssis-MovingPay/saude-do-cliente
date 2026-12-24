import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useEmpresasCadastro, useUsuariosMonitorados } from '../api/consultas';
import { useAdmin } from '../api/conta';
import type { UsuarioMonitorado } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { BadgeFaixa, Tendencia } from '../componentes/Faixa';
import { FormUsuario } from '../componentes/cadastro/FormUsuario';
import { nomeMotivo } from '../componentes/motivos';

const FAIXAS = [
  { valor: '', rotulo: 'Todas' },
  { valor: 'risco', rotulo: 'Risco' },
  { valor: 'atencao', rotulo: 'Atenção' },
  { valor: 'saudavel', rotulo: 'Saudável' },
  { valor: 'sem_dados', rotulo: 'Sem dados' },
];

/** Todos os usuários com a saúde atual. Mesma lógica da tela Empresas, com paginação (são milhares). */
export function Usuarios() {
  const admin = useAdmin();
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [faixa, setFaixa] = useState('');
  const [empresaId, setEmpresaId] = useState('');
  const [time, setTime] = useState('');
  const [situacao, setSituacao] = useState('ativos');
  const [ordem, setOrdem] = useState('score');
  const [pagina, setPagina] = useState(1);
  const [editando, setEditando] = useState<UsuarioMonitorado | null>(null);

  // espera a pessoa parar de digitar antes de consultar
  useEffect(() => {
    const t = setTimeout(() => {
      setBuscaAplicada(busca);
      setPagina(1);
    }, 350);
    return () => clearTimeout(t);
  }, [busca]);

  const empresas = useEmpresasCadastro('', false);
  const { data, isLoading, error, isFetching } = useUsuariosMonitorados({
    busca: buscaAplicada,
    faixa,
    empresa_id: empresaId,
    time,
    situacao,
    ordem,
    pagina,
  });
  const contagem = (v: string) =>
    v === '' ? Object.values(data?.por_faixa ?? {}).reduce((a, b) => a + b, 0) : (data?.por_faixa[v] ?? 0);
  const paginas = data ? Math.max(1, Math.ceil(data.total / data.limite)) : 1;
  const mudar =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPagina(1);
    };

  return (
    <>
      <header className="linha entre">
        <div>
          <span className="suave">Pessoas das empresas atendidas</span>
          <h1>Usuários</h1>
        </div>
        <span className="suave">{data ? `${data.total.toLocaleString('pt-BR')} usuários` : ''}</span>
      </header>

      <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="linha">
          <input
            className="campo"
            style={{ flex: '1 1 320px' }}
            type="search"
            aria-label="Pesquisar usuário"
            placeholder="Nome, e-mail, telefone ou empresa"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <select
            className="campo"
            aria-label="Empresa"
            value={empresaId}
            onChange={(e) => mudar(setEmpresaId)(e.target.value)}
          >
            <option value="">Todas as empresas</option>
            {empresas.data?.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nome}
              </option>
            ))}
          </select>
          <select
            className="campo"
            aria-label="Time"
            value={time}
            onChange={(e) => mudar(setTime)(e.target.value)}
          >
            <option value="">Todos os times</option>
            {data?.times.map((t) => (
              <option key={t.valor} value={t.valor}>
                {t.nome || 'Sem time informado'} ({t.n.toLocaleString('pt-BR')})
              </option>
            ))}
            {time && !data?.times.some((t) => t.valor === time) && <option value={time}>{time} (0)</option>}
          </select>
          <select
            className="campo"
            aria-label="Situação"
            value={situacao}
            onChange={(e) => mudar(setSituacao)(e.target.value)}
          >
            <option value="ativos">Ativos</option>
            <option value="inativos">Inativos</option>
            <option value="todos">Ativos e inativos</option>
          </select>
          <select
            className="campo"
            aria-label="Ordenar"
            value={ordem}
            onChange={(e) => mudar(setOrdem)(e.target.value)}
          >
            <option value="score">Menor score primeiro</option>
            <option value="queda">Maior queda na semana</option>
            <option value="nome">Nome (A–Z)</option>
            <option value="empresa">Empresa (A–Z)</option>
            <option value="time">Time (A–Z)</option>
          </select>
        </div>
        <div className="segmentado" role="group" aria-label="Filtrar por faixa">
          {FAIXAS.map((f) => (
            <button
              key={f.valor}
              type="button"
              aria-pressed={faixa === f.valor}
              onClick={() => mudar(setFaixa)(f.valor)}
            >
              {f.rotulo}{' '}
              {data ? <span className="suave">({contagem(f.valor).toLocaleString('pt-BR')})</span> : null}
            </button>
          ))}
        </div>
      </section>

      {!!data && data.times.length > 1 && (
        <section className="cartao" style={{ display: 'grid', gap: 12 }}>
          <div>
            <h2>Saúde por time</h2>
            <span className="suave" style={{ fontSize: 13 }}>
              Média de quem tem saúde calculada, nos filtros acima. Clique para ver só o time.
            </span>
          </div>
          <div className="times-usuarios">
            {data.times.slice(0, 12).map((t) => (
              <button
                key={t.valor}
                type="button"
                aria-pressed={time === t.valor}
                onClick={() => mudar(setTime)(time === t.valor ? '' : t.valor)}
              >
                <span>{t.nome || 'Sem time'}</span>
                <strong>{t.media ?? '—'}</strong>
                <small>
                  {t.n.toLocaleString('pt-BR')} {t.n === 1 ? 'pessoa' : 'pessoas'}
                </small>
              </button>
            ))}
          </div>
        </section>
      )}

      {editando && <FormUsuario usuario={editando} aoFechar={() => setEditando(null)} />}
      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}

      {data && (
        <section className="cartao" style={{ padding: 0, opacity: isFetching ? 0.7 : 1 }}>
          <div className="rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Usuário</th>
                  <th>Empresa</th>
                  <th>Time</th>
                  <th>Saúde</th>
                  <th>Tendência</th>
                  <th>Motivo principal</th>
                  <th>Chatwoot</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.itens.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <Link to={`/usuarios/${u.id}`} style={{ fontWeight: 600, color: 'inherit' }}>
                        {u.nome}
                      </Link>
                      <div className="suave" style={{ fontSize: 12 }}>
                        {u.telefone || '—'}
                        {!u.ativo && ' · inativo'}
                        {u.interno && ' · interno'}
                      </div>
                    </td>
                    <td>
                      <Link to={`/empresas/${u.empresa_id}`} style={{ color: 'inherit' }}>
                        {u.empresa_nome}
                      </Link>
                    </td>
                    <td>{u.area || <span className="suave">—</span>}</td>
                    <td>
                      <span className="linha" style={{ gap: 8 }}>
                        <strong>{u.score ?? '—'}</strong>
                        <BadgeFaixa faixa={u.faixa} />
                      </span>
                    </td>
                    <td>{u.score !== null && <Tendencia valor={u.tendencia_7d} />}</td>
                    <td>{nomeMotivo(u.motivo_principal)}</td>
                    <td>
                      {u.chatwoot_contact_id ? (
                        <span className="badge saudavel">vinculado</span>
                      ) : (
                        <span className="badge neutro">sem vínculo</span>
                      )}
                    </td>
                    <td>
                      {admin && (
                        <button type="button" className="botao" onClick={() => setEditando(u)}>
                          Editar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.itens.length === 0 && (
            <p className="suave" style={{ padding: 20 }}>
              Nenhum usuário com esses filtros.
            </p>
          )}
          <div className="linha entre" style={{ padding: '12px 20px', borderTop: '1px solid var(--borda)' }}>
            <span className="suave">
              Página {data.pagina} de {paginas}
            </span>
            <div className="linha">
              <button
                type="button"
                className="botao"
                disabled={pagina <= 1}
                onClick={() => setPagina((p) => p - 1)}
              >
                Anterior
              </button>
              <button
                type="button"
                className="botao"
                disabled={pagina >= paginas}
                onClick={() => setPagina((p) => p + 1)}
              >
                Próxima
              </button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
