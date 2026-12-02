import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType, ZodTypeDef } from 'zod';

/** Valida body/query com um schema do @saude/contracts. Erros voltam com o caminho do campo. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T, ZodTypeDef, unknown>) {}

  transform(valor: unknown): T {
    const r = this.schema.safeParse(valor);
    if (r.success) return r.data;
    throw new BadRequestException({
      erro: 'corpo_invalido',
      detalhes: r.error.issues.map((i) => ({ campo: i.path.join('.'), mensagem: i.message })),
    });
  }
}
