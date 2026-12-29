import { app } from '@azure/functions';
import { giftEventSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('receiveOverlayEvent', { methods: ['POST'], authLevel: 'anonymous', route: 'gifts/overlay-event', handler: async (request, context) => {
  try { const user = await requireUser(request); const input = await validateBody(request, giftEventSchema); return { status: 200, jsonBody: { gift: await getServices().gifts.receive(user.id, input) } }; }
  catch (error) { return handleError(error, context); }
} });
