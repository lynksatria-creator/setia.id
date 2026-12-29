import { app } from '@azure/functions';
import { getServices } from '../services/registry.js';

app.http('health', {
  methods: ['GET'], authLevel: 'anonymous', route: 'health',
  handler: async () => {
    const services = await getServices().healthCheck();
    const healthy = services.database && services.storage;
    return { status: healthy ? 200 : 503, jsonBody: { status: healthy ? 'healthy' : 'degraded', services } };
  }
});
