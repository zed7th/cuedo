import { expect, test } from 'bun:test';
import { CUEDO_VERSION } from '@cuedo/shared';
import { createTestServer } from './helpers.ts';

test('实例报告自身版本，旧的安装地址返回 404 并且不回落到 SPA', async () => {
  const server = createTestServer();
  try {
    const { app } = server;
    const health = await app.request('/api/v1/health');
    expect(await health.json()).toMatchObject({ version: CUEDO_VERSION });
    for (const path of ['/install.sh', '/install.ps1']) {
      const res = await app.request(path);
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).not.toContain('text/html');
    }
  } finally {
    server.cleanup();
  }
});
