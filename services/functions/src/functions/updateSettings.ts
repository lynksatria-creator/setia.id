import { app } from '@azure/functions';
import { settingsSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('updateSettings', { methods: ['PUT'], authLevel: 'anonymous', route: 'settings', handler: async (request, context) => {
  try { const user = await requireUser(request); const input = await validateBody(request, settingsSchema); return { status: 200, jsonBody: { settings: await getServices().settings.update(user.id, input) } }; }
  catch (error) { return handleError(error, context); }
} });
