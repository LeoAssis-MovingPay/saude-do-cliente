import { Inject, Injectable, Logger } from '@nestjs/common';
import type { LoteJira, LoteWhatsapp } from '@saude/contracts';
import { type Banco, logs } from '@saude/db';
import { ingerirJira, ingerirWhatsapp } from '@saude/ingestao';
import { CONFIG, type Config } from '../../config/config';
import { EfeitosService } from '../../infra/efeitos.service';
import { BANCO } from '../../infra/infra.module';

/** A regra mora em @saude/ingestao (o worker usa a mesma); aqui só chama e enfileira os efeitos. */
@Injectable()
export class IngestaoService {
  private readonly log = new Logger(IngestaoService.name);

  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) private readonly config: Config,
    private readonly efeitos: EfeitosService,
  ) {}

  async ingerirWhatsapp(lote: LoteWhatsapp) {
    const r = await ingerirWhatsapp(this.db, lote, { fuso: this.config.FUSO });
    await this.efeitos.aplicar(r);
    this.log.log(
      `lote ${lote.lote_id}: ${r.resumo.aceitos} novas, ${r.resumo.duplicados} duplicadas, ${r.pares.length} pares`,
    );
    await this.registrar('whatsapp', r.resumo, `${r.resumo.aceitos} mensagens novas`);
    return r.resumo;
  }

  async ingerirJira(lote: LoteJira) {
    const r = await ingerirJira(this.db, lote, { fuso: this.config.FUSO });
    await this.efeitos.aplicar(r);
    if (!lote.simular) await this.registrar('jira', r.resumo, `${r.resumo.aceitos} tickets`);
    return r.resumo;
  }

  /** Uma linha na tela Logs por lote recebido; aviso quando houve rejeitados. Nunca derruba o envio. */
  private async registrar(
    origem: 'whatsapp' | 'jira',
    resumo: { lote_id: string; duplicados: number; rejeitados: unknown[] },
    principal: string,
  ) {
    const rej = resumo.rejeitados.length;
    try {
      await logs.gravar(this.db, [
        {
          nivel: rej ? 'aviso' : 'info',
          origem,
          mensagem: `Lote ${resumo.lote_id} recebido: ${principal}, ${resumo.duplicados} repetidos${rej ? `, ${rej} rejeitados` : ''}.`,
          detalhes: { lote_id: resumo.lote_id, rejeitados: resumo.rejeitados.slice(0, 50) },
          enviado_por: 'painel',
        },
      ]);
    } catch (e) {
      this.log.warn(`não gravou o log do lote ${resumo.lote_id}: ${(e as Error).message}`);
    }
  }
}
