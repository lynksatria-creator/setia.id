import { app } from '@azure/functions';
import { otpVerifySchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('verifyOtp', { methods: ['POST'], authLevel: 'anonymous', route: 'auth/otp/verify', handler: async (request, context) => {
  try { const input = await validateBody(request, otpVerifySchema); return { status: 200, jsonBody: await getServices().auth.verifyOtp(input.email, input.code) }; }
  catch (error) { return handleError(error, context); }
} });
