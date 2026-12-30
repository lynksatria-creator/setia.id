import { app } from '@azure/functions';
import { passwordLoginSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('login', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/login',
  handler: async (request, context) => {
    try {
      const input = await validateBody(request, passwordLoginSchema);
      return { status: 200, jsonBody: await getServices().auth.login(input.email, input.password) };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
