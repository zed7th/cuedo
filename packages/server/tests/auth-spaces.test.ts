import { afterEach, describe, expect, test } from 'bun:test';
import {
  createTestServer,
  extractSessionCookie,
  reqJson,
  setupAdmin,
  type TestServerHandle,
} from './helpers.ts';

let handle: TestServerHandle | null = null;

afterEach(() => {
  handle?.cleanup();
  handle = null;
});

describe('认证、免 SMTP 邀请、空间隔离与配置覆盖', () => {
  test('首次初始化、重复 setup 拦截、登录登出与健康检查', async () => {
    handle = createTestServer();
    const { app } = handle;

    // 初始化前 health 返回 needs_setup: true
    const healthBefore = await (await reqJson(app, '/api/v1/health')).json();
    expect(healthBefore).toMatchObject({
      status: 'ok',
      needs_setup: true,
      llm_configured: false,
      storage_driver: 'local',
    });

    // 首次 setup 成功并自动签发 Cookie
    const { res: setupRes, cookie, actor, space } = await setupAdmin(app);
    expect(setupRes.status).toBe(201);
    expect(cookie).toContain('cuedo_session=');
    expect(actor.handle).toBe('zed');
    expect(space.slug).toBe('inbox');

    // 第二次 setup 返回 409 ALREADY_INITIALIZED
    const dupRes = await reqJson(app, '/api/v1/auth/setup', {
      method: 'POST',
      body: { handle: 'other', name: 'Other', password: 'password123' },
    });
    expect(dupRes.status).toBe(409);
    const dupJson = (await dupRes.json()) as { error: { code: string } };
    expect(dupJson.error.code).toBe('ALREADY_INITIALIZED');

    // 初始化后 health 变为 needs_setup: false
    const healthAfter = (await (
      await reqJson(app, '/api/v1/health')
    ).json()) as { needs_setup: boolean };
    expect(healthAfter.needs_setup).toBe(false);

    // /auth/me 使用 Cookie 鉴权成功
    const meRes = await reqJson(app, '/api/v1/auth/me', { cookie });
    expect(meRes.status).toBe(200);
    const meData = (await meRes.json()) as {
      actor: { handle: string };
      spaces: Array<{ slug: string; my_role: string }>;
      cue_summary: { cue_count: number; doing_count: number };
    };
    expect(meData.actor.handle).toBe('zed');
    expect(meData.spaces).toHaveLength(1);
    expect(meData.spaces[0]?.my_role).toBe('owner');
    expect(meData.cue_summary).toEqual({ cue_count: 0, doing_count: 0 });

    // 错密码登录返回 401
    const badLogin = await reqJson(app, '/api/v1/auth/login', {
      method: 'POST',
      body: { handle: 'zed', password: 'wrong-password' },
    });
    expect(badLogin.status).toBe(401);

    // 正确密码登录获取新 Cookie
    const goodLogin = await reqJson(app, '/api/v1/auth/login', {
      method: 'POST',
      body: { handle: 'zed', password: 'password123' },
    });
    expect(goodLogin.status).toBe(200);
    expect(extractSessionCookie(goodLogin)).toContain('cuedo_session=');

    // logout 清除 Cookie
    const logoutRes = await reqJson(app, '/api/v1/auth/logout', {
      method: 'POST',
      cookie,
    });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  test('免 SMTP 邀请链接：创建、公开查询、一键注册登录加入、次数上限与 owner 保护', async () => {
    handle = createTestServer();
    const { app } = handle;
    const { cookie: ownerCookie, actor: owner, space } = await setupAdmin(app);

    // 创建 max_uses = 1 的邀请链接
    const inviteRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/invites`,
      {
        method: 'POST',
        cookie: ownerCookie,
        body: { role: 'member', max_uses: 1, expires_in_hours: 24 },
      },
    );
    expect(inviteRes.status).toBe(201);
    const { invite } = (await inviteRes.json()) as {
      invite: { id: string; token: string; invite_url: string };
    };
    expect(invite.token.length).toBeGreaterThan(10);
    expect(invite.invite_url).toContain(`/invite/${invite.token}`);

    // 未登录公开查询邀请信息
    const pubRes = await reqJson(app, `/api/v1/invites/${invite.token}`);
    expect(pubRes.status).toBe(200);
    const pubData = (await pubRes.json()) as {
      valid: boolean;
      already_authenticated: boolean;
      space: { slug: string };
    };
    expect(pubData.valid).toBe(true);
    expect(pubData.already_authenticated).toBe(false);
    expect(pubData.space.slug).toBe('inbox');

    // 新人类用户免邮箱一键注册登录并加入空间
    const acceptRes = await reqJson(
      app,
      `/api/v1/invites/${invite.token}/accept`,
      {
        method: 'POST',
        body: { handle: 'alice', name: 'Alice', password: 'alicepassword' },
      },
    );
    expect(acceptRes.status).toBe(200);
    const aliceCookie = extractSessionCookie(acceptRes);
    expect(aliceCookie).toContain('cuedo_session=');
    const accepted = (await acceptRes.json()) as {
      actor: { id: string; handle: string };
      member: { role: string };
    };
    expect(accepted.actor.handle).toBe('alice');
    expect(accepted.member.role).toBe('member');

    // 达到 max_uses=1 后再查询即失效
    const pubAfter = (await (
      await reqJson(app, `/api/v1/invites/${invite.token}`)
    ).json()) as { valid: boolean };
    expect(pubAfter.valid).toBe(false);

    // Alice 能访问该空间，但作为 member 无法修改空间信息
    const aliceDetail = await reqJson(app, `/api/v1/spaces/${space.id}`, {
      cookie: aliceCookie,
    });
    expect(aliceDetail.status).toBe(200);

    const alicePatch = await reqJson(app, `/api/v1/spaces/${space.slug}`, {
      method: 'PATCH',
      cookie: aliceCookie,
      body: { name: 'Hacked' },
    });
    expect(alicePatch.status).toBe(403);

    // 保护最后一名 owner：禁止降级与禁止移除
    const demoteRes = await reqJson(
      app,
      `/api/v1/spaces/${space.id}/members/${owner.id}`,
      {
        method: 'PATCH',
        cookie: ownerCookie,
        body: { role: 'member' },
      },
    );
    expect(demoteRes.status).toBe(409);

    const removeLastOwner = await reqJson(
      app,
      `/api/v1/spaces/${space.id}/members/${owner.id}`,
      {
        method: 'DELETE',
        cookie: ownerCookie,
      },
    );
    expect(removeLastOwner.status).toBe(409);
  });

  test('Scoped Agent API Token 空间白名单交集硬隔离与吊销', async () => {
    handle = createTestServer();
    const { app } = handle;
    const { cookie: ownerCookie, actor: owner, space: spaceA } = await setupAdmin(app);

    // 新建 Space B 与 Space C
    const spaceB = (
      (await (
        await reqJson(app, '/api/v1/spaces', {
          method: 'POST',
          cookie: ownerCookie,
          body: { name: 'Backend Core', slug: 'backend' },
        })
      ).json()) as { space: { id: string; slug: string } }
    ).space;

    const spaceC = (
      (await (
        await reqJson(app, '/api/v1/spaces', {
          method: 'POST',
          cookie: ownerCookie,
          body: { name: 'Secret Ops', slug: 'ops' },
        })
      ).json()) as { space: { id: string; slug: string } }
    ).space;

    // 创建归属 zed 的 Agent @cc
    const agentRes = await reqJson(app, '/api/v1/actors/agents', {
      method: 'POST',
      cookie: ownerCookie,
      body: { handle: 'cc', name: 'Claude Code', description: '后端开发助手' },
    });
    expect(agentRes.status).toBe(201);
    const { actor: cc } = (await agentRes.json()) as {
      actor: { id: string; handle: string; owner_id: string };
    };
    expect(cc.owner_id).toBe(owner.id);

    // 将 @cc 加入 Space A 与 Space B（不加入 Space C）
    await reqJson(app, `/api/v1/spaces/${spaceA.id}/members`, {
      method: 'POST',
      cookie: ownerCookie,
      body: { handle: 'cc', role: 'member' },
    });
    await reqJson(app, `/api/v1/spaces/${spaceB.slug}/members`, {
      method: 'POST',
      cookie: ownerCookie,
      body: { actor_id: cc.id, role: 'member' },
    });

    // 为 @cc 签发白名单限定在 [spaceA.id, spaceC.id] 的 Token：
    // 交集应仅剩 spaceA（spaceB 被 Token 白名单拦截，spaceC 被成员身份拦截）
    const tokRes = await reqJson(app, '/api/v1/tokens', {
      method: 'POST',
      cookie: ownerCookie,
      body: {
        actor_id: cc.id,
        name: 'Scoped CC Token',
        allowed_space_ids: [spaceA.id, spaceC.id],
      },
    });
    expect(tokRes.status).toBe(201);
    const tokData = (await tokRes.json()) as {
      plain_token: string;
      token_info: { id: string; token_prefix: string };
    };
    expect(tokData.plain_token.startsWith('cd_')).toBe(true);
    expect(tokData.token_info.token_prefix).toBe(tokData.plain_token.slice(0, 11));

    // Token 列表脱敏，不含 plain_token 或 token_hash
    const listTokRes = await reqJson(app, '/api/v1/tokens', {
      cookie: ownerCookie,
    });
    const listTokJson = (await listTokRes.json()) as {
      tokens: Array<Record<string, unknown>>;
    };
    expect(listTokJson.tokens).toHaveLength(1);
    expect(listTokJson.tokens[0]?.plain_token).toBeUndefined();
    expect(listTokJson.tokens[0]?.token_hash).toBeUndefined();

    // Agent 可见空间列表仅含 spaceA
    const agentSpacesRes = await reqJson(app, '/api/v1/spaces', {
      token: tokData.plain_token,
    });
    const agentSpaces = (await agentSpacesRes.json()) as {
      spaces: Array<{ id: string }>;
    };
    expect(agentSpaces.spaces.map((s) => s.id)).toEqual([spaceA.id]);

    // 访问 Space A（支持 id 与 slug）放行
    expect(
      (
        await reqJson(app, `/api/v1/spaces/${spaceA.slug}/items`, {
          token: tokData.plain_token,
        })
      ).status,
    ).toBe(200);

    // 访问 Space B 返回 403 FORBIDDEN_SPACE
    const denyB = await reqJson(app, `/api/v1/spaces/${spaceB.slug}/items`, {
      token: tokData.plain_token,
    });
    expect(denyB.status).toBe(403);
    expect(((await denyB.json()) as { error: { code: string } }).error.code).toBe(
      'FORBIDDEN_SPACE',
    );

    // 访问 Space C（虽然在 Token 白名单内，但 Agent 非成员）同样 403 FORBIDDEN_SPACE
    const denyC = await reqJson(app, `/api/v1/spaces/${spaceC.id}/items`, {
      token: tokData.plain_token,
    });
    expect(denyC.status).toBe(403);

    // Agent 禁止操作人类专属配置接口
    const denySettings = await reqJson(app, '/api/v1/settings', {
      token: tokData.plain_token,
    });
    expect(denySettings.status).toBe(403);

    // 吊销 Token 后立刻返回 401
    const revokeRes = await reqJson(
      app,
      `/api/v1/tokens/${tokData.token_info.id}`,
      {
        method: 'DELETE',
        cookie: ownerCookie,
      },
    );
    expect(revokeRes.status).toBe(200);

    const afterRevoke = await reqJson(app, '/api/v1/spaces', {
      token: tokData.plain_token,
    });
    expect(afterRevoke.status).toBe(401);
  });

  test('系统设置：环境变量优先覆盖、标记 env_overridden 与敏感密钥脱敏', async () => {
    handle = createTestServer({
      env: {
        CUEDO_LLM_MODEL: 'deepseek-chat',
        CUEDO_LLM_API_KEY: 'sk-super-secret-env',
      },
    });
    const { app } = handle;
    const { cookie } = await setupAdmin(app);

    const getRes = await reqJson(app, '/api/v1/settings', { cookie });
    expect(getRes.status).toBe(200);
    const view = (await getRes.json()) as {
      instance: { name: string };
      llm: { model: string; has_api_key: boolean; api_key?: string };
      env_overridden: Record<string, boolean>;
    };
    expect(view.llm.model).toBe('deepseek-chat');
    expect(view.llm.has_api_key).toBe(true);
    expect(view.llm.api_key).toBeUndefined();
    expect(view.env_overridden['llm.model']).toBe(true);
    expect(view.env_overridden['llm.api_key']).toBe(true);
    expect(view.env_overridden['instance.name']).toBe(false);

    // 尝试修改被环境变量锁定的 llm.model（应保持环境变量值），同时修改未锁定的 instance.name
    const patchRes = await reqJson(app, '/api/v1/settings', {
      method: 'PATCH',
      cookie,
      body: {
        instance: { name: 'Zed 工作室' },
        llm: { model: 'gpt-4o-mini' },
      },
    });
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()) as {
      instance: { name: string };
      llm: { model: string };
    };
    expect(updated.instance.name).toBe('Zed 工作室');
    expect(updated.llm.model).toBe('deepseek-chat');
  });
});
