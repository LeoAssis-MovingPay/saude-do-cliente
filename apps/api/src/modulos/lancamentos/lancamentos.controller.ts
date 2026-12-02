import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { NovaInteracao, NovaNota, NovoAtrito, NovoElogio } from '@saude/contracts';
import { z } from 'zod';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { LancamentosService } from './lancamentos.service';

const vazio = z.literal('').transform(() => undefined);
const FiltroRecentes = z.object({
  empresa_id: z.string().optional().or(vazio),
  usuario_id: z.string().optional().or(vazio),
  limite: z.coerce.number().int().min(1).max(100).default(30),
});

/** Aba "Lançar manualmente": mesma regra para o painel e para quem chamar a API com painel:write. */
@Controller('lancamentos')
export class LancamentosController {
  constructor(private readonly service: LancamentosService) {}

  @Post('atritos')
  @Escopos('painel:write')
  atrito(@Body(new ZodPipe(NovoAtrito)) a: NovoAtrito, @ChamadorAtual() c: Chamador) {
    return this.service.atrito(a, c.nome);
  }

  @Post('interacoes')
  @Escopos('painel:write')
  interacao(@Body(new ZodPipe(NovaInteracao)) i: NovaInteracao, @ChamadorAtual() c: Chamador) {
    return this.service.interacao(i, c.nome);
  }

  @Post('notas')
  @Escopos('painel:write')
  nota(@Body(new ZodPipe(NovaNota)) n: NovaNota, @ChamadorAtual() c: Chamador) {
    return this.service.nota(n, c.nome);
  }

  @Post('elogios')
  @Escopos('painel:write')
  elogio(@Body(new ZodPipe(NovoElogio)) e: NovoElogio, @ChamadorAtual() c: Chamador) {
    return this.service.elogio(e, c.nome);
  }

  @Get('recentes')
  @Escopos('painel:read')
  recentes(@Query(new ZodPipe(FiltroRecentes)) f: z.infer<typeof FiltroRecentes>) {
    return this.service.recentes(f);
  }
}
