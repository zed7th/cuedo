import type { S3Client as BunS3Client } from 'bun';
import { createReadStream, mkdirSync } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import type { StorageDriver } from '@cuedo/shared';
import { Errors } from '../errors.ts';
import type { S3RuntimeConfig, SettingsService } from './settings.ts';

/** 运行时延迟加载 Bun 内置 S3Client，避免 @hono/cli 在 Node 下打包失败 */
function loadBunS3ClientConstructor(): typeof BunS3Client {
  if (typeof Bun === 'undefined') {
    throw Errors.validation('S3BlobStore 仅支持在 Bun 运行时中启用');
  }
  const base =
    typeof import.meta.url === 'string' && import.meta.url.startsWith('file:')
      ? import.meta.url
      : pathToFileURL(join(process.cwd(), 'package.json')).href;
  const req = createRequire(base);
  const bunMod = 'bun';
  const { S3Client } = req(bunMod) as { S3Client: typeof BunS3Client };
  return S3Client;
}

/** 规格第 9 节定义的极薄 BlobStore 抽象接口 */
export interface BlobGetResult {
  stream: ReadableStream<Uint8Array>;
  size: number;
  start: number;
  end: number;
  etag?: string;
}

export interface BlobStore {
  driver: StorageDriver;
  put(key: string, data: Uint8Array | Blob, contentType: string): Promise<void>;
  get(
    key: string,
    range?: { start: number; end?: number },
  ): Promise<BlobGetResult | null>;
  presignGet?(key: string, expiresInSec?: number): Promise<string>;
  delete(key: string): Promise<void>;
}

/** 清洗上传文件名，移除路径分隔符、控制字符与危险片段，防止路径穿越 */
export function sanitizeFilename(rawName: string): string {
  // 仅保留路径最后一段，并剥离控制字符与非法字符
  const base = rawName.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'attachment';
  }
  return cleaned;
}

/** 校验并生成规范化对象存储 Key：{space_id}/{yyyy}/{mm}/{id}_{safe_name} */
export function buildStorageKey(
  spaceId: string,
  attachmentId: string,
  filename: string,
  now = new Date(),
): string {
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const safeName = sanitizeFilename(filename);
  const safeSpaceId = spaceId.replace(/[^a-zA-Z0-9_-]/g, '');
  return `${safeSpaceId}/${yyyy}/${mm}/${attachmentId}_${safeName}`;
}

/** 解析 HTTP Range 请求头（支持 bytes=start-end、bytes=start-、bytes=-suffix） */
export function parseByteRange(
  rangeHeader: string,
  totalSize: number,
): { start: number; end: number } | 'invalid' | null {
  if (!rangeHeader.trim()) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return 'invalid';

  const [, rawStart, rawEnd] = match;
  if (totalSize <= 0) return 'invalid';

  // 后缀范围：bytes=-500
  if (!rawStart && rawEnd) {
    const suffix = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'invalid';
    const start = Math.max(0, totalSize - suffix);
    return { start, end: totalSize - 1 };
  }

  if (!rawStart) return 'invalid';
  const start = Number.parseInt(rawStart, 10);
  if (!Number.isFinite(start) || start < 0 || start >= totalSize) {
    return 'invalid';
  }

  let end = totalSize - 1;
  if (rawEnd) {
    const parsedEnd = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(parsedEnd) || parsedEnd < start) {
      return 'invalid';
    }
    end = Math.min(parsedEnd, totalSize - 1);
  }
  return { start, end };
}

/**
 * 本地文件系统 BlobStore 实现（默认驱动，支持防路径穿越与 HTTP Range 分片流）
 */
export class LocalBlobStore implements BlobStore {
  public readonly driver: StorageDriver = 'local';
  private readonly rootDir: string;

  constructor(dataDir: string) {
    this.rootDir = resolve(dataDir, 'blobs');
    mkdirSync(this.rootDir, { recursive: true });
  }

  /** 将 storageKey 安全映射到磁盘路径，严格拦截 `..` 与越界访问 */
  private resolveSafePath(key: string): string {
    if (!key || key.includes('\0') || key.startsWith('/') || key.startsWith('\\')) {
      throw Errors.validation('非法的存储路径键');
    }
    const segments = key.split(/[\\/]/);
    if (segments.some((seg) => seg === '..' || seg === '.')) {
      throw Errors.validation('存储路径禁止包含相对目录跳转');
    }
    const fullPath = resolve(this.rootDir, key);
    if (fullPath !== this.rootDir && !fullPath.startsWith(`${this.rootDir}${sep}`)) {
      throw Errors.validation('存储路径超出授权数据目录');
    }
    return fullPath;
  }

