import { useState, type FormEvent } from 'react';
import { ArrowRight, Moon, Sun, Zap } from 'lucide-react';
import { api, ApiClientError } from '@/lib/api.ts';
import type { ThemeMode } from '@/lib/theme.ts';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';

interface LoginPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSuccess: () => void;
  subtitle?: string;
}

/** 极简克制的登录页（Linear Light-First L0 外框 + L2 浮起卡片） */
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

      <div className="w-full max-w-[368px] animate-fade-up">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="size-10 rounded-xl flex items-center justify-center mb-4 bg-[var(--accent-bg)] text-[var(--cue-dot)] shadow-[var(--shadow-sm)]">
            <Zap size={18} className="fill-current" />
          </div>
          <h1 className="text-[19px] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            登录 CueDo
          </h1>
          <p className="text-[12.5px] mt-1.5 text-[var(--text-muted)]">
            {subtitle ?? '极简对话式 Todo · Nano Linear · AI-Native 任务总线'}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl p-6 space-y-4 bg-[var(--surface-card)] shadow-[var(--shadow-card)]"
        >
          <div>
            <label className="block text-[12px] font-medium mb-1.5 text-[var(--text-secondary)]">
              账号（handle）
            </label>
            <Input
              inputSize="lg"
              required
              autoFocus
              autoComplete="username"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="例如 zed"
              className="font-seq"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium mb-1.5 text-[var(--text-secondary)]">
              密码
            </label>
            <Input
              inputSize="lg"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="输入登录密码"
            />
          </div>

          {error && (
            <div className="rounded-lg px-3 py-2 text-[12px] bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-color)]">
              {error}
            </div>
          )}

          <Button type="submit" size="lg" disabled={submitting} className="w-full">
            <span>{submitting ? '正在登录…' : '登录'}</span>
            <ArrowRight size={14} />
          </Button>
        </form>
      </div>
    </div>
  );
}
