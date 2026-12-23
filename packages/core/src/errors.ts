import { ZodError } from 'zod';
import type { ErrorCode, StructuredErrorBody } from '@twiggy/shared';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly suggestion: string;
  readonly status: number;

  constructor(code: ErrorCode, message: string, suggestion: string, status = 400) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.suggestion = suggestion;
    this.status = status;
  }
}

export function toStructuredError(err: unknown): { status: number; body: StructuredErrorBody } {
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: {
        code: err.code,
        message: err.message,
        suggestion: err.suggestion,
      },
    };
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const path = first?.path?.join('.') || 'input';
    return {
      status: 400,
      body: {
        code: 'VALIDATION_ERROR',
        message: `Invalid ${path}: ${first?.message ?? 'validation failed'}.`,
        suggestion: 'Check the request fields and types and retry.',
      },
    };
  }
  return {
    status: 500,
    body: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
      suggestion: 'Please retry in a moment.',
    },
  };
}
