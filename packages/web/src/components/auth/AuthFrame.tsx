import type { ReactNode } from 'react';
import { Brand } from '../ui/Brand';
import { LayersArtwork } from '../ui/LayersArtwork';

/** 登录、初始化与邀请共用的浅色入口。 */
export function AuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-dvh grid place-items-center p-3 sm:p-8">
      <div className="w-full max-w-[480px] lg:max-w-[920px] grid lg:grid-cols-[.9fr_1.1fr] rounded-xl p-2 bg-[var(--surface-card)] border border-[var(--border-default)] shadow-[var(--shadow-sm)] animate-fade-up">
        <div className="brand-surface relative flex items-center lg:items-start justify-between lg:flex-col overflow-hidden rounded-lg px-5 lg:p-8 h-20 lg:h-auto">
          <Brand />
          <div className="absolute w-44 -right-6 lg:w-full lg:right-0 top-1/2 -translate-y-1/2">
            <LayersArtwork />
          </div>
          <p className="hidden lg:block text-sm text-[var(--text-secondary)]">人与 AI 的协作空间</p>
        </div>
        <div className="min-w-0 px-4 py-7 sm:px-9 sm:py-10 self-center">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-2 text-sm text-[var(--text-muted)]">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </main>
  );
}
