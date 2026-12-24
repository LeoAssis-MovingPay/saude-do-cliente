import { type ReactNode, useEffect, useState } from 'react';
import { useAndamentoRecalculo, usePedirRotina, useRecalcularSaude, useRotinas } from '../api/consultas';
import { useAdmin } from '../api/conta';
import type { RotinaDoServidor } from '../api/tipos';
import { mensagemErro } from '../paginas/cadastro/comum';
import { quandoCurto } from './Integracoes';

const SOBRE: Record<RotinaDoServidor['id'], { o_que: string; quando: string }> = {
  tpv: { o_que: 'Vendas dos meses fechados, no MySQL.', quando: 'Todo dia às 07:40, de segunda a sábado' },
  registradora: {
    o_que: 'URs e envios no MongoDB, parcelas no MySQL.',
    quando: 'Todo dia às 07:40, de segunda a sábado',
  },
};
const ocupada = (r: RotinaDoServidor) => r.estado === 'rodando' || r.estado === 'na_fila';

/**
 * Um botão para cada atualização e um para todas. TPV e registradora quem lê é o servidor: o botão deixa o pedido, e
 * a rotina busca em até 5 minutos. A saúde o próprio painel recalcula na hora.
 */
export function AtualizarDados() {
  const admin = useAdmin();
  const { data: rotinas } = useRotinas();
  const pedir = usePedirRotina();
  const [confirmando, setConfirmando] = useState(false);
  const alguma = !!rotinas?.some(ocupada);
  return (
    <section className="cartao" style={{ padding: 0 }}>
      <div className="filtros-linha" style={{ alignItems: 'center' }}>
        <div>
          <h2>Atualizar dados</h2>
          <span className="suave" style={{ fontSize: 13 }}>
            Tudo já se atualiza sozinho no horário. Use os botões quando não der para esperar.
          </span>
        </div>
        {admin && !confirmando && (
          <button
            type="button"
            className="botao"
            disabled={!rotinas || alguma || pedir.isPending}
            onClick={() => setConfirmando(true)}
          >
            Atualizar tudo
          </button>
        )}
      </div>
      {confirmando && (
        <div className="atualizar-aviso" role="alert">
          <span>
            <strong>Isso pode demorar muito.</strong> Relê do zero 4 meses de vendas e 21 dias de URs: costuma
            passar de 20 minutos e pesa nos bancos. Para trazer só o que falta, use os botões de cada linha.
          </span>
          <span className="linha" style={{ gap: 8 }}>
            <button type="button" className="botao" onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="botao primario"
              disabled={pedir.isPending}
              onClick={() => pedir.mutate('tudo', { onSuccess: () => setConfirmando(false) })}
            >
              Atualizar tudo mesmo assim
            </button>
          </span>
        </div>
      )}
      {pedir.error && (
        <p className="erro" style={{ margin: 0, padding: '0 24px 14px' }}>
          {mensagemErro(pedir.error)}
        </p>
      )}
      <div className="atualizar-linhas">
        {rotinas?.map((r) => (
          <Linha
            key={r.id}
            nome={r.nome}
            o_que={SOBRE[r.id].o_que}
            quando={SOBRE[r.id].quando}
            situacao={<Situacao r={r} />}
          >
            {admin && (
              <button
                type="button"
                className="botao"
                disabled={ocupada(r) || pedir.isPending}
                onClick={() => pedir.mutate(r.id)}
              >
                {r.estado === 'rodando' ? 'Atualizando…' : r.estado === 'na_fila' ? 'Na fila' : 'Atualizar'}
              </button>
            )}
          </Linha>
        ))}
        <Saude admin={admin} />
      </div>
    </section>
  );
}

function Linha({
  nome,
  o_que,
  quando,
  situacao,
  children,
}: { nome: string; o_que: string; quando: string; situacao: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div>
        <strong>{nome}</strong>
        <span>{o_que}</span>
        <span>{quando}</span>
      </div>
      <div role="status">{situacao}</div>
      <div>{children}</div>
    </div>
  );
}

function Situacao({ r }: { r: RotinaDoServidor }) {
  if (r.estado === 'rodando')
    return (
      <>
        <span>{r.mensagem ?? 'Começando…'}</span>
        <progress max={100} value={r.progresso ?? undefined} aria-label={`Andamento: ${r.nome}`} />
      </>
    );
  const ultima = (
    <span className="suave">
      {r.ok_em ? `Última atualização: ${quandoCurto(r.ok_em)}` : 'Ainda não atualizou por aqui'}
    </span>
  );
  if (r.estado === 'ok' || r.estado === 'nunca')
    return (
      <>
        {ultima}
        {r.mensagem && <span className="suave">{r.mensagem}</span>}
      </>
    );
  return (
    <>
      <span className={r.estado === 'na_fila' ? '' : 'erro'}>
        {r.mensagem}
        {r.pedido_por ? ` Pedido por ${r.pedido_por}.` : ''}
      </span>
      {ultima}
    </>
  );
}

/** Recalcular com os dados que o painel já tem. As métricas só precisam ser refeitas depois de correção em massa. */
function Saude({ admin }: { admin: boolean }) {
  const [refazer, setRefazer] = useState(false);
  const [dias, setDias] = useState(120);
  const [acompanhando, setAcompanhando] = useState(false);
  const recalcular = useRecalcularSaude();
  const andamento = useAndamentoRecalculo(acompanhando);
  const a = andamento.data ?? recalcular.data;
  // para de consultar quando as filas esvaziam
  useEffect(() => {
    if (acompanhando && andamento.data?.concluido) setAcompanhando(false);
  }, [acompanhando, andamento.data]);
  return (
    <Linha
      nome="Saúde dos clientes"
      o_que="Recalcula a nota de todos com os dados que já estão no painel."
      quando="Todo dia às 08:00 e a cada dado novo"
      situacao={
        recalcular.error ? (
          <span className="erro">Não deu para pedir o recálculo.</span>
        ) : a && (recalcular.isSuccess || acompanhando) ? (
          <span>
            {a.concluido
              ? 'Recálculo concluído.'
              : `Na fila: ${a.metricas_pendentes} bloco(s) de métricas e ${a.saude_pendentes} de saúde.`}
          </span>
        ) : (
          admin && (
            <label className="linha" style={{ gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={refazer} onChange={(e) => setRefazer(e.target.checked)} />
              Refazer também as métricas dos últimos
              <input
                className="campo"
                type="number"
                min={1}
                max={365}
                aria-label="Dias de métricas"
                style={{ width: 76, minHeight: 36 }}
                disabled={!refazer}
                value={dias}
                onChange={(e) => setDias(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
              />
              dias
            </label>
          )
        )
      }
    >
      {admin && (
        <button
          type="button"
          className="botao"
          disabled={recalcular.isPending || acompanhando}
          onClick={() =>
            recalcular.mutate(
              { metricas_dias: refazer ? dias : 0 },
              { onSuccess: (r) => setAcompanhando(!r.concluido) },
            )
          }
        >
          {recalcular.isPending || acompanhando ? 'Recalculando…' : 'Recalcular'}
        </button>
      )}
    </Linha>
  );
}
