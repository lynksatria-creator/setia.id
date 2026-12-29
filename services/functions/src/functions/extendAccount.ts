import { app } from '@azure/functions';
import { adminExtensionSchema } from '../../../shared/schemas/validation.js';
import { AppError } from '../errors/AppError.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser, validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('extendAccount', { methods: ['POST'], authLevel: 'anonymous', route: 'super-admin/accounts/{id}/extend', handler: async (request, context) => {
  try {
    const user = await requireUser(request);
    if (user.role !== 'super_admin') throw new AppError(403, 'FORBIDDEN', 'Super-admin role is required');
    const input = await validateBody(request, adminExtensionSchema);
    if (!request.params.id) throw new AppError(400, 'BAD_REQUEST', 'Account id is required');
    return { status: 200, jsonBody: await getServices().subscriptions.extend(request.params.id, user, input.term, input.reason) };
  } catch (error) { return handleError(error, context); }
} });
