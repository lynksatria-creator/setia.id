import { app } from '@azure/functions';
import { studioVideoUploadSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('uploadStudioVideo', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'studio/videos',
  handler: async (request, context) => {
    try {
      const user = await requireUser(request);
      const input = await validateBody(request, studioVideoUploadSchema);
      return { status: 201, jsonBody: { video: await getServices().videos.upload(user.id, input) } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
