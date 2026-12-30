import { app } from '@azure/functions';
import { takoOverlayEventSchema } from '../../../shared/schemas/validation.js';
import { AppError } from '../errors/AppError.js';
import { handleError } from '../errors/errorHandler.js';
import { getServices } from '../services/registry.js';
import { isValidTakoAccountId } from '../services/takoWebhook.js';

app.http('receiveTakoOverlayEvent', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'integrations/tako/overlay-event/{accountId}',
  handler: async (request, context) => {
    try {
      const accountId = request.params.accountId;
      if (!accountId || !isValidTakoAccountId(accountId)) {
        throw new AppError(401, 'UNAUTHORIZED', 'Invalid Tako overlay token');
      }

      const body = await request.text();
      if (Buffer.byteLength(body, 'utf8') > 64 * 1024) {
        throw new AppError(413, 'BAD_REQUEST', 'Tako overlay event exceeds the size limit');
      }

      let payload: unknown;
      try {
        payload = JSON.parse(body);
      } catch {
        throw new AppError(400, 'BAD_REQUEST', 'A valid JSON request body is required');
      }

      const parsed = takoOverlayEventSchema.safeParse(payload);
      if (!parsed.success) {
        throw new AppError(400, 'BAD_REQUEST', 'Tako overlay event data is invalid');
      }

      const services = getServices();
      await services.settings.verifyTakoOverlayToken(accountId, parsed.data.token);
      const settings = await services.settings.get(accountId);
      if (settings.integration?.takoEventForwardingEnabled === false) {
        return { status: 202, jsonBody: { received: true, ignored: 'forwarding_disabled' } };
      }
      const gift = await services.gifts.receive(accountId, parsed.data.event);
      return { status: 202, jsonBody: { received: true, giftId: gift.id } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
