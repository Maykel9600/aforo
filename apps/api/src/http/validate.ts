import type { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { es } from 'zod/locales';
import { AppError } from './problem.js';

// Estos mensajes llegan a los formularios tal cual.
z.config(es());

/** Valida y transforma una entrada. El error indica el campo, nunca el valor recibido. */
export class Validate<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new AppError('validation_failed', {
      errors: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
}

export const ValidId = new Validate(z.uuid());
