/// <reference types="bun" />
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CliSetup } from '../src/components/settings/CliSetup';

test('CLI 安装从 GitHub 获取最新正式版，只有登录命令使用当前实例', () => {
  const html = renderToStaticMarkup(
    <CliSetup origin="https://tasks.example.test/" copiedKey={null} onCopy={async () => {}} />,
  );
  for (const value of [
    'href="https://github.com/zed7th/cuedo/releases"',
    'macOS / Linux',
    'PowerShell',
    'curl -fsSL https://github.com/zed7th/cuedo/releases/latest/download/install.sh | sh',
    'cuedo login https://tasks.example.test',
    '复制安装命令',
    '复制登录命令',
    'cuedo upgrade',
  ])
    expect(html).toContain(value);
  expect(html).not.toContain('tasks.example.test/install');
  expect(html).not.toContain('--token');
});
