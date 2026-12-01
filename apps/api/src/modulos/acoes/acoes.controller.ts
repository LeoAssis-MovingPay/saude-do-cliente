import { Body, Controller, Inject, Post } from '@nestjs/common';
import { RegistroAcao } from '@saude/contracts';
import { type Banco, acoes } from '@saude/db';
import { Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { BANCO } from '../../infra/infra.module';

@Controller('acoes')
export class AcoesController {
  constructor(@Inject(BANCO) private readonly db: Banco) {}

  /** O Grok registra cada ação feita no Chatwoot. Repetir a mesma chave não duplica. */
  @Post()
  @Escopos('acoes:write')
  async registrar(@Body(new ZodPipe(RegistroAcao)) a: RegistroAcao) {
    const status = await acoes.registrarAcao(this.db, {
      chave: a.chave,
      tipo: a.tipo,
      chatwoot_conversation_id: a.chatwoot_conversation_id ?? null,
      empresa_id: a.empresa_id ?? null,
      usuario_id: a.usuario_id ?? null,
      de: a.de ?? null,
      para: a.para ?? null,
      baseado_em_score: a.baseado_em_score ?? null,
      resultado: a.resultado,
      erro: a.erro ?? null,
      executado_em: a.executado_em,
    });
    return { chave: a.chave, status };
  }
}
