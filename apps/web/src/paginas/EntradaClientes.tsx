import type { ResolverPendencias } from '@saude/contracts';
import { MOTIVOS_PENDENCIA } from '@saude/contracts';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  useEmpresasCadastro,
  usePendencias,
  useResolverPendencias,
  useVarrerPendencias,
} from '../api/consultas';
import { useAdmin } from '../api/conta';
import type { EmpresaCadastro, PendenciaCadastro } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { type DadosUsuario, FormUsuario } from '../componentes/cadastro/FormUsuario';
import { mensagemErro } from './cadastro/comum';

const STATUS = [
  { valor: 'aberta', rotulo: 'Abertas' },
  { valor: 'resolvida', rotulo: 'Resolvidas' },
  { valor: 'ignorada', rotulo: 'Ignoradas' },
];

const COR_MOTIVO: Record<string, string> = {
  empresa_nao_encontrada: 'risco',
  telefone_em_outra_empresa: 'atencao',
  telefone_duplicado: 'atencao',
  telefone_invalido: 'neutro',
  sem_nome: 'neutro',
};

const rotuloMotivo = (m: string) => MOTIVOS_PENDENCIA[m as keyof typeof MOTIVOS_PENDENCIA] ?? m;

function titulo(p: PendenciaCadastro): string {
  return (
    p.usuario_nome ??
    (p.detalhe.registro?.nome as string | undefined) ??
    (p.tipo === 'ticket'
      ? `${p.ref.replace(/^jira:/, '')} · ${(p.detalhe.registro?.resumo as string | undefined) ?? ''}`
      : null) ??
    p.grupo_nome ??
    (p.tipo === 'grupo' ? 'Grupo sem nome' : p.ref)
  );
}

const normalizar = (n: string) =>
  n
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Duplicado com o mesmo nome nos dois cadastros: dá para mesclar sem medo. */
function mesmaPessoa(p: PendenciaCadastro): boolean {
  const [a, b] = p.detalhe.usuarios ?? [];
  return !!a && !!b && normalizar(a.nome) === normalizar(b.nome);
}

function empresaSugerida(p: PendenciaCadastro): string {
  return p.detalhe.sugestao?.id ?? p.detalhe.empresas_dos_grupos?.[0]?.id ?? '';
}

function dadosUsuario(p: PendenciaCadastro): DadosUsuario | null {
  if (!p.usuario_id || !p.usuario_empresa_id) return null;
  return {
    id: p.usuario_id,
    empresa_id: p.usuario_empresa_id,
    nome: p.usuario_nome ?? '',
    area: p.usuario_area,
    telefone: p.usuario_telefone,
    email: p.usuario_email,
    jira_account_id: p.usuario_jira_account_id,
    chatwoot_contact_id: p.usuario_chatwoot_contact_id,
    ativo: p.usuario_ativo ?? true,
    interno: p.usuario_interno ?? false,
  };
}

/**
 * Tudo que chegou (Grok, planilha, varredura do banco) e não conseguiu entrar sozinho:
 * gente sem empresa, grupos sem empresa, telefones inválidos ou duplicados. Resolve em lote.
 */
