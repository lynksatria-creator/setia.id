import { app } from '@azure/functions';
import { otpRequestSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('requestOtp', { methods: ['POST'], authLevel: 'anonymous', route: 'auth/otp/request', handler: async (request, context) => {
  try { const input = await validateBody(request, otpRequestSchema); return { status: 200, jsonBody: await getServices().auth.requestOtp(input.email) }; }
  catch (error) { return handleError(error, context); }
} });
