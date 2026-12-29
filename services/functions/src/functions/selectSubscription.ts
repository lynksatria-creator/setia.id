import { app } from '@azure/functions';
import { planSelectionSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('selectSubscription', { methods: ['POST'], authLevel: 'anonymous', route: 'subscriptions/select', handler: async (request, context) => {
  try { const user = await requireUser(request); const input = await validateBody(request, planSelectionSchema); return { status: 200, jsonBody: await getServices().subscriptions.select(user, input.planId) }; }
  catch (error) { return handleError(error, context); }
} });
