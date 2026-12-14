import type { ConnectionProvider } from '@cuedo/shared';

/** 登录回调和外发链接必须由部署者明确指定，不能从请求头或可编辑设置推断。 */
export function integrationConfig(env: Record<string, string | undefined>) {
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
  const callback = (provider: ConnectionProvider) =>
    publicUrl ? publicUrl + '/api/v1/auth/' + provider + '/callback' : null;
  const issuer = env.CUEDO_OIDC_ISSUER?.trim() || '';
  const clientId = env.CUEDO_OIDC_CLIENT_ID?.trim() || '';
  const clientSecret = env.CUEDO_OIDC_CLIENT_SECRET?.trim() || '';
  const authMethod = env.CUEDO_OIDC_CLIENT_AUTH?.trim() || 'client_secret_basic';
  const appId = env.CUEDO_FEISHU_APP_ID?.trim() || '';
  const appSecret = env.CUEDO_FEISHU_APP_SECRET?.trim() || '';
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
      callback: callback('oidc'),
      name: env.CUEDO_OIDC_NAME?.trim() || 'OIDC',
      issue: oidcIssue ?? publicIssue,
    },
    feishu: {
      issuer: appId,
      appId,
      appSecret,
      callback: callback('feishu'),
      tenant: env.CUEDO_FEISHU_TENANT_KEY?.trim(),
      issue: !appId || !appSecret ? '尚未配置飞书自建应用的 App ID 和 App Secret。' : publicIssue,
    },
  };
}
export type IntegrationConfig = ReturnType<typeof integrationConfig>;
