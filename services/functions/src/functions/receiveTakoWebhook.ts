import { app } from '@azure/functions';
import { AppError } from '../errors/AppError.js';
import { handleError } from '../errors/errorHandler.js';
import { getServices } from '../services/registry.js';
import { isValidTakoAccountId, mapTakoWebhookPayload } from '../services/takoWebhook.js';

app.http('receiveTakoWebhook', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'integrations/tako/webhook/{accountId}',
  handler: async (request, context) => {
    try {
      const accountId = request.params.accountId;
      if (!accountId || !isValidTakoAccountId(accountId)) {
        throw new AppError(401, 'UNAUTHORIZED', 'Invalid Tako webhook signature');
      }

      const body = await request.text();
      if (Buffer.byteLength(body, 'utf8') > 256 * 1024) {
        throw new AppError(413, 'BAD_REQUEST', 'Webhook body exceeds the size limit');
      }

      let webhookBody: unknown;
      try {
        webhookBody = JSON.parse(body);
      } catch {
        throw new AppError(400, 'BAD_REQUEST', 'A valid JSON webhook body is required');
      }

      const serializedBody = JSON.stringify(webhookBody);
      if (serializedBody === undefined) {
        throw new AppError(400, 'BAD_REQUEST', 'A valid JSON webhook body is required');
      }

      await getServices().settings.verifyTakoWebhookSignature(
        accountId,
        serializedBody,
        request.headers.get('x-tako-signature')
      );

      const giftInput = mapTakoWebhookPayload(webhookBody);
      if (!giftInput) {
        return { status: 200, jsonBody: { received: true, ignored: 'not_a_gift' } };
      }

      const gift = await getServices().gifts.receive(accountId, giftInput);
      return { status: 200, jsonBody: { gift } };
    } catch (error) {
      return handleError(error, context);
    }
  }
});
