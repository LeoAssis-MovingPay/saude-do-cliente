import { useDecidirSugestao, useSugestoes } from '../api/consultas';
import { Carregando, Falha } from '../componentes/Estado';

const ROTULO = { atrito: 'Atrito', vinculo: 'Vínculo', motivo: 'Motivo' } as const;
const CLASSE = { atrito: 'risco', vinculo: 'atencao', motivo: 'neutro' } as const;

export function Sugestoes() {
  const { data, isLoading, error } = useSugestoes();
  const decidir = useDecidirSugestao();
  if (isLoading) return <Carregando />;
  if (error) return <Falha erro={error} />;

  return (
    <>
      <header>
        <h1>Sugestões do Grok</h1>
        <p className="suave" style={{ maxWidth: 720 }}>
          Tudo o que o Grok envia entra aqui como sugestão. Só depois de aprovado passa a contar na saúde.
        </p>
      </header>
      {data?.length === 0 && <p className="suave">Nenhuma sugestão pendente.</p>}
      {data?.map((s) => {
        const p = s.payload as Record<string, unknown> & { evidencia?: { trecho?: string } };
        const titulo = (p.titulo as string) ?? (p.telefone as string) ?? (p.descricao as string) ?? s.id;
        return (
          <article
            key={s.id}
            className="cartao"
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <div className="linha entre">
              <div className="linha" style={{ gap: 8 }}>
                <span className={`badge ${CLASSE[s.tipo]}`}>{ROTULO[s.tipo]}</span>
                <strong>{titulo}</strong>
              </div>
              <span className="suave" style={{ fontSize: 12 }}>
                {s.empresa_nome ?? 'empresa não identificada'} · confiança{' '}
                {s.confianca != null ? `${Math.round(s.confianca * 100)}%` : '—'} ·{' '}
                {new Date(s.criada_em).toLocaleString('pt-BR')}
              </span>
            </div>
            {p.evidencia?.trecho && (
              <blockquote style={{ margin: 0, padding: '10px 14px', background: '#f9fafb', borderRadius: 8 }}>
                {p.evidencia.trecho}
              </blockquote>
            )}
            <div className="linha">
              <button
                type="button"
                className="botao primario"
                disabled={decidir.isPending}
                onClick={() => decidir.mutate({ id: s.id, decisao: 'aprovar' })}
              >
                Aprovar
              </button>
              <button
                type="button"
                className="botao perigo"
                disabled={decidir.isPending}
                onClick={() => decidir.mutate({ id: s.id, decisao: 'rejeitar' })}
              >
                Rejeitar
              </button>
            </div>
          </article>
        );
      })}
      {decidir.error && <Falha erro={decidir.error} />}
    </>
  );
}
