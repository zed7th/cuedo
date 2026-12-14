import { useState, type FormEvent } from 'react';
import { CliUserCodeSchema, type ActorSummary, type CliLoginOptions } from '@cuedo/shared';
import { ArrowRight, Check, Terminal, UserRound, Bot } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { CustomSelect } from '../ui/CustomSelect';
import { Input } from '../ui/input';
import { AuthFrame } from './AuthFrame';

export function CliAuthorizePage({ actor }: { actor: ActorSummary }) {
  const [code, setCode] = useState('');
  const [choices, setChoices] = useState<CliLoginOptions>();
  const [identity, setIdentity] = useState(actor.id);
  const [selected, setSelected] = useState<string[]>([]);
  const [result, setResult] = useState<'approved' | 'denied'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const user = choices?.identities.find((i) => i.actor.id === identity);

  function choose(id: string, options = choices) {
    const spaces = options?.identities.find((i) => i.actor.id === id)?.spaces;
    setIdentity(id);
    setSelected(spaces?.length === 1 ? [spaces[0]!.id] : []);
    setError('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const parsed = CliUserCodeSchema.safeParse(code);
    if (!parsed.success) return setError('请输入终端显示的 8 位验证码');
    setBusy(true);
    setError('');
    try {
      const options = await api.verifyCli(parsed.data);
      setCode(parsed.data);
      setChoices(options);
      choose(actor.id, options);
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证码校验失败');
    } finally {
      setBusy(false);
    }
  }

  async function decide(approve: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.decideCli(
        approve
          ? {
              user_code: code,
              decision: 'approve',
              actor_id: identity,
              space_ids: selected,
            }
          : { user_code: code, decision: 'deny' },
      );
      setResult(approve ? 'approved' : 'denied');
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  if (result)
    return (
      <AuthFrame
        title={result === 'approved' ? '已确认授权' : '已拒绝登录'}
        subtitle={
          result === 'approved'
            ? '请回到终端查看登录结果。可以关闭此页面。'
            : '本次登录已取消，可以关闭此页面。'
        }
      >
        <a href="/cue" className="text-sm text-[var(--accent-bg)]">
          返回我的任务
        </a>
      </AuthFrame>
    );

  const alert = error && (
    <p role="alert" className="text-[13px] text-[var(--danger-color)]">
      {error}
    </p>
  );
  if (!choices)
    return (
      <AuthFrame title="登录 CueDo CLI" subtitle={'当前账号 @' + actor.handle}>
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-[13px] font-medium">
            终端验证码
            <Input
              autoFocus
              autoComplete="one-time-code"
              spellCheck={false}
              required
              className="mt-2 text-center font-seq text-lg tracking-[0.16em]"
              inputSize="lg"
              placeholder="ABCD-1234"
              disabled={busy}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().trim())}
            />
          </label>
          <p className="text-[13px] text-[var(--text-secondary)]">
            只输入自己刚才运行 <code>cuedo login</code> 得到的验证码。不要使用他人发来的验证码。
          </p>
          {alert}
          <Button size="lg" type="submit" className="w-full" disabled={busy || !code}>
            {busy ? '正在验证…' : '继续'} <ArrowRight size={14} />
          </Button>
        </form>
      </AuthFrame>
    );

  return (
    <AuthFrame title="授权 CueDo CLI">
      <div className="space-y-5 text-[13px]">
        <p className="flex items-center gap-2 text-[var(--text-secondary)]">
          <Terminal size={15} />
          <strong className="font-seq text-[var(--text-primary)]">{code}</strong> · @{actor.handle}
        </p>
        <div className="space-y-2">
          <h2 className="font-medium">使用身份</h2>
          <CustomSelect
            value={identity}
            disabled={busy}
            ariaLabel="使用身份"
            onChange={(id) => choose(id)}
            options={choices.identities.map(({ actor: a }) => ({
              value: a.id,
              label: a.name + (a.kind === 'human' ? '（本人）' : ''),
              sublabel: '@' + a.handle,
              icon: a.kind === 'human' ? <UserRound size={14} /> : <Bot size={14} />,
            }))}
          />
        </div>
        <div className="space-y-2">
          <h2 className="font-medium">允许访问的空间</h2>
          <div className="max-h-52 overflow-auto">
            {user?.spaces.map((s) => (
              <div key={s.id} className="flex items-center gap-2 py-1">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1">
                  <Checkbox
                    checked={selected.includes(s.id)}
                    disabled={busy}
                    onCheckedChange={(checked) =>
                      setSelected((prev) =>
                        checked ? [...prev, s.id] : prev.filter((id) => id !== s.id),
                      )
                    }
                  />
                  <span className="truncate">{s.name}</span>
                  <span className="text-xs text-[var(--text-muted)] font-seq">{s.slug}</span>
                </label>
                {selected[0] === s.id ? (
                  <span className="text-xs text-[var(--accent-bg)]">默认</span>
                ) : (
                  selected.includes(s.id) && (
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setSelected([s.id, ...selected.filter((id) => id !== s.id)])}
                    >
                      设为默认
                    </Button>
                  )
                )}
              </div>
            ))}
            {!user?.spaces.length && (
              <p className="text-[var(--text-muted)]">
                当前身份没有可用空间。请先将它加入你所在的空间。
              </p>
            )}
          </div>
        </div>
        <p className="text-xs leading-relaxed text-[var(--text-muted)]">
          终端将以此身份在所选空间内操作，直到退出登录或在「Agent 与令牌」中吊销授权。
        </p>
        {alert}
        <div className="flex items-center gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>
            拒绝
          </Button>
          <Button
            className="flex-1"
            disabled={busy || !selected.length}
            onClick={() => void decide(true)}
          >
            <Check size={14} />
            确认授权
          </Button>
        </div>
        <Button
          variant="ghost"
          size="xs"
          disabled={busy}
          onClick={() => {
            setChoices(undefined);
            setCode('');
            setError('');
          }}
        >
          重新输入验证码
        </Button>
      </div>
    </AuthFrame>
  );
}
