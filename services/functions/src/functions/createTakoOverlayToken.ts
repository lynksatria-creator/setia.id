import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('createTakoOverlayToken', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'integrations/tako/overlay-token',
  handler: async (request, context) => {
    try {
      const user = await requireUser(request);
      const token = await getServices().settings.createTakoOverlayToken(user.id);
      return { status: 200, jsonBody: { token } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
