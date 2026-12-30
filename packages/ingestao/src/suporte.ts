import { type FaseDsmm, faseDsmm, nivelMassa } from '@saude/contracts';
import { type Banco, type StatusDemanda, regrasSuporte, suporte } from '@saude/db';
import type { StatusDsmmLido } from './jira-cliente';

type Aviso = Parameters<typeof suporte.criarAvisos>[1][number];
type Evento = Parameters<typeof suporte.registrarEventos>[1][number];

const AUTOR = 'Jira';

function avisoDaFase(fase: FaseDsmm, chave: string): Pick<Aviso, 'tipo' | 'titulo'> | null {
  if (fase === 'concluida')
    return { tipo: 'dsmm_concluida', titulo: `${chave} concluída: dar retorno ao cliente` };
  if (fase === 'encerrada')
    return { tipo: 'dsmm_encerrada', titulo: `${chave} encerrada sem entrega: avisar o cliente` };
  if (fase === 'validacao')
    return { tipo: 'dsmm_validacao', titulo: `${chave} em validação: o suporte já pode testar` };
  return null;
}

/**
 * Status das DSMMs lido no Jira (pelo worker a cada 5 min, ou no lote do Grok). Para cada demanda aberta ligada:
 * - guarda o status e conta na linha do tempo;
 * - DSMM fechou: a demanda sai de "Aguardando dev", volta para o dono e gera aviso com quem precisa de retorno;
 * - DSMM reaberta: a demanda volta a aguardar.
 * Repetir o mesmo status não faz nada.
 */
export async function registrarStatusDsmm(db: Banco, lidos: StatusDsmmLido[]) {
  if (!lidos.length) return { mudaram: 0, avisos: 0 };
  const porChave = new Map(lidos.map((l) => [l.chave, l]));
  return db.transaction().execute(async (trx) => {
    const demandas = await suporte.abertasPorDsmm(trx, [...porChave.keys()]);
    const eventos: Evento[] = [];
    const avisos: Aviso[] = [];
    let mudaram = 0;
    for (const d of demandas) {
      const l = porChave.get(d.dsmm_chave as string);
      if (!l) continue;
      const fase = faseDsmm(l.status, l.categoria, l.resolucao);
      if (l.status === d.dsmm_status && fase === d.dsmm_fase) continue;
      mudaram++;
      const ev = (tipo: Evento['tipo'], texto: string) =>
        eventos.push({ demanda_id: d.id, tipo, texto, autor: AUTOR });
      ev('dsmm', d.dsmm_status ? `${l.chave}: ${d.dsmm_status} → ${l.status}` : `${l.chave}: ${l.status}`);

      let status: StatusDemanda = d.status;
      if (fase !== d.dsmm_fase) {
        const fechou = fase === 'concluida' || fase === 'encerrada';
        const estavaFechada = d.dsmm_fase === 'concluida' || d.dsmm_fase === 'encerrada';
        if (fechou && d.status === 'aguardando_dev') status = d.dono_id ? 'em_andamento' : 'sem_dono';
        if (!fechou && estavaFechada && d.status !== 'triagem') status = 'aguardando_dev';
        const a = avisoDaFase(fase, l.chave);
        if (a) {
          const empresas = await suporte.empresasDaDsmm(trx, l.chave);
          avisos.push({
            ...a,
            texto: `${d.titulo}${empresas.length ? ` · Clientes: ${empresas.join(', ')}` : ''}`,
            conta_id: d.dono_id,
            demanda_id: d.id,
          });
        }
      }
      if (status !== d.status)
        ev(
          'status',
          status === 'aguardando_dev'
            ? 'Voltou para Aguardando dev: a DSMM foi reaberta'
            : 'Saiu de Aguardando dev: falta dar retorno ao cliente',
        );
      await suporte.atualizarDemanda(trx, d.id, {
        dsmm_status: l.status,
        dsmm_fase: fase,
        ...(status !== d.status ? { status, status_desde: new Date() } : {}),
      });
    }
    await suporte.registrarEventos(trx, eventos);
    await suporte.criarAvisos(trx, avisos);
    return { mudaram, avisos: avisos.length };
  });
}

