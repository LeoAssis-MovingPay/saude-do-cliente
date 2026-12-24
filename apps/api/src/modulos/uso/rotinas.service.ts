import { Inject, Injectable } from '@nestjs/common';
import type { AndamentoRotina, IdRotina, JobRecalcularSaude, PedirRotina } from '@saude/contracts';
import { type Banco, logs, rotinas } from '@saude/db';
import type { Queue } from 'bullmq';
import type { Chamador } from '../../comum/auth';
import { BANCO, FILA_SAUDE } from '../../infra/infra.module';
import { estadoDaRotina } from './rotinas';

const NOMES: Record<IdRotina, string> = { tpv: 'TPV e transações', registradora: 'Registradora' };

/** Atualizações que quem faz é o servidor (o painel não abre o MySQL nem o MongoDB): aqui ficam o pedido e o andamento. */
@Injectable()
export class RotinasService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
  ) {}

  async listar() {
    const agora = new Date();
    return (await rotinas.listar(this.db)).map((r) => ({
      id: r.id,
      nome: NOMES[r.id],
      ...estadoDaRotina(r, agora),
      pedido_por: rotinas.naFila(r) ? r.pedido_por : null,
      ok_em: r.ok_em,
    }));
  }

  async pedir({ id }: PedirRotina, quem: Chamador) {
    const tudo = id === 'tudo';
    await rotinas.pedir(this.db, tudo ? ['tpv', 'registradora'] : [id], tudo, quem.nome);
    await logs.gravar(this.db, [
      {
        nivel: 'info',
        origem: 'painel',
        mensagem: `Atualização pedida por ${quem.nome}: ${tudo ? 'tudo, do zero' : NOMES[id]}`,
        enviado_por: 'painel',
      },
    ]);
    return this.listar();
  }

  /** O que a rotina do servidor tem para fazer agora. */
  async pedidos() {
    const fila = (await rotinas.listar(this.db)).filter(rotinas.naFila);
    return { ids: fila.map((r) => r.id), completo: fila.some((r) => r.completo) };
  }

  async andamento(a: AndamentoRotina) {
    await rotinas.andamento(this.db, a);
    // dado novo de uso ou de registradora muda a saúde
    if (a.situacao === 'ok')
      await this.filaSaude.add('recalcular-todos', {} as JobRecalcularSaude, {
        removeOnComplete: 100,
        removeOnFail: 500,
      });
    return { ok: true };
  }
}
