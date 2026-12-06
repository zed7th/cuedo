import { useState, type FormEvent } from 'react';
import { HANDLE_REGEX, slugifySpaceName } from '@cuedo/shared';
import { ArrowRight, Moon, Sun, Zap } from 'lucide-react';
import { api, ApiClientError } from '../../lib/api.ts';
import type { ThemeMode } from '../../lib/theme.ts';

interface SetupPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onCompleted: (initialSpaceSlug: string) => void;
}

/** 首次初始化极简 1 步引导页：设置管理员账号与首个 Space */
export function SetupPage({ theme, onToggleTheme, onCompleted }: SetupPageProps) {
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [spaceName, setSpaceName] = useState('收件箱');
  const [spaceSlug, setSpaceSlug] = useState('inbox');
  const [slugTouched, setSlugTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSpaceNameChange = (val: string) => {
    setSpaceName(val);
    if (!slugTouched) {
      setSpaceSlug(val.trim() === '收件箱' ? 'inbox' : slugifySpaceName(val, 'inbox'));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanHandle = handle.trim().toLowerCase();
    if (!HANDLE_REGEX.test(cleanHandle)) {
      setError('账号标识需为 2-32 位小写字母、数字、下划线或连字符，且以字母或数字开头');
      return;
    }
    if (!name.trim()) {
      setError('请填写你的展示姓名');
      return;
    }
    if (password.length < 8) {
      setError('密码长度至少 8 位');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.setup({
        handle: cleanHandle,
        name: name.trim(),
        password,
        initial_space_name: spaceName.trim() || '收件箱',
        initial_space_slug: spaceSlug.trim().toLowerCase() || 'inbox',
      });
      onCompleted(res.space.slug);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('初始化失败，请稍后重试');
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
      {/* 右上角主题切换 */}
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
        {/* 品牌头 */}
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
            欢迎使用 CueDo
          </h1>
          <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            1 步完成实例初始化：创建首个管理员账号与默认工作空间
          </p>
        </div>

        {/* 表单卡片 */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl p-6 space-y-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                你的姓名
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如 Zed"
                className="cuedo-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                登录账号（@handle）
              </label>
              <input
                type="text"
                required
                value={handle}
                onChange={(e) => setHandle(e.target.value.toLowerCase())}
                placeholder="例如 zed"
                className="cuedo-input w-full px-3 py-2 text-sm font-seq"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              设置密码
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 8 位字符"
              className="cuedo-input w-full px-3 py-2 text-sm"
            />
          </div>

          <div
            className="pt-3 mt-1 space-y-3"
            style={{ borderTop: '1px solid var(--border-subtle)' }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  首个 Space 名称
                </label>
                <input
                  type="text"
                  required
                  value={spaceName}
                  onChange={(e) => handleSpaceNameChange(e.target.value)}
                  placeholder="收件箱"
                  className="cuedo-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  空间 Slug
                </label>
                <input
                  type="text"
                  required
                  value={spaceSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSpaceSlug(e.target.value.toLowerCase());
                  }}
                  placeholder="inbox"
                  className="cuedo-input w-full px-3 py-2 text-sm font-seq"
                />
              </div>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Space 彼此平等：仅 1 人时天然私密，邀请人类或外部 Agent 后即成共享空间。
            </p>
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
            <span>{submitting ? '正在初始化…' : '创建并进入 CueDo'}</span>
            <ArrowRight size={15} />
          </button>
        </form>
      </div>
    </div>
  );
}
