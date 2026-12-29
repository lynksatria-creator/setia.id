import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('currentSubscription', { methods: ['GET'], authLevel: 'anonymous', route: 'subscriptions/current', handler: async (request, context) => {
  try { return { status: 200, jsonBody: await getServices().subscriptions.current(await requireUser(request)) }; }
  catch (error) { return handleError(error, context); }
} });
