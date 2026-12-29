import { app } from '@azure/functions';
import { queueActionSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('updateQueue', { methods: ['PATCH'], authLevel: 'anonymous', route: 'queue/{id}', handler: async (request, context) => {
  try {
    const user = await requireUser(request);
    const id = request.params.id;
    if (!id) return { status: 400, jsonBody: { error: { code: 'BAD_REQUEST', message: 'Queue item id is required', details: null } } };
    const input = await validateBody(request, queueActionSchema);
    return { status: 200, jsonBody: await getServices().queue.update(user.id, id, input.action) };
  } catch (error) { return handleError(error, context); }
} });
