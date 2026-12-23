import type { ErrorRequestHandler } from 'express';
import { toStructuredError } from '@twiggy/core';

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const { status, body } = toStructuredError(err);
  if (status >= 500) {
    console.error('[API Error]', err);
  }
  res.status(status).json(body);
};