export function EntradaClientes() {
  const [status, setStatus] = useState('aberta');
  const [motivo, setMotivo] = useState('');
  const [tipo, setTipo] = useState('');
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [pagina, setPagina] = useState(1);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [empresaLote, setEmpresaLote] = useState('');
  const [editando, setEditando] = useState<DadosUsuario | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setBuscaAplicada(busca);
      setPagina(1);
    }, 350);
    return () => clearTimeout(t);
  }, [busca]);

  const empresas = useEmpresasCadastro('', false);
  const { data, isLoading, error, isFetching } = usePendencias({
    status,
    motivo,
    tipo,
    busca: buscaAplicada,
    pagina,
  });
  const resolver = useResolverPendencias();
  const varrer = useVarrerPendencias();
  const admin = useAdmin();

  // ao abrir a tela, procura no banco o que ainda não virou pendência e fecha o que já foi corrigido
  const varreu = useRef(false);
  useEffect(() => {
    // a varredura grava (fecha pendências): só o admin dispara
    if (varreu.current || !admin) return;
    varreu.current = true;
    varrer.mutate();
  }, [varrer, admin]);

  // trocar filtro limpa a seleção
  // biome-ignore lint/correctness/useExhaustiveDependencies: dispara só quando muda o filtro
  useEffect(() => setSelecionadas(new Set()), [status, motivo, tipo, buscaAplicada, pagina]);

  const aplicar = (b: ResolverPendencias) =>
    resolver.mutate(b, {
      onSuccess: (r) => {
        setSelecionadas(new Set());
        setAviso(
          r.falhas.length
            ? `${r.resolvidas} resolvida(s). Não deu em ${r.falhas.length}: ${r.falhas
                .slice(0, 3)
                .map((f) => f.erro)
                .join('; ')}`
            : `${r.resolvidas} resolvida(s).`,
        );
      },
    });

  const total = Object.values(data?.por_motivo ?? {}).reduce((a, b) => a + b, 0);
  const paginas = data ? Math.max(1, Math.ceil(data.total / data.limite)) : 1;
  const todasMarcadas = !!data?.itens.length && data.itens.every((p) => selecionadas.has(p.id));
  const marcar = (id: string, sim: boolean) =>
    setSelecionadas((s) => {
      const n = new Set(s);
      sim ? n.add(id) : n.delete(id);
      return n;
    });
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
          <span className="suave">Entrada de dados</span>
          <h1>Entrada de clientes</h1>
          <p className="suave" style={{ margin: '6px 0 0', maxWidth: 760 }}>
            Empresas, grupos e pessoas que chegaram pelo Grok, por planilha ou estão no banco e não
            conseguiram entrar sozinhos. Resolva aqui, um por um ou marcando vários de uma vez.
          </p>
        </div>
        {admin && (
          <div style={{ textAlign: 'right' }}>
            <button
              type="button"
              className="botao"
              disabled={varrer.isPending}
              onClick={() => varrer.mutate()}
            >
              {varrer.isPending ? 'Verificando…' : 'Verificar banco'}
            </button>
            {varrer.data && (
              <div className="suave" style={{ fontSize: 12, marginTop: 4 }}>
                {varrer.data.fechadas} fechada(s) por já estarem corrigidas
              </div>
            )}
          </div>
        )}
      </header>

      <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="linha">
          <div className="segmentado" role="group" aria-label="Situação">
            {STATUS.map((s) => (
              <button
                key={s.valor}
                type="button"
                aria-pressed={status === s.valor}
                onClick={() => mudar(setStatus)(s.valor)}
              >
                {s.rotulo}
              </button>
            ))}
          </div>
          <input
            className="campo"
            style={{ flex: '1 1 260px' }}
            type="search"
            aria-label="Pesquisar pendência"
            placeholder="Nome, telefone, grupo ou ref"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <select
            className="campo"
            aria-label="Tipo"
            value={tipo}
            onChange={(e) => mudar(setTipo)(e.target.value)}
          >
            <option value="">Todos os tipos</option>
            <option value="usuario">Só usuários</option>
            <option value="grupo">Só grupos</option>
            <option value="empresa">Só empresas</option>
            <option value="ticket">Só tickets do Jira</option>
          </select>
        </div>
        <div className="segmentado" role="group" aria-label="Filtrar por motivo" style={{ flexWrap: 'wrap' }}>
          <button type="button" aria-pressed={motivo === ''} onClick={() => mudar(setMotivo)('')}>
            Todos <span className="suave">({total.toLocaleString('pt-BR')})</span>
          </button>
          {Object.entries(MOTIVOS_PENDENCIA).map(([m, r]) => (
            <button key={m} type="button" aria-pressed={motivo === m} onClick={() => mudar(setMotivo)(m)}>
              {r} <span className="suave">({(data?.por_motivo[m] ?? 0).toLocaleString('pt-BR')})</span>
            </button>
          ))}
        </div>
      </section>

      {admin && selecionadas.size > 0 && (
        <section
          className="cartao linha"
          style={{ position: 'sticky', top: 8, zIndex: 2, borderColor: 'var(--primaria)' }}
        >
          <strong>{selecionadas.size} selecionada(s)</strong>
          {status === 'aberta' ? (
            <>
              <SeletorEmpresa
                empresas={empresas.data}
                valor={empresaLote}
                aoMudar={setEmpresaLote}
                rotulo="Empresa para as selecionadas"
              />
              <button
                type="button"
                className="botao primario"
                disabled={!empresaLote || resolver.isPending}
                onClick={() =>
                  aplicar({ ids: [...selecionadas], acao: 'definir_empresa', empresa_id: empresaLote })
                }
              >
                Definir empresa
              </button>
              {motivo === 'telefone_duplicado' && (
                <button
                  type="button"
                  className="botao primario"
                  disabled={resolver.isPending}
                  title="Só mescla quando os dois cadastros têm o mesmo nome"
                  onClick={() => aplicar({ ids: [...selecionadas], acao: 'mesclar' })}
                >
                  Mesclar
                </button>
              )}
              <button
                type="button"
                className="botao"
                disabled={resolver.isPending}
                onClick={() => aplicar({ ids: [...selecionadas], acao: 'resolvida' })}
              >
                Marcar resolvidas
              </button>
              <button
                type="button"
                className="botao"
                disabled={resolver.isPending}
                onClick={() => aplicar({ ids: [...selecionadas], acao: 'ignorar' })}
              >
                Ignorar
              </button>
            </>
          ) : (
            <button
              type="button"
              className="botao"
              disabled={resolver.isPending}
              onClick={() => aplicar({ ids: [...selecionadas], acao: 'reabrir' })}
            >
              Reabrir
            </button>
          )}
          <button type="button" className="botao" onClick={() => setSelecionadas(new Set())}>
            Limpar seleção
          </button>
        </section>
      )}

      {aviso && (
        <p className="suave" role="status">
          {aviso}
        </p>
      )}
      {resolver.error && <p className="erro">{mensagemErro(resolver.error)}</p>}
      {editando && (
        <FormUsuario
          usuario={editando}
          aoFechar={() => {
            setEditando(null);
            varrer.mutate(); // fecha a pendência se a edição corrigiu o problema
          }}
        />
      )}
      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}

      {data && data.itens.length === 0 && (
        <section className="cartao">
          <p className="suave" style={{ margin: 0 }}>
            {status === 'aberta' ? 'Nada pendente com esses filtros.' : 'Nada por aqui.'}
          </p>
        </section>
      )}

      {data && data.itens.length > 0 && (
        <section className="cartao" style={{ padding: 0, opacity: isFetching ? 0.7 : 1 }}>
          <div className="rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  {admin && (
                    <th style={{ width: 32 }}>
                      <input
                        type="checkbox"
                        aria-label="Marcar todas desta página"
                        checked={todasMarcadas}
                        onChange={(e) =>
                          setSelecionadas(e.target.checked ? new Set(data.itens.map((p) => p.id)) : new Set())
                        }
                      />
                    </th>
                  )}
                  <th>Quem</th>
                  <th>Problema</th>
                  <th>Origem</th>
                  <th>{status !== 'aberta' ? 'Resolução' : admin ? 'Resolver' : 'Situação'}</th>
                </tr>
              </thead>
              <tbody>
                {data.itens.map((p) => (
                  <tr key={p.id}>
                    {admin && (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${titulo(p)}`}
                          checked={selecionadas.has(p.id)}
                          onChange={(e) => marcar(p.id, e.target.checked)}
                        />
                      </td>
                    )}
                    <td style={{ minWidth: 200 }}>
                      {p.usuario_id ? (
                        <Link to={`/usuarios/${p.usuario_id}`} style={{ fontWeight: 600, color: 'inherit' }}>
                          {titulo(p)}
                        </Link>
                      ) : (
                        <strong>{titulo(p)}</strong>
                      )}
                      <div className="suave" style={{ fontSize: 12 }}>
                        {
                          { grupo: 'Grupo', empresa: 'Empresa', ticket: 'Ticket Jira', usuario: 'Usuário' }[
                            p.tipo
                          ]
                        }{' '}
                        · {p.ref}
                        {p.usuario_empresa_nome && ` · ${p.usuario_empresa_nome}`}
                      </div>
                    </td>
                    <td style={{ minWidth: 260 }}>
                      <span className={`badge ${COR_MOTIVO[p.motivo] ?? 'neutro'}`}>
                        {rotuloMotivo(p.motivo)}
                      </span>
                      <div style={{ fontSize: 13, marginTop: 4 }}>{p.detalhe.texto}</div>
                      {p.detalhe.sugestao && (
                        <div className="suave" style={{ fontSize: 12 }}>
                          Pista: {p.detalhe.sugestao.nome}
                        </div>
                      )}
                    </td>
                    <td className="suave" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                      {p.origem}
                      {p.ocorrencias > 1 && ` · ${p.ocorrencias}×`}
                      <div>{new Date(p.atualizado_em).toLocaleDateString('pt-BR')}</div>
                    </td>
                    <td style={{ minWidth: 280 }}>
                      {p.status === 'aberta' && !admin ? (
                        <span className="suave" style={{ fontSize: 12 }}>
                          Aguardando um admin resolver
                        </span>
                      ) : p.status === 'aberta' ? (
                        <AcoesPendencia
                          p={p}
                          empresas={empresas.data}
                          ocupado={resolver.isPending}
                          aplicar={aplicar}
                          editar={setEditando}
                        />
                      ) : (
                        <span className="suave" style={{ fontSize: 12 }}>
                          {p.resolucao ?? p.status}
                          {p.resolvida_por && ` · ${p.resolvida_por}`}
                          {p.resolvida_em && ` · ${new Date(p.resolvida_em).toLocaleDateString('pt-BR')}`}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="linha entre" style={{ padding: '12px 16px' }}>
            <span className="suave">
              Página {pagina} de {paginas} · {data.total.toLocaleString('pt-BR')} pendência(s)
            </span>
            <div className="linha">
              <button
                type="button"
                className="botao"
                disabled={pagina <= 1}
                onClick={() => setPagina((n) => n - 1)}
              >
                Anterior
              </button>
              <button
                type="button"
                className="botao"
                disabled={pagina >= paginas}
                onClick={() => setPagina((n) => n + 1)}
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

function SeletorEmpresa({
  empresas,
  valor,
  aoMudar,
  rotulo,
}: {
  empresas: EmpresaCadastro[] | undefined;
  valor: string;
  aoMudar: (v: string) => void;
  rotulo: string;
}) {
  return (
    <select
      className="campo"
      aria-label={rotulo}
      value={valor}
      onChange={(e) => aoMudar(e.target.value)}
      style={{ maxWidth: 240 }}
    >
      <option value="">Escolha a empresa</option>
      {empresas?.map((e) => (
        <option key={e.id} value={e.id}>
          {e.nome}
          {e.customer_id ? ` (${e.customer_id})` : ''}
        </option>
      ))}
    </select>
  );
}

function AcoesPendencia({
  p,
  empresas,
  ocupado,
  aplicar,
  editar,
}: {
  p: PendenciaCadastro;
  empresas: EmpresaCadastro[] | undefined;
  ocupado: boolean;
  aplicar: (b: ResolverPendencias) => void;
  editar: (u: DadosUsuario) => void;
}) {
  const [empresa, setEmpresa] = useState(empresaSugerida(p));
  const ignorar = (
    <button
      type="button"
      className="botao"
      disabled={ocupado}
      onClick={() => aplicar({ ids: [p.id], acao: 'ignorar' })}
    >
      Ignorar
    </button>
  );

  if (p.motivo === 'empresa_nao_encontrada') {
    return (
      <div className="linha" style={{ gap: 6 }}>
        <SeletorEmpresa
          empresas={empresas}
          valor={empresa}
          aoMudar={setEmpresa}
          rotulo={`Empresa de ${titulo(p)}`}
        />
        <button
          type="button"
          className="botao primario"
          disabled={!empresa || ocupado}
          onClick={() => aplicar({ ids: [p.id], acao: 'definir_empresa', empresa_id: empresa })}
        >
          Aplicar
        </button>
        {ignorar}
      </div>
    );
  }

  if (p.motivo === 'telefone_em_outra_empresa' && p.detalhe.empresa_nova) {
    const nova = p.detalhe.empresa_nova;
    return (
      <div className="linha" style={{ gap: 6 }}>
        <button
          type="button"
          className="botao primario"
          disabled={ocupado}
          onClick={() => aplicar({ ids: [p.id], acao: 'definir_empresa', empresa_id: nova.id })}
        >
          Mover para {nova.nome}
        </button>
        <button
          type="button"
          className="botao"
          disabled={ocupado}
          onClick={() => aplicar({ ids: [p.id], acao: 'manter' })}
        >
          Manter em {p.detalhe.empresa_atual?.nome ?? 'onde está'}
        </button>
      </div>
    );
  }

  if (p.motivo === 'telefone_duplicado' && mesmaPessoa(p)) {
    return (
      <div className="linha" style={{ gap: 6 }}>
        <button
          type="button"
          className="botao primario"
          disabled={ocupado}
          title="Fica o cadastro com o 9º dígito; o histórico do outro vai junto"
          onClick={() => aplicar({ ids: [p.id], acao: 'mesclar' })}
        >
          Mesclar
        </button>
        {p.detalhe.usuarios?.map((u, i) => (
          <Link key={u.id} to={`/usuarios/${u.id}`} className="suave" style={{ fontSize: 12 }}>
            {i === 0 ? 'sem o 9' : 'com o 9'}
          </Link>
        ))}
        {ignorar}
      </div>
    );
  }

  const u = dadosUsuario(p);
  return (
    <div className="linha" style={{ gap: 6 }}>
      {u && (
        <button type="button" className="botao primario" onClick={() => editar(u)}>
          Editar
        </button>
      )}
      <button
        type="button"
        className="botao"
        disabled={ocupado}
        onClick={() => aplicar({ ids: [p.id], acao: 'resolvida' })}
      >
        Resolvida
      </button>
      {ignorar}
    </div>
  );
}
