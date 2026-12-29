import { app } from '@azure/functions';
import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { queueActionSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

async function updateQueue(request: HttpRequest, context: InvocationContext, id?: string): Promise<HttpResponseInit> {
  try {
    const user = await requireUser(request);
    const input = await validateBody(request, queueActionSchema);
    if (!id && input.action !== 'pause' && input.action !== 'resume') {
      return { status: 400, jsonBody: { error: { code: 'BAD_REQUEST', message: 'Queue item id is required', details: null } } };
    }
    return { status: 200, jsonBody: await getServices().queue.update(user.id, id ?? '', input.action) };
  } catch (error) { return handleError(error, context); }
}

app.http('updateQueue', {
  methods: ['PATCH'],
  authLevel: 'anonymous',
  route: 'queue',
  handler: (request, context) => updateQueue(request, context)
});

app.http('updateQueueItem', {
  methods: ['PATCH'],
  authLevel: 'anonymous',
  route: 'queue/{id}',
  handler: (request, context) => updateQueue(request, context, request.params.id)
});