/**
 * Conta as demandas de hoje com o mesmo assunto. Passou do limite (tela Regras; padrão: mais de 10) vira problema
 * em massa; com várias empresas diferentes (padrão: 3) já avisa que pode ser. Enquanto o problema estiver aberto, demanda nova do assunto entra nele (mesmo em outro dia).
 * Assunto vinculado a outro problema conta junto com ele.
 * Assunto arquivado que passa do limite de novo reabre o mesmo problema e avisa; descartado não conta mais.
 * Chamar dentro da transação que gravou a demanda.
 */
export async function avaliarMassa(trx: Banco, assuntoDaDemanda: string): Promise<string | null> {
  await suporte.travarAssunto(trx, assuntoDaDemanda);
  // vinculado a outro problema: conta lá (trava sempre do vinculado para o principal, sem cruzar)
  const principal = await suporte.assuntoPrincipal(trx, assuntoDaDemanda);
  if (principal && principal !== assuntoDaDemanda) await suporte.travarAssunto(trx, principal);
  const assunto = principal ?? assuntoDaDemanda;
  const aberta = await suporte.massaAberta(trx, assunto);
  // as de um problema já resolvido hoje não contam: senão a próxima demanda reabriria tudo
  const hoje = (await suporte.demandasDoDia(trx, await suporte.assuntosJuntos(trx, assunto))).filter(
    (d) => !d.problema_id || d.problema_id === aberta?.id,
  );
  const empresas = new Set(hoje.map((d) => d.empresa_id).filter(Boolean)).size;
  const nivel = nivelMassa(hoje.length, empresas, (await regrasSuporte.regras(trx)).massa);
  if (!aberta && !nivel) return null;

  const rotulo =
    hoje.find((d) => d.assunto === assunto && d.assunto_rotulo)?.assunto_rotulo ?? assunto.replace(/-/g, ' ');
  const novo = !aberta;
  const antes = novo ? await suporte.massaFechada(trx, assunto) : null;
  // alguém já disse que este assunto não é problema em massa
  if (antes?.descartado) return null;
  const voltou = antes?.arquivado;
  const problema =
    aberta ??
    (voltou
      ? await suporte.atualizarMassa(trx, voltou.id, {
          status: 'aberto',
          nivel: nivel ?? 'possivel',
          voltas: voltou.voltas + 1,
          voltou_em: new Date(),
        })
      : await suporte.criarMassa(trx, { assunto, rotulo, nivel: nivel ?? 'possivel' }));
  if (!problema) return null;
  const subiu = !!aberta && nivel === 'massa' && aberta.nivel === 'possivel';
  if (subiu) await suporte.atualizarMassa(trx, problema.id, { nivel: 'massa' });

  const soltas = hoje.filter((d) => !d.problema_id).map((d) => d.id);
  await suporte.ligarAMassa(trx, problema.id, soltas);
  await suporte.registrarEventos(
    trx,
    soltas.map((id) => ({
      demanda_id: id,
      tipo: 'massa' as const,
      texto: `Juntada ao problema em massa: ${problema.rotulo}`,
      autor: null,
    })),
  );
  if (novo || subiu) {
    const emMassa = nivel === 'massa';
    await suporte.criarAvisos(trx, [
      {
        tipo: voltou ? 'massa_voltou' : emMassa ? 'massa' : 'massa_possivel',
        titulo: voltou
          ? `Voltou a acontecer: ${problema.rotulo}`
          : `${emMassa ? 'Problema em massa' : 'Possível problema em massa'}: ${problema.rotulo}`,
        texto: `${hoje.length} demandas de ${empresas} empresa${empresas === 1 ? '' : 's'} hoje`,
        problema_id: problema.id,
      },
    ]);
  }
  return problema.id;
}
