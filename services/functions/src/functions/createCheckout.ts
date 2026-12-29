import { app } from '@azure/functions';
import { checkoutSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('createCheckout', { methods: ['POST'], authLevel: 'anonymous', route: 'payments/midtrans/checkout', handler: async (request, context) => {
  try { const user = await requireUser(request); const input = await validateBody(request, checkoutSchema); return { status: 200, jsonBody: await getServices().subscriptions.checkout(user, input.subscriptionId) }; }
  catch (error) { return handleError(error, context); }
} });
