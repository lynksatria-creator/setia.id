import type { ApiClient } from './types';
import { liveClient } from './liveClient';

export { getLiveOverlayWebhookUrl, getTakoOverlayEventUrl } from './liveClient';

export const api: ApiClient = liveClient;
export const signOutUser = (): void => {
  window.localStorage.removeItem('setia-live-session');
  window.localStorage.removeItem('setia-live-user');
};
export type * from './types';
