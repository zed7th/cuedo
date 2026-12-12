import { useEffect, useState, type FormEvent } from 'react';
import { HANDLE_REGEX, type PublicInviteInfo } from '@cuedo/shared';
import { AlertTriangle, ArrowRight, CheckCircle2, Moon, Sun, Users, Zap } from 'lucide-react';
import { api, ApiClientError } from '@/lib/api.ts';
import type { ThemeMode } from '@/lib/theme.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.tsx';

interface InvitePageProps {
  token: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onJoined: (spaceSlug: string) => void;
  onGoHome: () => void;
}

/** 免 SMTP 邀请加入页（/invite/:token） */
export function InvitePage({
  token,
  theme,
  onToggleTheme,
  onJoined,
  onGoHome,
}: InvitePageProps) {
  const [info, setInfo] = useState<PublicInviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    api
      .getPublicInvite(token)
      .then((res) => {
        if (!active) return;
        setInfo(res);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof ApiClientError ? err.message : '无法获取邀请链接信息');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleJoinAuthenticated = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.acceptInvite(token);
      onJoined(res.space.slug);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : '加入空间失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnauthenticatedSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanHandle = handle.trim().replace(/^@+/, '').toLowerCase();

    if (mode === 'register') {
      if (!HANDLE_REGEX.test(cleanHandle)) {
        setError('账号标识需为 2-32 位小写字母、数字、下划线或连字符，且以字母或数字开头');
        return;
      }
      if (!name.trim()) {
        setError('请输入你的姓名');
        return;
      }
      if (password.length < 8) {
        setError('密码至少 8 位');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.acceptInvite(token, {
          handle: cleanHandle,
          name: name.trim(),
          password,
        });
        onJoined(res.space.slug);
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : '注册并加入失败');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await api.login({ handle: cleanHandle, password });
      const res = await api.acceptInvite(token);
      onJoined(res.space.slug);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : '登录或加入失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12 relative bg-[var(--surface-shell)]">
      <Button
        variant="secondary"
        size="icon"
        onClick={onToggleTheme}
        title={theme === 'light' ? '切换深色模式' : '切换亮色模式'}
        aria-label={theme === 'light' ? '切换深色模式' : '切换亮色模式'}
        className="fixed top-5 right-5"
      >
        {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
      </Button>

      <div className="w-full max-w-[420px] animate-fade-up">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="size-10 rounded-xl flex items-center justify-center mb-4 bg-[var(--accent-bg)] text-[var(--cue-dot)] shadow-[var(--shadow-sm)]">
            <Zap size={18} className="fill-current" />
          </div>
          <h1 className="text-[18.5px] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            邀请加入 CueDo 空间
          </h1>
        </div>

        <div className="rounded-2xl p-6 bg-[var(--surface-card)] shadow-[var(--shadow-card)]">
          {loading ? (
            <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
              正在校验邀请链接…
            </div>
          ) : loadError || !info || !info.valid || !info.space ? (
            <div className="py-4 text-center space-y-3">
              <div className="mx-auto size-10 rounded-full flex items-center justify-center bg-[var(--danger-bg)] text-[var(--danger-color)]">
                <AlertTriangle size={18} />
              </div>
              <div className="text-[14px] font-medium text-[var(--text-primary)]">
                邀请链接无效或已失效
              </div>
              <p className="text-[12.5px] text-[var(--text-muted)]">
                {loadError ?? info?.reason ?? '该邀请链接可能已过期、用尽或被空间管理员吊销。'}
              </p>
              <Button variant="secondary" onClick={onGoHome} className="mt-2">
                返回首页
              </Button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* 目标空间信息卡片 */}
              <div className="rounded-xl p-4 bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Users size={14} className="shrink-0 text-[var(--text-secondary)]" />
                    <span className="text-[14px] font-medium truncate text-[var(--text-primary)]">
                      {info.space.name}
                    </span>
                  </div>
                  <Badge variant="outline" className="rounded-full px-2 py-0.5">
                    {info.role === 'owner' ? '管理员 (Owner)' : '协作成员'}
                  </Badge>
                </div>
                <div className="text-[11px] font-seq mt-1 text-[var(--text-muted)]">
                  /{info.space.slug}
                </div>
                {info.space.description && (
                  <p className="text-[12px] mt-2 leading-relaxed text-[var(--text-secondary)]">
                    {info.space.description}
                  </p>
                )}
              </div>

              {info.already_authenticated ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-[12px] rounded-lg px-3 py-2 bg-[var(--done-bg)] text-[var(--done-color)] border border-[var(--done-border)]">
                    <CheckCircle2 size={14} className="shrink-0" />
                    <span>检测到你已登录，点击下方即可一键加入该空间。</span>
                  </div>

                  {error && (
                    <div className="rounded-lg px-3 py-2 text-[12px] bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-color)]">
                      {error}
                    </div>
                  )}

                  <Button
                    size="lg"
                    disabled={submitting}
                    onClick={handleJoinAuthenticated}
                    className="w-full"
                  >
                    <span>{submitting ? '正在加入…' : `立即加入「${info.space.name}」`}</span>
                    <ArrowRight size={14} />
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleUnauthenticatedSubmit} className="space-y-3.5">
                  <Tabs
                    value={mode}
                    onValueChange={(v) => {
                      if (v === 'register' || v === 'login') {
                        setMode(v);
                        setError(null);
                      }
                    }}
                  >
                    <TabsList variant="segmented" className="grid grid-cols-2 w-full h-8">
                      <TabsTrigger value="register">新用户直接注册</TabsTrigger>
                      <TabsTrigger value="login">已有账号登录</TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {mode === 'register' && (
                    <div>
                      <label className="block text-[12px] font-medium mb-1 text-[var(--text-secondary)]">
                        你的姓名
                      </label>
                      <Input
                        inputSize="lg"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="展示给协作成员的姓名"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-[12px] font-medium mb-1 text-[var(--text-secondary)]">
                      登录账号（handle）
                    </label>
                    <Input
                      inputSize="lg"
                      required
                      value={handle}
                      onChange={(e) => setHandle(e.target.value.toLowerCase())}
                      placeholder="例如 alice"
                      className="font-seq"
                    />
                  </div>

                  <div>
                    <label className="block text-[12px] font-medium mb-1 text-[var(--text-secondary)]">
                      {mode === 'register' ? '设置密码' : '密码'}
                    </label>
                    <Input
                      inputSize="lg"
                      type="password"
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? '至少 8 位字符（无需邮箱验证）' : '输入密码'}
                    />
                  </div>

                  {error && (
                    <div className="rounded-lg px-3 py-2 text-[12px] bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-color)]">
                      {error}
                    </div>
                  )}

                  <Button type="submit" size="lg" disabled={submitting} className="w-full">
                    <span>
                      {submitting
                        ? '正在处理…'
                        : mode === 'register'
                          ? '免邮箱注册并加入空间'
                          : '登录并加入空间'}
                    </span>
                    <ArrowRight size={14} />
                  </Button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
