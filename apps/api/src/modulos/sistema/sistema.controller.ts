import { Controller, Get, Inject } from '@nestjs/common';
import { type Banco } from '@saude/db';
import { sql } from 'kysely';
import { Publico } from '../../comum/auth';
import { BANCO } from '../../infra/infra.module';

@Controller()
export class SistemaController {
  constructor(@Inject(BANCO) private readonly db: Banco) {}

  @Publico()
  @Get('saude-do-servico')
  async status() {
    await sql`select 1`.execute(this.db);
    return { ok: true };
  }
}
