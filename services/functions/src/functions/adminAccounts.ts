import { app } from '@azure/functions';
import { AppError } from '../errors/AppError.js';
import { handleError } from '../errors/errorHandler.js';
import { requireUser } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('adminAccounts', { methods: ['GET'], authLevel: 'anonymous', route: 'super-admin/accounts', handler: async (request, context) => {
  try {
    const user = await requireUser(request);
    if (user.role !== 'super_admin') throw new AppError(403, 'FORBIDDEN', 'Super-admin role is required');
    if (request.query.get('status') && request.query.get('status') !== 'active') throw new AppError(400, 'BAD_REQUEST', 'Only active accounts are supported');
    return { status: 200, jsonBody: await getServices().subscriptions.listActive() };
  } catch (error) { return handleError(error, context); }
} });
