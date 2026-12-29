import { app } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { AppError } from '../errors/AppError.js';
import { getServices } from '../services/registry.js';

app.http('publicOverlayData', { methods: ['GET'], authLevel: 'anonymous', route: 'public/overlay/{token}', handler: async (request, context) => {
  try {
    const token = request.params.token;
    if (!token) throw new AppError(400, 'BAD_REQUEST', 'Public overlay token is required');
    return { status: 200, jsonBody: await getServices().publicOverlay.getData(token) };
  } catch (error) { return handleError(error, context); }
} });
