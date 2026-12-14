import { useEffect, useState, type FormEvent } from 'react';
import { SLUG_REGEX, slugifySpaceName, type Space } from '@cuedo/shared';
import { api, ApiClientError } from '@/lib/api.ts';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Textarea } from '../ui/textarea.tsx';

interface CreateSpaceModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (space: Space) => void;
}

/** 新建 Space 极简弹窗（基于 shadcn/ui Dialog + Input + Textarea + Button） */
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
      title="新建空间"
      subtitle="每个空间管理一组任务。默认只有你能看到，可随时邀请成员或 Agent。"
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-5">
        <div>
          <label
            htmlFor="CreateSpaceModal-name"
            className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]"
          >
            空间名称
          </label>
          <Input
            id="CreateSpaceModal-name"
            inputSize="lg"
            required
            autoFocus
            maxLength={80}
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="例如：核心研发、产品运营、个人杂记"
          />
        </div>

        <div>
          <label
            className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]"
            htmlFor="space-address"
          >
            空间地址标识（也用于 CLI 和 MCP）
          </label>
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] font-seq text-[var(--text-muted)]">/spaces/</span>
            <Input
              inputSize="lg"
              maxLength={48}
              id="space-address"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
              placeholder="自动生成，如 core-dev"
              className="flex-1 font-seq"
            />
          </div>
        </div>

        <div>
          <label className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
            简介（可选）
          </label>
          <Textarea
            rows={2}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="一句话描述这个空间的协作目标或范围"
            className="resize-none text-[13px]"
          />
        </div>

        {error && (
          <div className="rounded-lg px-3 py-2 text-[12px] bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-color)]">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? '正在创建…' : '创建空间'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
