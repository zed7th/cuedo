import { useEffect, useState } from 'react';
import { HANDLE_REGEX } from '@cuedo/shared';
import { KeyRound } from 'lucide-react';
import { api, ApiClientError } from '@/lib/api';
import { Button } from '../ui/button';

export function OidcButton({
  join,
  disabled,
  onError,
}: {
  join?: { token: string; handle: string; name: string };
  disabled: boolean;
  onError: (message: string) => void;
}) {
  const [provider, setProvider] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api
      .authProviders()
      .then((res) => {
        if (active && res.oidc) setProvider(res.oidc_name);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!provider) return null;
  async function start() {
    const handle = join?.handle.trim().replace(/^@/, '').toLowerCase() ?? '';
    if (join && (!join.name.trim() || !HANDLE_REGEX.test(handle))) {
      onError('请先填写姓名和有效的登录账号，使用单点登录无需设置密码。');
      return;
    }
    setBusy(true);
    try {
      await api.authorize(
        join
          ? {
              provider: 'oidc',
              intent: 'join',
              invite_token: join.token,
              name: join.name.trim(),
              handle,
            }
          : { provider: 'oidc', intent: 'login', return_to: location.pathname + location.search },
      );
    } catch (err) {
      setBusy(false);
      onError(err instanceof ApiClientError ? err.message : '无法发起单点登录，请稍后重试');
    }
  }
  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        className="w-full"
        size="lg"
        disabled={disabled || busy}
        onClick={() => void start()}
      >
        <KeyRound size={14} />
        {busy ? '正在跳转…' : `使用 ${provider} ${join ? '加入空间' : '登录'}`}
      </Button>
      {join && (
        <p className="text-xs text-[var(--text-muted)] text-center">
          填写姓名与账号即可，无需设置密码。
        </p>
      )}
    </div>
  );
}
