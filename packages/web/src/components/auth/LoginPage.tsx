import { useState, type FormEvent } from 'react';
import { ArrowRight, Moon, Sun, Zap } from 'lucide-react';
import { api, ApiClientError } from '../../lib/api.ts';
import type { ThemeMode } from '../../lib/theme.ts';

interface LoginPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSuccess: () => void;
  subtitle?: string;
}

/** 清爽克制的登录页 */
export function LoginPage({ theme, onToggleTheme, onSuccess, subtitle }: LoginPageProps) {
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanHandle = handle.trim().replace(/^@+/, '').toLowerCase();
    if (!cleanHandle || !password) {
      setError('请输入账号与密码');
      return;
    }

    setSubmitting(true);
    try {
      await api.login({ handle: cleanHandle, password });
      onSuccess();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('登录失败，请检查网络或账号密码');
      }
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

      <div className="w-full max-w-[380px] animate-fade-up">
        <div className="flex flex-col items-center text-center mb-7">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center mb-4"
            style={{
              backgroundColor: 'var(--accent-bg)',
              color: 'var(--cue-dot)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <Zap size={20} className="fill-current" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            登录 CueDo
          </h1>
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>
            {subtitle ?? '极简对话式 Todo · Nano Linear · AI-Native 任务总线'}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl p-6 space-y-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              账号（handle）
            </label>
            <input
              type="text"
              required
              autoFocus
              autoComplete="username"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="例如 zed"
              className="cuedo-input w-full px-3 py-2 text-sm font-seq"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              密码
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="输入登录密码"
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
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-opacity cursor-pointer disabled:opacity-60"
            style={{
              backgroundColor: 'var(--accent-bg)',
              color: 'var(--accent-fg)',
            }}
          >
            <span>{submitting ? '正在登录…' : '登录'}</span>
            <ArrowRight size={15} />
          </button>
        </form>
      </div>
    </div>
  );
}
