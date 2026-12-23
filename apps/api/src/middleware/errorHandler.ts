import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { toStructuredError } from '@twiggy/core';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: `Invalid request: ${details}`,
      suggestion: 'Check the request fields and retry.',
    });
    return;
  }

  const { status, body } = toStructuredError(err);
  if (status >= 500) {
    console.error('[api error]', err);
  }
  res.status(status).json(body);
}
