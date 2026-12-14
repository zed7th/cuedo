import { version } from '../package.json';

export const CUEDO_VERSION = version;
export const RELEASE_REPOSITORY = 'zed7th/cuedo';
export const GITHUB_RELEASES = `https://github.com/${RELEASE_REPOSITORY}/releases`;
export const LATEST_RELEASE_API = `https://api.github.com/repos/${RELEASE_REPOSITORY}/releases/latest`;
export const RELEASE_PLATFORMS = [
  'linux-x64',
  'linux-arm64',
  'darwin-x64',
  'darwin-arm64',
  'windows-x64',
] as const;
export type ReleasePlatform = (typeof RELEASE_PLATFORMS)[number];

export function releaseVersion(input: string): string {
  if (typeof input !== 'string' || !/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(input))
    throw new Error('版本号应为 v主版本.次版本.修订号，例如 v0.2.0');
  return input.replace(/^v/, '');
}

export function releaseAsset(platform: ReleasePlatform) {
  return 'cuedo-' + platform + (platform.startsWith('windows-') ? '.zip' : '.tar.gz');
}

/** 安装和升级使用同一份脚本模板。只把经过校验的版本号写入命令。 */
export function renderInstaller(template: string, version = CUEDO_VERSION) {
  return template
    .replaceAll('__CUEDO_VERSION__', releaseVersion(version))
    .replaceAll('__CUEDO_REPOSITORY__', RELEASE_REPOSITORY);
}
