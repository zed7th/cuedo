import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, LockKeyhole, Send, ShieldCheck } from 'lucide-react';
import type {
  AppSettingsView,
  InstanceMembersResponse,
  InstanceRole,
  UpdateAppSettingsRequest,
} from '@cuedo/shared';
import { api, ApiClientError } from '@/lib/api';
import { copyToClipboard, getActorInitials } from '@/lib/format';
import { Button } from '../ui/button';
import { CustomSelect } from '../ui/CustomSelect';
import { Input } from '../ui/input';
import { Switch } from '../ui/switch';

const roleOptions = [
  { value: 'admin' as const, label: '管理员', icon: <ShieldCheck size={14} /> },
  { value: 'member' as const, label: '成员' },
];

export function MembersPanel({
  currentId,
  onRoleChange,
}: {
  currentId: string;
  onRoleChange: (role: InstanceRole) => void;
}) {
  const [data, setData] = useState<InstanceMembersResponse>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    api
      .instanceMembers()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiClientError ? err.message : '读取成员失败');
      });
    return () => {
      active = false;
    };
  }, [revision]);
  const admins = data?.members.filter((m) => m.instance_role === 'admin').length;
  async function change(member: InstanceMembersResponse['members'][number], role: InstanceRole) {
    if (busy || member.instance_role === role) return;
    const text =
      role === 'admin'
        ? '管理员可以修改成员角色、飞书、存储和模型配置。确认将「' + member.name + '」设为管理员？'
        : member.id === currentId
          ? '确认将自己改为普通成员？你将失去实例管理权限。'
          : '确认移除「' + member.name + '」的实例管理权限？';
    if (!window.confirm(text)) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.changeInstanceRole(member.id, { instance_role: role });
      setData(result);
      if (member.id === currentId) onRoleChange(role);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : '角色修改失败');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="admin-section">
      <p>管理员可以管理实例配置和成员角色。各空间独立授权，加入或邀请成员请前往空间设置。</p>
      {data ? (
        <div className="instance-roster">
          <div className="flex justify-between text-xs text-[var(--text-muted)]">
            <span>成员 · {data.members.length}</span>
            <span>实例角色</span>
          </div>
          {data.members.map((m) => {
            const last = m.instance_role === 'admin' && admins === 1;
            return (
              <div key={m.id} className="instance-person">
                <span className="settings-avatar">{getActorInitials(m.name)}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">
                    {m.name}
                    {m.id === currentId && '（我）'}
                  </div>
                  <span className="block truncate text-xs text-[var(--text-muted)]">@{m.handle}</span>
                </div>
                <CustomSelect
                  value={m.instance_role}
                  ariaLabel={m.handle + ' 的实例角色'}
                  disabled={busy || last}
                  className="w-28"
                  options={roleOptions}
                  onChange={(role) => void change(m, role)}
                />
              </div>
            );
          })}
          {admins === 1 && (
            <p className="settings-hint">
              至少保留一位管理员。要交接权限，请先将另一位成员设为管理员。
            </p>
          )}
        </div>
      ) : (
        !error && <p role="status">正在读取成员…</p>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          <Button variant="ghost" size="xs" onClick={() => refresh((n) => n + 1)}>
            重新加载
          </Button>
        </p>
      )}
    </section>
  );
}

function CallbackAddress({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div>
      <div className="mb-1.5 font-medium">回调地址</div>
      <div className="settings-address">
        <code className="break-all select-all">{url}</code>
        <Button
          variant="ghost"
          size="xs"
          onClick={async () => {
            const ok = await copyToClipboard(url);
            setCopied(ok);
            setFailed(!ok);
          }}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? '已复制' : '复制'}
        </Button>
      </div>
      {failed && <p role="alert">请选中上方地址手动复制</p>}
    </div>
  );
}

export function OidcStatus({ oidc }: { oidc: AppSettingsView['oidc'] }) {
  return (
    <section className="admin-section">
      <div className="flex items-center gap-2 flex-wrap">
        <KeyRound size={16} />
        <h3>单点登录 · OIDC</h3>
        <span className="settings-managed">
          <LockKeyhole size={12} />
          由环境变量管理
        </span>
      </div>
      <p>{oidc.issue ?? '已配置「' + oidc.name + '」，成员可在账号与通知中绑定。'}</p>
      {oidc.issuer && (
        <div className="break-all">
          <span className="text-[var(--text-muted)]">Issuer　</span>
          {oidc.issuer}
        </div>
      )}
      {oidc.callback_url && <CallbackAddress url={oidc.callback_url} />}
      <p className="settings-hint">部署时配置 CUEDO_PUBLIC_URL 和 CUEDO_OIDC_*，重启服务后生效。</p>
    </section>
  );
}

