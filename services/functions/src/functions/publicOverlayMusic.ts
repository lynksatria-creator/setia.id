import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { AppError } from '../errors/AppError.js';
import { getServices } from '../services/registry.js';

app.http('publicOverlayMusic', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'public/overlay/{token}/music/{trackId}',
  handler: async (request, context) => {
    try {
      const token = request.params.token;
      const trackId = request.params.trackId;
      if (!token || !trackId) throw new AppError(400, 'BAD_REQUEST', 'Overlay token and audio track id are required');
      const track = await getServices().publicOverlay.getMusicTrack(token, trackId);
      return {
        status: 200,
        headers: {
          'content-type': track.contentType,
          'cache-control': 'public, max-age=300'
        },
        body: track.data
      };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
