import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('getSettings', { methods: ['GET'], authLevel: 'anonymous', route: 'settings', handler: async (request, context) => {
  try { const user = await requireUser(request); return { status: 200, jsonBody: { settings: await getServices().settings.get(user.id) } }; }
  catch (error) { return handleError(error, context); }
} });
