import { app } from '@azure/functions';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import { handleError } from '../errors/errorHandler.js';
import { getServices } from '../services/registry.js';

app.http('publicOverlayStudioVideo', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'public/overlay/{token}/videos/{videoId}',
  handler: async (request, context) => {
    try {
      const token = request.params.token;
      const videoId = z.uuid().safeParse(request.params.videoId);
      if (!token) throw new AppError(400, 'BAD_REQUEST', 'Public overlay token is required.');
      if (!videoId.success) throw new AppError(400, 'BAD_REQUEST', 'A valid video id is required.');
      const video = await getServices().publicOverlay.getStudioVideo(token, videoId.data);
      return {
        status: 200,
        headers: {
          'content-type': video.contentType,
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff'
        },
        body: video.data
      };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
