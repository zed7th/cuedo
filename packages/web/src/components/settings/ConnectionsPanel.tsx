import { useEffect, useState } from 'react';
import { Bell, KeyRound, RefreshCw, Send } from 'lucide-react';
import type { ConnectionProvider, MyConnections } from '@cuedo/shared';
import { api, ApiClientError } from '@/lib/api';
import { formatRelativeTime } from '@/lib/format';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';

const choices = [
  ['mentions', '在任务或评论中提及我'],
  ['cue', '请我验收或做决定'],
  ['assignments', '指派任务给我'],
] as const;

export function ConnectionsPanel({
  openConfig,
}: {
  openConfig?: (provider: ConnectionProvider) => void;
}) {
  const [data, setData] = useState<MyConnections>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    api
      .connections()
      .then((v) => {
        if (active) setData(v);
      })
      .catch(() => {
        if (active) setError('读取账号设置失败');
      });
    return () => {
      active = false;
    };
  }, []);
  async function run(action?: () => Promise<unknown>, success = '') {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action?.();
      setData(await api.connections());
      setNotice(success);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : '连接失败，请稍后再试');
    } finally {
      setBusy(false);
    }
  }
  function connect(provider: ConnectionProvider) {
    if (!data) return;
    const isFeishu = provider === 'feishu';
    const info = data[provider];
    const locked = !isFeishu && info.linked && !data.oidc.can_disconnect;
    const last = data.feishu.last_delivery;
    const settings = data.feishu.preferences;
    const Icon = isFeishu ? Bell : KeyRound;
    return (
      <section className="connection-section">
        <div className="flex items-center gap-2">
          <Icon size={16} />
          <h3 className="font-medium text-sm">{isFeishu ? '飞书私聊通知' : '单点登录 · OIDC'}</h3>
          {info.linked ? (
            <Button
              variant="ghost"
              className="ml-auto"
              size="sm"
              disabled={busy || locked}
              onClick={() => {
                if (
                  window.confirm(
                    isFeishu
                      ? '解绑后将停止私聊通知，并取消待发送消息。确认解绑？'
                      : '确认解除单点登录绑定？之后请使用本地密码登录。',
                  )
                )
                  void run(() => api.disconnect(provider), '已解除绑定');
              }}
            >
              解除绑定
            </Button>
          ) : (
            <Button
              variant="secondary"
              className="ml-auto"
              size="sm"
              disabled={busy || !!info.issue}
              onClick={() => void run(() => api.authorize({ provider, intent: 'link' }))}
            >
              {isFeishu ? '绑定飞书' : '绑定 OIDC'}
            </Button>
          )}
        </div>
        <p>
          {info.linked
            ? '已连接 · ' + info.name
            : isFeishu
              ? '绑定后，机器人会私聊发送提及与 Cue 提醒，消息包含任务标题和链接。'
              : '绑定已有账号后，可通过团队的身份提供方登录 CueDo。'}
        </p>
        {locked && <p>这是你唯一的登录方式，无法解绑。</p>}
        {info.issue && (
          <div className="connection-issue">
            {info.issue}
            {!info.linked &&
              (openConfig ? (
                <Button size="xs" variant="link" onClick={() => openConfig(provider)}>
                  {isFeishu ? '配置飞书集成' : '查看登录配置'}
                </Button>
              ) : (
                ' 请联系管理员。'
              ))}
          </div>
        )}
        {isFeishu && info.linked && !info.issue && (
          <>
            {choices.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 justify-between cursor-pointer">
                {label}
                <Switch
                  aria-label={label}
                  disabled={busy}
                  checked={settings[key]}
                  onCheckedChange={(checked) =>
                    void run(() => api.saveFeishu({ ...settings, [key]: checked }), '通知偏好已保存')
                  }
                />
              </label>
            ))}
            <div className="flex flex-wrap gap-2 items-center">
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void run(() => api.testFeishu(), '飞书已接受测试消息，请查看本人私聊。')}
              >
                <Send size={13} />
                给我发测试消息
              </Button>
              {last && (
                <span>
                  最近提醒 · {formatRelativeTime(last.at)} ·{' '}
                  {last.status === 'sent' ? '已发送' : last.status === 'pending' ? '待发送' : '失败'}{' '}
                  {last.error}
                </span>
              )}
            </div>
          </>
        )}
      </section>
    );
  }
  return (
    <div className="connections">
      {!data && !error && <p>正在读取账号设置…</p>}
      {connect('feishu')}
      {connect('oidc')}
      <div className="flex gap-3 items-center">
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => void run()}>
          <RefreshCw size={13} />
          刷新状态
        </Button>
        {error ? (
          <span role="alert" className="text-[var(--danger-color)]">
            {error}
          </span>
        ) : (
          <span role="status">{notice}</span>
        )}
      </div>
    </div>
  );
}
