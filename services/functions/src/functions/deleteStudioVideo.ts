import { app } from '@azure/functions';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('deleteStudioVideo', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'studio/videos/{id}',
  handler: async (request, context) => {
    try {
      const user = await requireUser(request);
      const id = z.uuid().safeParse(request.params.id);
      if (!id.success) throw new AppError(400, 'BAD_REQUEST', 'A valid video id is required.');
      await getServices().videos.remove(user.id, id.data);
      return { status: 200, jsonBody: { deleted: true } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
