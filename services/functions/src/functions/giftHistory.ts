import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { queryInteger, requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('giftHistory', { methods: ['GET'], authLevel: 'anonymous', route: 'gifts/history', handler: async (request, context) => {
  try {
    const user = await requireUser(request);
    const limit = queryInteger(request.query.get('limit'), 50, 1, 100);
    return { status: 200, jsonBody: await getServices().gifts.history(user.id, limit, request.query.get('cursor') ?? undefined) };
  } catch (error) { return handleError(error, context); }
} });