  async put(key: string, data: Uint8Array | Blob, _contentType: string): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await mkdir(dirname(fullPath), { recursive: true });
    if (typeof Bun !== 'undefined') {
      await Bun.write(fullPath, data);
      return;
    }
    const bytes =
      data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
    await writeFile(fullPath, bytes);
  }

  async get(
    key: string,
    range?: { start: number; end?: number },
  ): Promise<BlobGetResult | null> {
    const fullPath = this.resolveSafePath(key);
    let fileStat;
    try {
      fileStat = await stat(fullPath);
    } catch {
      return null;
    }

    const size = fileStat.size;
    const etag = `"${size.toString(16)}-${Math.trunc(fileStat.mtimeMs).toString(16)}"`;

    if (size === 0) {
      return {
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.close();
          },
        }),
        size: 0,
        start: 0,
        end: 0,
        etag,
      };
    }

    const start = range ? Math.max(0, Math.min(range.start, size - 1)) : 0;
    const end =
      range?.end !== undefined
        ? Math.max(start, Math.min(range.end, size - 1))
        : size - 1;

    if (typeof Bun !== 'undefined') {
      const file = Bun.file(fullPath);
      // BunFile.slice 接收左闭右开区间 [start, end + 1)
      const sliced = start === 0 && end === size - 1 ? file : file.slice(start, end + 1);

      return {
        stream: sliced.stream() as ReadableStream<Uint8Array>,
        size,
        start,
        end,
        etag,
      };
    }

    // Node.js 运行时回落（供 @hono/cli 内存态调试使用）
    const nodeStream = createReadStream(fullPath, { start, end });
    return {
      stream: Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>,
      size,
      start,
      end,
      etag,
    };
  }

  async delete(key: string): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await rm(fullPath, { force: true });
  }
}

/**
 * 基于 Bun 原生 S3Client 的对象存储实现（零 AWS SDK 依赖）
 */
export class S3BlobStore implements BlobStore {
  public readonly driver: StorageDriver = 's3';
  private readonly client: BunS3Client;

  constructor(config: S3RuntimeConfig) {
    if (!config.bucket || !config.accessKeyId || !config.secretAccessKey) {
      throw Errors.validation('S3 存储配置不完整，请检查 bucket 与访问密钥');
    }
    const S3ClientCtor = loadBunS3ClientConstructor();
    this.client = new S3ClientCtor({
      endpoint: config.endpoint || undefined,
      bucket: config.bucket,
      region: config.region || 'auto',
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    });
  }

  async put(key: string, data: Uint8Array | Blob, contentType: string): Promise<void> {
    await this.client.write(key, data, { type: contentType });
  }

  async get(
    key: string,
    range?: { start: number; end?: number },
  ): Promise<BlobGetResult | null> {
    const file = this.client.file(key);
    const exists = await file.exists();
    if (!exists) return null;
    const fileStat = await file.stat();
    const size = fileStat.size;
    const start = range ? Math.max(0, Math.min(range.start, Math.max(0, size - 1))) : 0;
    const end =
      range?.end !== undefined
        ? Math.max(start, Math.min(range.end, Math.max(0, size - 1)))
        : Math.max(0, size - 1);

    const sliced =
      size > 0 && (start > 0 || end < size - 1) ? file.slice(start, end + 1) : file;
    return {
      stream: sliced.stream() as ReadableStream<Uint8Array>,
      size,
      start,
      end,
      etag: fileStat.etag,
    };
  }

  async presignGet(key: string, expiresInSec = 300): Promise<string> {
    return this.client.presign(key, {
      expiresIn: expiresInSec,
      method: 'GET',
    });
  }

  async delete(key: string): Promise<void> {
    await this.client.delete(key);
  }
}

/**
 * 存储路由器：按当前配置与附件记录的 storage_driver 选择对应的 BlobStore 实例
 */
export class BlobStoreManager {
  private readonly localStore: LocalBlobStore;
  private readonly settings: SettingsService;
  private readonly overrideS3Store?: BlobStore;

  constructor(
    dataDir: string,
    settings: SettingsService,
    overrideS3Store?: BlobStore,
  ) {
    this.localStore = new LocalBlobStore(dataDir);
    this.settings = settings;
    this.overrideS3Store = overrideS3Store;
  }

  /** 获取当前写入默认使用的 BlobStore */
  getActiveStore(): BlobStore {
    const driver = this.settings.getStorageDriver();
    return this.getStoreByDriver(driver);
  }

  /** 根据附件元数据的 storage_driver 获取读取/删除所需的 BlobStore */
  getStoreByDriver(driver: StorageDriver): BlobStore {
    if (driver === 's3') {
      if (this.overrideS3Store) return this.overrideS3Store;
      return new S3BlobStore(this.settings.getS3Config());
    }
    return this.localStore;
  }
}
