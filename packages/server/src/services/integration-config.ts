import type { SettingsService } from './settings.ts';

/** OIDC 信任边界只由环境变量决定。飞书允许使用管理员保存的实例网址。 */
export function integrationConfig(env: Record<string, string | undefined>, settings: SettingsService) {
  function origin(value: string) {
    try {
      const url = new URL(value);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
      if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
      return url.origin;
    } catch {
      return null;
    }
  }
  const publicUrl = origin(env.CUEDO_PUBLIC_URL?.trim() ?? '');
  const feishuUrl = origin(settings.get('instance.public_url').trim());
  const active = settings.get('feishu.enabled').trim().toLowerCase();
  const issuer = env.CUEDO_OIDC_ISSUER?.trim() || '';
  const clientId = env.CUEDO_OIDC_CLIENT_ID?.trim() || '';
  const clientSecret = env.CUEDO_OIDC_CLIENT_SECRET?.trim() || '';
  const authMethod = env.CUEDO_OIDC_CLIENT_AUTH?.trim() || 'client_secret_basic';
  const appId = settings.get('feishu.app_id').trim();
  const appSecret = settings.get('feishu.app_secret').trim();
  const enabled = active ? ['true', '1'].includes(active) : !!(appId && appSecret);
  const publicIssue = publicUrl ? null : '请设置 CUEDO_PUBLIC_URL 为 HTTPS 站点地址，本机可使用 HTTP。';
  let oidcIssue: string | null = null;
  if (!issuer || !clientId || (authMethod !== 'none' && !clientSecret)) {
    oidcIssue = '尚未配置 OIDC 身份提供方和客户端凭据。';
  } else if (!['client_secret_basic', 'client_secret_post', 'none'].includes(authMethod)) {
    oidcIssue = 'OIDC 客户端认证方式无效。';
  } else {
    const url = URL.parse(issuer);
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
      oidcIssue = 'OIDC Issuer 必须使用有效的 HTTPS 地址。';
  }
  return {
    publicUrl,
    oidc: {
      issuer,
      clientId,
      clientSecret,
      authMethod,
      callback: publicUrl ? publicUrl + '/api/v1/auth/oidc/callback' : null,
      name: env.CUEDO_OIDC_NAME?.trim() || 'OIDC',
      issue: oidcIssue ?? publicIssue,
    },
    feishu: {
      issuer: appId,
      appId,
      appSecret,
      enabled,
      publicUrl: feishuUrl,
      callback: feishuUrl ? feishuUrl + '/api/v1/auth/feishu/callback' : null,
      tenant: settings.get('feishu.tenant_key').trim(),
      issue: !enabled
        ? '实例尚未启用飞书通知。'
        : !appId || !appSecret
          ? '请填写飞书应用的 App ID 和 App Secret。'
          : !feishuUrl
            ? '请设置有效的实例访问地址，生产环境需使用 HTTPS。'
            : null,
    },
  };
}
export type IntegrationConfig = ReturnType<typeof integrationConfig>;
