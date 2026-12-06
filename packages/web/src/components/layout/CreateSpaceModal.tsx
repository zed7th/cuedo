import { useEffect, useState, type FormEvent } from 'react';
import { SLUG_REGEX, slugifySpaceName, type Space } from '@cuedo/shared';
import { api, ApiClientError } from '../../lib/api.ts';
import { Modal } from '../ui/Modal.tsx';

interface CreateSpaceModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (space: Space) => void;
}

/** 新建 Space 极简弹窗 */
export function CreateSpaceModal({ open, onClose, onCreated }: CreateSpaceModalProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setSlug('');
      setSlugTouched(false);
      setDescription('');
      setError(null);
    }
  }, [open]);

  const handleNameChange = (val: string) => {
    setName(val);
    if (!slugTouched) {
      setSlug(val.trim() ? slugifySpaceName(val) : '');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanName = name.trim();
    const cleanSlug = slug.trim().toLowerCase();
    if (!cleanName) {
      setError('请输入空间名称');
      return;
    }
    if (cleanSlug && !SLUG_REGEX.test(cleanSlug)) {
      setError('Slug 必须为 1-48 位小写字母、数字或连字符，且以字母或数字开头');
      return;
    }

    setSubmitting(true);
    try {
      const space = await api.createSpace({
        name: cleanName,
        slug: cleanSlug || undefined,
        description: description.trim() || null,
      });
      onCreated(space);
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : '创建空间失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="新建 Space"
      subtitle="Space 默认仅自己可见，随时可邀请人类成员或挂载外部 Agent。"
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            空间名称
          </label>
          <input
            type="text"
            required
            autoFocus
            maxLength={80}
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="例如：核心研发、产品运营、个人杂记"
            className="cuedo-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            短标识（Slug，用于 URL / CLI / MCP）
          </label>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-seq" style={{ color: 'var(--text-muted)' }}>
              /spaces/
            </span>
            <input
              type="text"
              maxLength={48}
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
              placeholder="自动生成，如 core-dev"
              className="cuedo-input flex-1 px-3 py-2 text-sm font-seq"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            简介（可选）
          </label>
          <textarea
            rows={2}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="一句话描述这个空间的协作目标或范围"
            className="cuedo-input w-full px-3 py-2 text-sm resize-none"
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

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-secondary)',
              border: '1px solid var(--border-default)',
            }}
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-60"
            style={{
              backgroundColor: 'var(--accent-bg)',
              color: 'var(--accent-fg)',
            }}
          >
            {submitting ? '正在创建…' : '创建空间'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