interface IntegrationProps {
  settings: AppSettingsView;
  onSaved: (settings: AppSettingsView) => void;
  openGeneral: () => void;
  openPersonal: () => void;
}
export function FeishuPanel({ settings, onSaved, openGeneral, openPersonal }: IntegrationProps) {
  const f = settings.feishu;
  const [enabled, setEnabled] = useState(f.enabled);
  const [appId, setAppId] = useState(f.app_id);
  const [tenant, setTenant] = useState(f.tenant_key);
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const locked = (key: string) => !!settings.env_overridden['feishu.' + key];
  const idLocked = locked('app_id') || (!!f.app_id && locked('app_secret'));
  const dirty = enabled !== f.enabled || appId !== f.app_id || tenant !== f.tenant_key || !!secret;
  async function run(action: 'save' | 'test' | 'clear') {
    if (busy) return;
    if (action === 'clear' && !window.confirm('停用飞书并清除已保存的 App Secret？成员绑定会保留。'))
      return;
    if (
      action === 'save' &&
      f.app_id &&
      (appId.trim() !== f.app_id || tenant.trim() !== f.tenant_key) &&
      !window.confirm('更换应用或限制企业后，不匹配的成员需重新绑定飞书。确认保存？')
    )
      return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (action === 'test') {
        await api.testFeishuCredentials();
        setMessage('飞书应用凭据有效。请在账号与通知中验证私聊权限。');
      } else {
        const payload: NonNullable<UpdateAppSettingsRequest['feishu']> =
          action === 'clear'
            ? { enabled: false, app_secret: null }
            : {
                enabled: locked('enabled') ? undefined : enabled,
                app_id: idLocked ? undefined : appId.trim(),
                tenant_key: locked('tenant_key') ? undefined : tenant.trim(),
                app_secret: secret.trim() || undefined,
              };
        const result = await api.updateSettings({ feishu: payload });
        onSaved(result);
        setEnabled(result.feishu.enabled);
        setSecret('');
        setAppId(result.feishu.app_id);
        setTenant(result.feishu.tenant_key);
        setMessage(
          result.feishu.enabled ? '已保存，成员可在账号与通知中绑定飞书。' : '已保存，飞书通知已停用。',
        );
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : '操作失败，请重试');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="admin-section"
      onSubmit={(e) => {
        e.preventDefault();
        void run('save');
      }}
      onChange={() => {
        setMessage('');
        setError('');
      }}
    >
      <div className="flex items-center gap-2">
        <Send size={16} />
        <h3>飞书</h3>
        <span className="settings-managed">
          {!f.enabled ? '未启用' : f.issue ? '待完善' : '已启用'}
        </span>
        <label className="ml-auto flex items-center gap-2">
          启用通知
          <Switch
            aria-label="启用飞书通知"
            disabled={busy || locked('enabled')}
            checked={enabled}
            onCheckedChange={(value) => {
              setMessage('');
              setError('');
              setEnabled(value);
            }}
          />
        </label>
      </div>
      <p>使用企业自建应用发送私聊。成员绑定后可接收 @提及、Cue 和任务指派提醒。</p>
      {f.callback_url ? (
        <CallbackAddress url={f.callback_url} />
      ) : (
        <p className="connection-issue">
          先在「常规」设置实例外部访问地址，生成飞书回调地址。
          <Button variant="link" size="xs" onClick={openGeneral}>
            前往设置
          </Button>
        </p>
      )}
      <details className="settings-instructions">
        <summary>如何在飞书开放平台配置？</summary>
        <ol className="list-decimal pl-5 space-y-1 mt-2">
          <li>
            进入{' '}
            <a href="https://open.feishu.cn/app" target="_blank" rel="noopener noreferrer">
              飞书开放平台
            </a>
            ，创建企业自建应用并启用机器人。
          </li>
          <li>将上方地址填入安全设置的重定向 URL。</li>
          <li>申请 contact:user.base:readonly 和 im:message:send_as_bot，设置可用范围并发布。</li>
          <li>填写凭据，启用后保存。测试连接只验证凭据，不发送消息。</li>
        </ol>
      </details>
      <div className="grid sm:grid-cols-2 gap-4">
        <label>
          App ID {idLocked && <span className="settings-managed">环境变量锁定</span>}
          <Input
            className="mt-1.5"
            autoComplete="off"
            disabled={idLocked || busy}
            required={enabled}
            maxLength={128}
            placeholder="cli_…"
            value={appId}
            onChange={(e) => setAppId(e.target.value)}
          />
        </label>
        <label>
          App Secret {locked('app_secret') && <span className="settings-managed">环境变量锁定</span>}
          <Input
            className="mt-1.5"
            autoComplete="new-password"
            type="password"
            maxLength={500}
            disabled={busy || locked('app_secret')}
            required={enabled && !f.has_app_secret}
            placeholder={f.has_app_secret ? '已配置，留空保留' : '输入应用密钥'}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
        </label>
      </div>
      <label>
        企业标识 Tenant Key（可选）{' '}
        {locked('tenant_key') && <span className="settings-managed">环境变量锁定</span>}
        <Input
          className="mt-1.5"
          disabled={busy || locked('tenant_key')}
          value={tenant}
          placeholder="填写后仅允许该企业的成员绑定"
          maxLength={128}
          onChange={(e) => setTenant(e.target.value)}
        />
      </label>
      {locked('enabled') && <p>启用状态由环境变量管理。</p>}
      {error ? (
        <p role="alert">{error}</p>
      ) : message ? (
        <p role="status">{message}</p>
      ) : f.enabled && f.issue ? (
        <p>{f.issue}</p>
      ) : null}
      <div className="flex gap-2 items-center flex-wrap">
        {f.has_app_secret && !locked('app_secret') && !(locked('enabled') && enabled) && (
          <Button size="sm" variant="ghost" disabled={busy || dirty} onClick={() => void run('clear')}>
            清除密钥
          </Button>
        )}
        <Button
          variant="secondary"
          className="ml-auto"
          disabled={busy || dirty || !f.app_id || !f.has_app_secret}
          onClick={() => void run('test')}
        >
          测试连接
        </Button>
        <Button type="submit" disabled={!dirty || busy}>
          {busy ? '处理中…' : '保存配置'}
        </Button>
      </div>
      <p className="settings-hint">
        只管理个人提醒？
        <Button variant="link" size="xs" disabled={busy} onClick={openPersonal}>
          前往账号与通知
        </Button>
      </p>
    </form>
  );
}
