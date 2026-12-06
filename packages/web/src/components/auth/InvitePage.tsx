import { useEffect, useState, type FormEvent } from 'react';
import { HANDLE_REGEX, type PublicInviteInfo } from '@cuedo/shared';
import { AlertTriangle, ArrowRight, CheckCircle2, Moon, Sun, Users, Zap } from 'lucide-react';
import { api, ApiClientError } from '../../lib/api.ts';
import type { ThemeMode } from '../../lib/theme.ts';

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

  // 未登录用户支持“免邮箱直接注册加入”或“切换已有账号登录”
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

    // 已有账号：先登录再自动接受邀请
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
    <div
      className="min-h-screen flex flex-col items-center justify-center px-4 py-10 relative"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <button
        type="button"
        onClick={onToggleTheme}
        title={theme === 'light' ? '切换深色主题' : '切换亮色主题'}
        className="fixed top-5 right-5 rounded-lg p-2 transition-colors cursor-pointer"
        style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          color: 'var(--text-secondary)',
        }}
      >
        {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
      </button>

      <div className="w-full max-w-[420px] animate-fade-up">
        <div className="flex flex-col items-center text-center mb-6">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center mb-3.5"
            style={{
              backgroundColor: 'var(--accent-bg)',
              color: 'var(--cue-dot)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <Zap size={20} className="fill-current" />
          </div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            邀请加入 CueDo 空间
          </h1>
        </div>

        <div
          className="rounded-2xl p-6"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          {loading ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              正在校验邀请链接…
            </div>
          ) : loadError || !info || !info.valid || !info.space ? (
            <div className="py-4 text-center space-y-3">
              <div
                className="mx-auto w-10 h-10 rounded-full flex items-center justify-center"
                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-color)' }}
              >
                <AlertTriangle size={18} />
              </div>
              <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                邀请链接无效或已失效
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {loadError ?? info?.reason ?? '该邀请链接可能已过期、用尽或被空间管理员吊销。'}
              </p>
              <button
                type="button"
                onClick={onGoHome}
                className="mt-2 inline-flex items-center justify-center rounded-lg px-4 py-2 text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                返回首页
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* 目标空间信息卡片 */}
              <div
                className="rounded-xl p-4"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Users size={15} style={{ color: 'var(--text-secondary)' }} className="shrink-0" />
                    <span className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                      {info.space.name}
                    </span>
                  </div>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-medium shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {info.role === 'owner' ? '管理员 (Owner)' : '协作成员'}
                  </span>
                </div>
                <div className="text-[11px] font-seq mt-1" style={{ color: 'var(--text-muted)' }}>
                  /{info.space.slug}
                </div>
                {info.space.description && (
                  <p className="text-xs mt-2 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {info.space.description}
                  </p>
                )}
              </div>

              {info.already_authenticated ? (
                <div className="space-y-3">
                  <div
                    className="flex items-center gap-2 text-xs rounded-lg px-3 py-2"
                    style={{
                      backgroundColor: 'var(--done-bg)',
                      color: 'var(--done-color)',
                    }}
                  >
                    <CheckCircle2 size={14} className="shrink-0" />
                    <span>检测到你已登录，点击下方即可一键加入该空间。</span>
                  </div>

                  {error && (
                    <div
                      className="rounded-lg px-3 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--danger-bg)',
                        border: '1px solid var(--danger-border)',
                        color: 'var(--danger-color)',
                      }}
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleJoinAuthenticated}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium cursor-pointer disabled:opacity-60"
                    style={{
                      backgroundColor: 'var(--accent-bg)',
                      color: 'var(--accent-fg)',
                    }}
                  >
                    <span>{submitting ? '正在加入…' : `立即加入「${info.space.name}」`}</span>
                    <ArrowRight size={15} />
                  </button>
                </div>
              ) : (
                <form onSubmit={handleUnauthenticatedSubmit} className="space-y-3.5">
                  {/* 注册 / 已有账号切换 */}
                  <div
                    className="grid grid-cols-2 rounded-lg p-0.5 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        setError(null);
                      }}
                      className="rounded-md py-1.5 font-medium transition-colors cursor-pointer"
                      style={{
                        backgroundColor: mode === 'register' ? 'var(--bg-surface)' : 'transparent',
                        color: mode === 'register' ? 'var(--text-primary)' : 'var(--text-muted)',
                        boxShadow: mode === 'register' ? 'var(--shadow-xs)' : 'none',
                      }}
                    >
                      新用户直接注册
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                      }}
                      className="rounded-md py-1.5 font-medium transition-colors cursor-pointer"
                      style={{
                        backgroundColor: mode === 'login' ? 'var(--bg-surface)' : 'transparent',
                        color: mode === 'login' ? 'var(--text-primary)' : 'var(--text-muted)',
                        boxShadow: mode === 'login' ? 'var(--shadow-xs)' : 'none',
                      }}
                    >
                      已有账号登录
                    </button>
                  </div>

                  {mode === 'register' && (
                    <div>
                      <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                        你的姓名
                      </label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="展示给协作成员的姓名"
                        className="cuedo-input w-full px-3 py-2 text-sm"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                      登录账号（handle）
                    </label>
                    <input
                      type="text"
                      required
                      value={handle}
                      onChange={(e) => setHandle(e.target.value.toLowerCase())}
                      placeholder="例如 alice"
                      className="cuedo-input w-full px-3 py-2 text-sm font-seq"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                      {mode === 'register' ? '设置密码' : '密码'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? '至少 8 位字符（无需邮箱验证）' : '输入密码'}
                      className="cuedo-input w-full px-3 py-2 text-sm"
                    />
                  </div>

                  {error && (
                    <div
                      className="rounded-lg px-3 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--danger-bg)',
                        border: '1px solid var(--danger-border)',
                        color: 'var(--danger-color)',
                      }}
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium cursor-pointer disabled:opacity-60"
                    style={{
                      backgroundColor: 'var(--accent-bg)',
                      color: 'var(--accent-fg)',
                    }}
                  >
                    <span>
                      {submitting
                        ? '正在处理…'
                        : mode === 'register'
                          ? '免邮箱注册并加入空间'
                          : '登录并加入空间'}
                    </span>
                    <ArrowRight size={15} />
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
