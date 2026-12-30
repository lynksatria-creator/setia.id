import { app } from '@azure/functions';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('readStudioVideo', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'studio/videos/{id}',
  handler: async (request, context) => {
    try {
      const user = await requireUser(request);
      const id = z.uuid().safeParse(request.params.id);
      if (!id.success) throw new AppError(400, 'BAD_REQUEST', 'A valid video id is required.');
      const { clip, data } = await getServices().videos.read(user.id, id.data);
      return {
        status: 200,
        headers: {
          'content-type': clip.contentType,
          'content-length': String(data.length),
          'content-disposition': 'inline',
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff'
        },
        body: data
      };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
