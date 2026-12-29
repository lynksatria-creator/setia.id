import type { HttpRequest } from '@azure/functions';
import type { ZodType } from 'zod';
import { AppError } from '../errors/AppError.js';
import { getServices } from '../services/registry.js';

export async function validateBody<T>(request: HttpRequest, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try { body = await request.json(); }
  catch { throw new AppError(400, 'BAD_REQUEST', 'A valid JSON request body is required'); }
  return schema.parse(body);
}

export async function requireUser(request: HttpRequest) {
  return getServices().auth.authenticate(request.headers.get('authorization')?.replace(/^Bearer\s+/i, ''));
}

export function queryInteger(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = value === null ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new AppError(400, 'BAD_REQUEST', 'Invalid pagination limit');
  return parsed;
}
