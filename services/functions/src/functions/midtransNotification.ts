import { app } from '@azure/functions';
import { midtransNotificationSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('midtransNotification', { methods: ['POST'], authLevel: 'anonymous', route: 'payments/midtrans/notification', handler: async (request, context) => {
  try { const input = await validateBody(request, midtransNotificationSchema); await getServices().subscriptions.notify(input); return { status: 200, jsonBody: { received: true } }; }
  catch (error) { return handleError(error, context); }
} });
