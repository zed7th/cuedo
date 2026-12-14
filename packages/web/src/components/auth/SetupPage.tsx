import { useState, type FormEvent } from 'react';
import { HANDLE_REGEX, slugifySpaceName } from '@cuedo/shared';
import { ArrowRight } from 'lucide-react';
import { api, ApiClientError } from '@/lib/api.ts';
import { AuthFrame } from './AuthFrame';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import { Separator } from '../ui/separator.tsx';

interface SetupPageProps {
  onCompleted: (initialSpaceSlug: string) => void;
}

export function SetupPage({ onCompleted }: SetupPageProps) {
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
    <AuthFrame title="欢迎使用 CueDo" subtitle="创建管理员账号和第一个空间。">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="SetupPage-name"
              className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]"
            >
              你的姓名
            </label>
            <Input
              id="SetupPage-name"
              inputSize="lg"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如 Zed"
            />
          </div>
          <div>
            <label
              htmlFor="SetupPage-handle"
              className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]"
            >
              登录账号
            </label>
            <Input
              id="SetupPage-handle"
              inputSize="lg"
              required
              value={handle}
              onChange={(e) => setHandle(e.target.value.toLowerCase())}
              placeholder="例如 zed"
              className="font-seq"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="SetupPage-password"
            className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]"
          >
            设置密码
          </label>
          <Input
            id="SetupPage-password"
            inputSize="lg"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="至少 8 位字符"
          />
        </div>

        <Separator />

        <div className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="SetupPage-spaceName"
                className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]"
              >
                首个空间名称
              </label>
              <Input
                id="SetupPage-spaceName"
                inputSize="lg"
                required
                value={spaceName}
                onChange={(e) => handleSpaceNameChange(e.target.value)}
                placeholder="收件箱"
              />
            </div>
            <div>
              <label
                htmlFor="SetupPage-spaceSlug"
                className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]"
              >
                地址标识（Slug）
              </label>
              <Input
                id="SetupPage-spaceSlug"
                inputSize="lg"
                required
                value={spaceSlug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSpaceSlug(e.target.value.toLowerCase());
                }}
                placeholder="inbox"
                className="font-seq"
              />
            </div>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            地址标识用于空间链接。空间默认仅自己可见，之后可邀请成员或 Agent。
          </p>
        </div>

        {error && (
          <div className="rounded-lg px-3 py-2 text-[12px] bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-color)]">
            {error}
          </div>
        )}

        <Button type="submit" size="lg" disabled={submitting} className="w-full">
          <span>{submitting ? '正在初始化…' : '创建并进入 CueDo'}</span>
          <ArrowRight size={14} />
        </Button>
      </form>
    </AuthFrame>
  );
}
