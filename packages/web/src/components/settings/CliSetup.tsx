import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { GITHUB_RELEASES } from '@cuedo/shared';
import { Button } from '../ui/button';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';

interface Props {
  origin: string;
  copiedKey: string | null;
  onCopy: (key: string, text: string, message: string) => Promise<void>;
}

export function CliSetup({ origin, copiedKey, onCopy }: Props) {
  const [platform, setPlatform] = useState(() =>
    typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent) ? 'windows' : 'unix',
  );
  const url = new URL(origin).origin;
  // 仅把常规主机名、IP 和端口直接拼入可复制的命令。
  if (!/^https?:\/\/[a-z0-9._:\[\]-]+$/i.test(url)) return null;
  const download = GITHUB_RELEASES + '/latest/download';
  const install =
    platform === 'windows'
      ? `irm ${download}/install.ps1 | iex`
      : `curl -fsSL ${download}/install.sh | sh`;
  const commands = [
    [platform, '安装', install],
    ['login', '登录', `cuedo login ${url}`],
  ] as const;
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">
          CueDo CLI{' '}
          <a
            className="ml-1 text-xs font-normal text-[var(--text-muted)] hover:text-[var(--accent-bg)]"
            href={GITHUB_RELEASES}
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub Releases ↗
          </a>
        </h3>
        <Tabs value={platform} onValueChange={setPlatform}>
          <TabsList aria-label="安装平台" className="h-7">
            <TabsTrigger value="unix" className="text-xs">
              macOS / Linux
            </TabsTrigger>
            <TabsTrigger value="windows" className="text-xs">
              PowerShell
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="rounded-md bg-[var(--bg-code)] px-2.5 py-1">
        {commands.map(([id, label, command]) => (
          <div key={id} className="flex items-center gap-2 py-1">
            <span className="shrink-0 text-xs text-[var(--text-muted)]">{label}</span>
            <code className="min-w-0 flex-1 break-all text-[11.5px] tracking-[-0.015em]">{command}</code>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={'复制' + label + '命令'}
              title={'复制' + label + '命令'}
              onClick={() => void onCopy('cli-' + id, command, label + '命令已复制')}
            >
              {copiedKey === 'cli-' + id ? <Check size={13} /> : <Copy size={13} />}
            </Button>
          </div>
        ))}
      </div>
      <p className="text-xs text-[var(--text-muted)]">
        登录时在浏览器选择身份和空间。已安装可运行 <code>cuedo upgrade</code>。
      </p>
    </section>
  );
}
