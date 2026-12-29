import type { HttpResponseInit, InvocationContext } from '@azure/functions';
import { ZodError } from 'zod';
import { AppError } from './AppError.js';

export function handleError(error: unknown, context: InvocationContext): HttpResponseInit {
  if (error instanceof ZodError) {
    return { status: 400, jsonBody: { error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: { issues: error.issues } } } };
  }
  if (error instanceof AppError) {
    return { status: error.statusCode, jsonBody: { error: { code: error.code, message: error.message, details: error.details } } };
  }
  context.error(error);
  return { status: 500, jsonBody: { error: { code: 'INTERNAL_ERROR', message: 'Internal server error', details: null } } };
}
