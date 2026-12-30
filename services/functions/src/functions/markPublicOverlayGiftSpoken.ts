import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { AppError } from '../errors/AppError.js';
import { getServices } from '../services/registry.js';

app.http('markPublicOverlayGiftSpoken', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'public/overlay/{token}/gifts/{giftId}/spoken',
  handler: async (request, context) => {
    try {
      const token = request.params.token;
      const giftId = request.params.giftId;
      if (!token || !giftId) throw new AppError(400, 'BAD_REQUEST', 'Overlay token and gift id are required');
      const updated = await getServices().publicOverlay.markGiftSpoken(token, giftId);
      return { status: 200, jsonBody: { updated } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
