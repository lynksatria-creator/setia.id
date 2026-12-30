import { app } from '@azure/functions';
import { giftArchiveImportSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('importGiftToArchive', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'gifts/archive-import',
  handler: async (request, context) => {
    try {
      const user = await requireUser(request);
      const input = await validateBody(request, giftArchiveImportSchema);
      const gift = await getServices().gifts.archiveImport(user.id, input);
      return { status: 201, jsonBody: { gift } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
