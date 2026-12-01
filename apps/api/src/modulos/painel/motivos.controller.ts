import { Controller, Get, Inject } from '@nestjs/common';
import { type Banco } from '@saude/db';
import { Escopos } from '../../comum/auth';
import { BANCO } from '../../infra/infra.module';

@Controller('motivos')
export class MotivosController {
  constructor(@Inject(BANCO) private readonly db: Banco) {}

  @Get()
  @Escopos('saude:read')
  listar() {
    return this.db.selectFrom('motivos').selectAll().where('ativo', '=', true).orderBy('codigo').execute();
  }
}
