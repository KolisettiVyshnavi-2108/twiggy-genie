import { z } from 'zod';

export const ErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'RESTAURANT_CLOSED',
  'ALLERGEN_CONFLICT',
  'DIET_MISMATCH',
  'MISSING_SAFETY_DATA',
  'DIFFERENT_RESTAURANT_CART',
  'EMPTY_CART',
  'BUDGET_EXCEEDED',
  'CONFIRMATION_INVALID',
  'CONFIRMATION_EXPIRED',
  'CONFIRMATION_ALREADY_USED',
  'CONFIRMATION_MISMATCH',
  'HIGH_VALUE_CONFIRMATION_REQUIRED',
  'CANNOT_CANCEL',
  'INTERNAL_ERROR',
]);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const StructuredErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  suggestion: z.string(),
});

export type StructuredError = z.infer<typeof StructuredErrorSchema>;
