import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('testAlertToOverlay', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'queue/test-alert',
  handler: async (request, context) => {
    try {
      const user = await requireUser(request);
      const gift = await getServices().queue.testToOverlay(user.id);
      return { status: 200, jsonBody: { gift } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
