import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('todayGifts', { methods: ['GET'], authLevel: 'anonymous', route: 'gifts/today', handler: async (request, context) => {
  try { const user = await requireUser(request); return { status: 200, jsonBody: await getServices().gifts.today(user.id) }; }
  catch (error) { return handleError(error, context); }
} });
