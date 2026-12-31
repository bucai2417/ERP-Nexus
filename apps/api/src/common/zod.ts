import { BadRequestException } from '@nestjs/common';
import { ERROR_CODES } from '@nexus/shared';
import { t } from './i18n';
import type { z } from 'zod';

export function parseOrThrow<TOut>(
  schema: z.ZodType<TOut, z.ZodTypeDef, unknown>,
  data: unknown,
): TOut {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new BadRequestException({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: t('err.validation-failed'),
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }
  return parsed.data;
}

export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}
