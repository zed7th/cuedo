import { OidcButton } from './OidcButton';
import { useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { api, ApiClientError } from '@/lib/api.ts';
import { AuthFrame } from './AuthFrame';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';

interface LoginPageProps {
  onSuccess: () => void;
  subtitle?: string;
}

export function LoginPage({ onSuccess, subtitle }: LoginPageProps) {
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
    <AuthFrame title="登录 CueDo" subtitle={subtitle ?? '登录后继续处理你的任务。'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="LoginPage-handle"
            className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]"
          >
            登录账号
          </label>
          <Input
            id="LoginPage-handle"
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
          <label
            htmlFor="LoginPage-password"
            className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]"
          >
            密码
          </label>
          <Input
            id="LoginPage-password"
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
        <OidcButton disabled={submitting} onError={setError} />
      </form>
    </AuthFrame>
  );
}
