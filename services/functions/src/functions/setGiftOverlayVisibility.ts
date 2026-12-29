import { app } from '@azure/functions';
import { giftOverlayVisibilitySchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('setGiftOverlayVisibility', {
  methods: ['PATCH'],
  authLevel: 'anonymous',
  route: 'gifts/{id}/overlay',
  handler: async (request, context) => {
    try {
      const user = await requireUser(request);
      const input = await validateBody(request, giftOverlayVisibilitySchema);
      const gift = await getServices().gifts.setOverlayVisibility(user.id, request.params.id ?? '', input.visible);
      return { status: 200, jsonBody: { gift } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
