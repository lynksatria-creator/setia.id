import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('playQueueItemToOverlay', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'queue/{id}/play',
  handler: async (request, context) => {
    try {
      const user = await requireUser(request);
      const gift = await getServices().queue.playToOverlay(user.id, request.params.id ?? '');
      return { status: 200, jsonBody: { gift } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
