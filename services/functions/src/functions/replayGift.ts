import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('replayGift', { methods: ['POST'], authLevel: 'anonymous', route: 'gifts/{id}/replay', handler: async (request, context) => {
  try { const user = await requireUser(request); return { status: 200, jsonBody: await getServices().gifts.replay(user.id, request.params.id ?? '') }; }
  catch (error) { return handleError(error, context); }
} });
