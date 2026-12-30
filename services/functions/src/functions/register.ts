import { app } from '@azure/functions';
import { registrationSchema } from '../../../shared/schemas/validation.js';
import { handleError } from '../errors/errorHandler.js';
import { validateBody } from '../middleware/http.js';
import { getServices } from '../services/registry.js';

app.http('register', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/register',
  handler: async (request, context) => {
    try {
      const input = await validateBody(request, registrationSchema);
      return {
        status: 200,
        jsonBody: await getServices().auth.register(input.name, input.email, input.password)
      };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
