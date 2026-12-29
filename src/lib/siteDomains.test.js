import { expect, test } from 'vitest';
import { getRootRouteForHost } from './siteDomains';

test('routes the LIVE alert subdomain to its dashboard without changing the main site root', () => {
  expect(getRootRouteForHost('allert.auroramedia.online')).toBe('/live');
  expect(getRootRouteForHost('auroramedia.online')).toBe('/');
});
