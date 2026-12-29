import { app } from '@azure/functions';
import { audioUploadSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('uploadAlertMusic', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'music/tracks',
  handler: async (request, context) => {
    try {
      const user = await requireUser(request);
      const input = await validateBody(request, audioUploadSchema);
      const track = await getServices().audio.upload(user.id, input);
      return { status: 201, jsonBody: { track } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
