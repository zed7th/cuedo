import { useEffect, useRef, useState } from 'react';
import type { Attachment } from '@cuedo/shared';
import { ChevronLeft, ChevronRight, Download, Trash2, X } from 'lucide-react';
import { imageFile } from './bodyFiles';
import { formatBytes, isVideoMime } from '../../lib/format.ts';

interface LightboxProps {
  attachments: Attachment[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
  onDelete?: (attachment: Attachment) => void;
}

/** 附件全屏灯箱预览（支持图片放大、视频内置 controls 流式播放、左右切换） */
export function Lightbox({ attachments, activeId, onSelect, onDelete }: LightboxProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [activeId]);
  const index = activeId ? attachments.findIndex((a) => a.id === activeId) : -1;
  const current = index >= 0 ? attachments[index] : null;

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSelectRef.current(null);
      } else if (e.key === 'ArrowLeft' && index > 0) {
        const prev = attachments[index - 1];
        if (prev) onSelectRef.current(prev.id);
      } else if (e.key === 'ArrowRight' && index < attachments.length - 1) {
        const next = attachments[index + 1];
        if (next) onSelectRef.current(next.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current, index, attachments]);

  if (!current) return null;

  const isImg = imageFile(current.filename, current.mime_type);
  const isVid = isVideoMime(current.mime_type);

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-[var(--surface-workspace)] text-[var(--text-primary)]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onSelect(null);
      }}
    >
      {/* 顶部工具栏 */}
      <div className="flex items-center justify-between gap-3 flex-wrap px-5 py-3.5 border-b border-[var(--border-default)]">
        <div className="min-w-0">
          <div className="text-sm font-medium truncate">{current.filename}</div>
          <div className="text-xs text-[var(--text-muted)] flex flex-wrap break-all items-center gap-2 mt-0.5">
            <span>{current.mime_type}</span>
            <span>·</span>
            <span className="font-seq">{formatBytes(current.size_bytes)}</span>
            {attachments.length > 1 && (
              <>
                <span>·</span>
                <span className="font-seq">
                  {index + 1} / {attachments.length}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <a
            href={current.url}
            download={current.filename}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs bg-[var(--surface-card)] border border-[var(--control-border)] hover:bg-[var(--surface-hover)] shadow-[var(--shadow-sm)] transition-colors"
          >
            <Download size={14} />
            <span>下载</span>
          </a>
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(current)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs bg-[var(--danger-bg)] text-[var(--danger-color)] hover:brightness-95 transition-colors cursor-pointer"
            >
              <Trash2 size={14} />
              <span>删除</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="rounded-lg p-1.5 bg-[var(--surface-card)] border border-[var(--control-border)] hover:bg-[var(--surface-hover)] shadow-[var(--shadow-sm)] transition-colors cursor-pointer"
            aria-label="关闭预览"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* 主体媒体预览区 */}
      <div
        className="relative flex-1 flex items-center justify-center p-6 overflow-hidden"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onSelect(null);
        }}
      >
        {index > 0 && (
          <button
            type="button"
            onClick={() => {
              const prev = attachments[index - 1];
              if (prev) onSelect(prev.id);
            }}
            className="absolute left-4 z-10 rounded-full p-2.5 bg-[var(--surface-card)] border border-[var(--control-border)] hover:bg-[var(--surface-hover)] shadow-[var(--shadow-sm)] transition-colors cursor-pointer"
            aria-label="上一个附件"
          >
            <ChevronLeft size={20} />
          </button>
        )}

        {failed ? (
          <div role="alert" className="text-sm text-[var(--text-secondary)]">
            预览加载失败，可下载原文件或
            <button
              type="button"
              className="text-[var(--accent-bg)] cursor-pointer"
              onClick={() => setFailed(false)}
            >
              重试
            </button>
          </div>
        ) : isImg ? (
          <img
            src={current.url}
            onError={() => setFailed(true)}
            alt={current.caption ?? current.filename}
            className="max-h-full max-w-full object-contain rounded-lg shadow-[var(--shadow-md)]"
          />
        ) : isVid ? (
          <video
            key={current.id}
            src={current.url}
            onError={() => setFailed(true)}
            controls
            autoPlay
            className="max-h-full max-w-full rounded-lg shadow-[var(--shadow-md)] bg-[var(--bg-subtle)]"
          />
        ) : (
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-8 py-10 text-center max-w-md">
            <p className="text-sm font-medium">{current.filename}</p>
            <p className="text-xs text-[var(--text-muted)] mt-2">
              此文件类型暂不支持网页直接预览，可点击上方下载查看。
            </p>
          </div>
        )}

        {index < attachments.length - 1 && (
          <button
            type="button"
            onClick={() => {
              const next = attachments[index + 1];
              if (next) onSelect(next.id);
            }}
            className="absolute right-4 z-10 rounded-full p-2.5 bg-[var(--surface-card)] border border-[var(--control-border)] hover:bg-[var(--surface-hover)] shadow-[var(--shadow-sm)] transition-colors cursor-pointer"
            aria-label="下一个附件"
          >
            <ChevronRight size={20} />
          </button>
        )}
      </div>

      {/* 底部多模态摘要说明 */}
      {current.caption && (
        <div className="px-6 py-3 border-t border-[var(--border-default)] text-center text-xs text-[var(--text-secondary)] bg-[var(--surface-card)] max-h-40 overflow-y-auto break-words">
          {current.caption}
        </div>
      )}
    </div>
  );
}
