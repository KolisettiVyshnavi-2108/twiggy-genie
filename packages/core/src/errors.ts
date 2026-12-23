import type { ErrorCode, StructuredError } from '@twiggy/shared';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly suggestion: string;
  public readonly httpStatus: number;

  constructor(code: ErrorCode, message: string, suggestion: string, httpStatus = 400) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.suggestion = suggestion;
    this.httpStatus = httpStatus;
  }

  toStructured(): StructuredError {
    return {
      code: this.code,
      message: this.message,
      suggestion: this.suggestion,
    };
  }
}

export function toStructuredError(err: unknown): { status: number; body: StructuredError } {
  if (err instanceof AppError) {
    return { status: err.httpStatus, body: err.toStructured() };
  }
  return {
    status: 500,
    body: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
      suggestion: 'Please try again in a moment.',
    },
  };
}
