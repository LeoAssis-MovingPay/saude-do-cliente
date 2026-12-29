import { type ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useEmpresasCadastro, useSalvarTpv } from '../api/consultas';
import type { PainelTpv } from '../api/tipos';
import { mensagemErro } from '../paginas/cadastro/comum';
import { CORES_PRIORIDADE, corNivel, reais } from './tpv';

type NivelEdit = { letra: string; nome: string; minimo: string; peso: string };
const LETRAS = 'ABCDEFGH'.split('');
const paraReais = (centavos: number) => String(Math.round(centavos / 100));
const paraCentavos = (reaisTxt: string) =>
  Math.round(Number(reaisTxt.replace(/\./g, '').replace(',', '.')) * 100);
const numero = (t: string) => Number(t.replace(',', '.'));

function Rotulo({
  texto,
  children,
  largura = '1 1 200px',
}: { texto: string; children: ReactNode; largura?: string }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: o campo vem em children, dentro do label
    <label className="rotulo-campo" style={{ flex: largura }}>
      {texto}
      {children}
    </label>
  );
}

/** `comPeso`: o peso só importa se a prioridade voltar para o TPV. */
export function NiveisTpv({ d, comPeso }: { d: PainelTpv; comPeso: boolean }) {
  const salvar = useSalvarTpv();
  const inicial = () =>
    d.niveis.map((n) => ({
      letra: n.letra,
      nome: n.nome,
      minimo: paraReais(n.minimo_centavos),
      peso: String(n.peso),
    }));
  const [ns, setNs] = useState<NivelEdit[]>(inicial);
  // biome-ignore lint/correctness/useExhaustiveDependencies: recarrega só quando o servidor devolve níveis novos
  useEffect(() => setNs(inicial()), [d.niveis]);
  const distrib = new Map(d.distribuicao.map((x) => [x.letra, x]));
  const letras = ns.map((n) => n.letra);
  const mudar = (i: number, k: keyof NivelEdit, v: string) =>
    setNs((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const exemplo = (peso: string) => {
    const v = Math.min(100, Math.round(60 * numero(peso)));
    const l = d.config.limites;
    const c = v >= l.p1 ? 'P1' : v >= l.p2 ? 'P2' : v >= l.p3 ? 'P3' : v >= l.p4 ? 'P4' : 'P5';
    return { v, c } as const;
  };

  return (
    <section className="cartao" style={{ padding: 0 }}>
      <div style={{ padding: '18px 24px 8px' }}>
        <h2 style={{ margin: 0 }}>Níveis de TPV</h2>
        <span className="suave" style={{ fontSize: 12 }}>
          Agrupam os clientes por quanto movimentam no mês, nos cartões e nos filtros. O de mínimo 0 é o
          menor.
          {comPeso && ' O peso entra na prioridade.'}
        </span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="tabela" style={{ minWidth: comPeso ? 820 : 560 }}>
          <thead>
            <tr>
              <th>Nível</th>
              <th>Nome</th>
              <th>TPV mínimo / mês (R$)</th>
              {comPeso && <th>Peso</th>}
              <th>Empresas</th>
              {comPeso && <th>Exemplo (saúde 40)</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {ns.map((n, i) => {
              const [fundo, texto] = corNivel(n.letra, letras);
              const ex = exemplo(n.peso);
              return (
                <tr key={n.letra}>
                  <td>
                    <span className="selo-nivel" style={{ background: fundo, color: texto }}>
                      {n.letra}
                    </span>
                  </td>
                  <td>
                    <input
                      className="campo"
                      aria-label={`Nome do nível ${n.letra}`}
                      value={n.nome}
                      onChange={(e) => mudar(i, 'nome', e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      className="campo"
                      inputMode="numeric"
                      aria-label={`TPV mínimo do nível ${n.letra}`}
                      value={n.minimo}
                      onChange={(e) => mudar(i, 'minimo', e.target.value)}
                    />
                    <div className="suave" style={{ fontSize: 11 }}>
                      {reais(paraCentavos(n.minimo || '0'))}
                    </div>
                  </td>
                  {comPeso && (
                    <td>
                      <input
                        className="campo"
                        inputMode="decimal"
                        style={{ width: 80 }}
                        aria-label={`Peso do nível ${n.letra}`}
                        value={n.peso}
                        onChange={(e) => mudar(i, 'peso', e.target.value)}
                      />
                    </td>
                  )}
                  <td>{distrib.get(n.letra)?.empresas ?? 0}</td>
                  {comPeso && (
                    <td>
                      <span
                        className="selo-prioridade"
                        style={{ background: CORES_PRIORIDADE[ex.c][0], color: CORES_PRIORIDADE[ex.c][1] }}
                      >
                        {ex.c} · {ex.v}
                      </span>
                    </td>
                  )}
                  <td>
                    {ns.length > 2 && (
                      <button
                        type="button"
                        className="botao"
                        aria-label={`Remover nível ${n.letra}`}
                        onClick={() => setNs((xs) => xs.filter((_, j) => j !== i))}
                      >
                        Remover
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="linha" style={{ padding: '12px 24px 20px' }}>
        <button
          type="button"
          className="botao primario"
          disabled={salvar.isPending}
          onClick={() =>
            salvar.mutate({
              caminho: 'niveis',
              metodo: 'PUT',
              // do maior mínimo para o menor
              corpo: [...ns]
                .sort((a, b) => paraCentavos(b.minimo || '0') - paraCentavos(a.minimo || '0'))
                .map((n) => ({
                  letra: n.letra,
                  nome: n.nome.trim(),
                  minimo_centavos: paraCentavos(n.minimo || '0'),
                  peso: numero(n.peso),
                })),
            })
          }
        >
          Salvar níveis
        </button>
        {ns.length < 8 && (
          <button
            type="button"
            className="botao"
            onClick={() => {
              const livre = LETRAS.find((l) => !ns.some((n) => n.letra === l)) ?? 'H';
              setNs((xs) => [...xs, { letra: livre, nome: 'Novo', minimo: '0', peso: '1' }]);
            }}
          >
            Adicionar nível
          </button>
        )}
        <button type="button" className="botao" onClick={() => setNs(inicial())}>
          Descartar
        </button>
        {salvar.error && <span className="erro">{mensagemErro(salvar.error)}</span>}
        {salvar.isSuccess && <span style={{ color: 'var(--verde-texto)', fontWeight: 600 }}>Salvo.</span>}
      </div>
    </section>
  );
}

export function RegrasTpv({ d }: { d: PainelTpv }) {
  const salvar = useSalvarTpv();
  const [c, setC] = useState({
    janela: d.config.janela,
    alerta: String(d.config.alerta_queda_pct),
  });
  const mudar = (k: keyof typeof c) => (v: string) => setC((x) => ({ ...x, [k]: v }));
  return (
    <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={{ margin: 0 }}>Mês usado e alerta de queda</h2>
      <fieldset className="escolha-gravidade">
        <legend>O nível sai de</legend>
        {(
          [
            ['mes_fechado', 'Último mês fechado'],
            ['media_3m', 'Média dos últimos 3 meses (mais estável)'],
          ] as const
        ).map(([v, r]) => (
          <label key={v} className="linha" style={{ gap: 8, fontSize: 14, minHeight: 32 }}>
            <input
              type="radio"
              name="janela"
              checked={c.janela === v}
              onChange={() => setC((x) => ({ ...x, janela: v }))}
            />
            {r}
          </label>
        ))}
      </fieldset>
      <Rotulo
        texto="Avisar quando o TPV do mês cair, contra a média dos 3 anteriores, mais de (%)"
        largura="1 1 auto"
      >
        <input
          className="campo"
          inputMode="numeric"
          style={{ width: 100, alignSelf: 'flex-start' }}
          value={c.alerta}
          onChange={(e) => mudar('alerta')(e.target.value)}
        />
      </Rotulo>
      <div className="linha">
        <button
          type="button"
          className="botao primario"
          disabled={salvar.isPending}
          onClick={() =>
            salvar.mutate({
              caminho: 'config',
              metodo: 'PUT',
              corpo: {
                janela: c.janela,
                alerta_queda_pct: Number(c.alerta),
                limites: d.config.limites,
              },
            })
          }
        >
          Salvar
        </button>
        {salvar.error && <span className="erro">{mensagemErro(salvar.error)}</span>}
        {salvar.isSuccess && <span style={{ color: 'var(--verde-texto)', fontWeight: 600 }}>Salvo.</span>}
      </div>
      {d.config.atualizado_por && (
        <span className="suave" style={{ fontSize: 12 }}>
          Última mudança: {d.config.atualizado_por},{' '}
          {new Date(d.config.atualizado_em).toLocaleString('pt-BR', {
            dateStyle: 'short',
            timeStyle: 'short',
          })}
        </span>
      )}
    </article>
  );
}

export function ExcecoesTpv({ d }: { d: PainelTpv }) {
  const salvar = useSalvarTpv();
  const empresas = useEmpresasCadastro('', false);
  const letras = d.niveis.map((n) => n.letra);
  const vazio = { empresa_id: '', letra: letras[0] ?? 'A', motivo: '', valido_ate: '', por: '' };
  const [nova, setNova] = useState<typeof vazio | null>(null);

  return (
    <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="linha entre">
        <div>
          <h2 style={{ margin: 0 }}>Nível de TPV fixo</h2>
          <span className="suave" style={{ fontSize: 12 }}>
            O cliente fica neste nível nos cartões e filtros, seja qual for o TPV
          </span>
        </div>
        {!nova && (
          <button type="button" className="botao" onClick={() => setNova(vazio)}>
            Adicionar exceção
          </button>
        )}
      </div>

      {nova && (
        <form
          className="aprovacao"
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate(
              {
                caminho: 'excecoes',
                metodo: 'POST',
                corpo: {
                  empresa_id: nova.empresa_id,
                  letra: nova.letra,
                  motivo: nova.motivo.trim(),
                  valido_ate: nova.valido_ate || null,
                  por: nova.por.trim() || undefined,
                },
              },
              { onSuccess: () => setNova(null) },
            );
          }}
        >
          <div className="linha" style={{ alignItems: 'flex-end' }}>
            <Rotulo texto="Empresa *">
              <select
                className="campo"
                required
                value={nova.empresa_id}
                onChange={(e) => setNova({ ...nova, empresa_id: e.target.value })}
              >
                <option value="">Selecione</option>
                {empresas.data?.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nome}
                  </option>
                ))}
              </select>
            </Rotulo>
            <Rotulo texto="Nível *" largura="0 1 110px">
              <select
                className="campo"
                value={nova.letra}
                onChange={(e) => setNova({ ...nova, letra: e.target.value })}
              >
                {d.niveis.map((n) => (
                  <option key={n.letra} value={n.letra}>
                    {n.letra} · {n.nome}
                  </option>
                ))}
              </select>
            </Rotulo>
            <Rotulo texto="Vale até" largura="0 1 170px">
              <input
                className="campo"
                type="date"
                value={nova.valido_ate}
                onChange={(e) => setNova({ ...nova, valido_ate: e.target.value })}
              />
            </Rotulo>
          </div>
          <Rotulo texto="Motivo *" largura="1 1 auto">
            <input
              className="campo"
              required
              minLength={3}
              value={nova.motivo}
              placeholder="Ex.: contrato novo; TPV deve triplicar em janeiro"
              onChange={(e) => setNova({ ...nova, motivo: e.target.value })}
            />
          </Rotulo>
          <Rotulo texto="Lançado por" largura="0 1 240px">
            <input
              className="campo"
              value={nova.por}
              onChange={(e) => setNova({ ...nova, por: e.target.value })}
            />
          </Rotulo>
          <div className="linha">
            <button type="submit" className="botao primario" disabled={salvar.isPending}>
              Salvar exceção
            </button>
            <button type="button" className="botao" onClick={() => setNova(null)}>
              Cancelar
            </button>
            {salvar.error && <span className="erro">{mensagemErro(salvar.error)}</span>}
          </div>
        </form>
      )}

      {d.excecoes.length === 0 && !nova && <p className="suave">Nenhuma exceção.</p>}
      {d.excecoes.map((x) => {
        const [fundo, texto] = corNivel(x.letra, letras);
        return (
          <div key={x.empresa_id} className="lancamento-item" style={{ opacity: x.vencida ? 0.55 : 1 }}>
            <span className="selo-nivel" style={{ background: fundo, color: texto }}>
              {x.letra}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Link to={`/empresas/${x.empresa_id}`} style={{ fontWeight: 600 }}>
                {x.empresa_nome}
              </Link>
              <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{x.motivo}</div>
              <div className="suave" style={{ fontSize: 12 }}>
                {x.valido_ate
                  ? `${x.vencida ? 'venceu em' : 'até'} ${new Date(`${x.valido_ate}T12:00:00`).toLocaleDateString('pt-BR')}`
                  : 'sem data para acabar'}{' '}
                · por {x.criado_por}
              </div>
            </div>
            <button
              type="button"
              className="botao perigo"
              disabled={salvar.isPending}
              onClick={() => salvar.mutate({ caminho: `excecoes/${x.empresa_id}`, metodo: 'DELETE' })}
            >
              Remover
            </button>
          </div>
        );
      })}
    </article>
  );
}
