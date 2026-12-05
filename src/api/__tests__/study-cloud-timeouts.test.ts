import { afterEach, expect, it, vi } from 'vitest';

import { cloudGetState, cloudLogin } from '../study-cloud';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function slowFetch(url: string, init?: RequestInit, delay = 7_000) {
  await new Promise((resolve) => setTimeout(resolve, delay));
  expect(init?.signal?.aborted).toBe(false);

  const payload = String(url).endsWith('/api/state')
    ? { state: '{}', updatedAt: '2026-12-05T00:00:00.000Z', revision: 2 }
    : {
        token: 'test-token',
        expiresAt: '2027-01-04T00:00:00.000Z',
        user: { id: 'u1', username: '测试同学', isAdmin: false },
      };

  return new Response(JSON.stringify(payload), {
    status: String(url).endsWith('/api/state') ? 200 : 200,
    headers: { 'content-type': 'application/json' },
  });
}

it('登录请求超过 6 秒仍会等待云端完成', async () => {
  vi.stubGlobal('fetch', vi.fn(slowFetch));

  await expect(cloudLogin('测试同学', 'password123')).resolves.toMatchObject({
    token: 'test-token',
    user: { id: 'u1', username: '测试同学' },
  });
}, 15_000);

it('状态读取超过 6 秒仍会等待云端完成', async () => {
  vi.stubGlobal('fetch', vi.fn(slowFetch));

  await expect(cloudGetState('test-token')).resolves.toMatchObject({
    revision: 2,
  });
}, 15_000);
