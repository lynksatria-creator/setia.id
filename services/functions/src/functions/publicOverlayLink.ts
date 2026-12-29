import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('publicOverlayLink', { methods: ['GET'], authLevel: 'anonymous', route: 'public/overlay-link', handler: async (request, context) => {
  try {
    const user = await requireUser(request);
    const token = await getServices().publicOverlay.getToken(user.id);
    return { status: 200, jsonBody: { token } };
  } catch (error) { return handleError(error, context); }
} });
