import { integrationConfig } from './integration-config.ts';
import { Errors } from '../errors.ts';
import { eq } from 'drizzle-orm';
import type {
  AppSettingsView,
  LlmProvider,
  StorageDriver,
  UpdateAppSettingsRequest,
} from '@cuedo/shared';
import { generateRandomHex } from '../crypto.ts';
import type { AppDb } from '../db/index.ts';
import { appSettings } from '../db/schema.ts';

/** 标准配置键到环境变量与默认值的权威映射 */
export const SETTING_DEFINITIONS = {
  'instance.name': { env: 'CUEDO_INSTANCE_NAME', defaultValue: 'CueDo' },
  'instance.public_url': { env: 'CUEDO_PUBLIC_URL', defaultValue: '' },
  'feishu.enabled': { env: 'CUEDO_FEISHU_ENABLED', defaultValue: '' },
  'feishu.app_id': { env: 'CUEDO_FEISHU_APP_ID', defaultValue: '' },
  'feishu.app_secret': { env: 'CUEDO_FEISHU_APP_SECRET', defaultValue: '' },
  'feishu.tenant_key': { env: 'CUEDO_FEISHU_TENANT_KEY', defaultValue: '' },
  'llm.provider': {
    env: 'CUEDO_LLM_PROVIDER',
    defaultValue: 'openai_compatible',
  },
  'llm.base_url': {
    env: 'CUEDO_LLM_BASE_URL',
    defaultValue: 'https://api.openai.com/v1',
  },
  'llm.model': { env: 'CUEDO_LLM_MODEL', defaultValue: 'gpt-4o-mini' },
  'llm.api_key': { env: 'CUEDO_LLM_API_KEY', defaultValue: '' },
  'storage.driver': { env: 'CUEDO_STORAGE_DRIVER', defaultValue: 'local' },
  'storage.s3_endpoint': { env: 'CUEDO_S3_ENDPOINT', defaultValue: '' },
  'storage.s3_bucket': { env: 'CUEDO_S3_BUCKET', defaultValue: '' },
  'storage.s3_region': { env: 'CUEDO_S3_REGION', defaultValue: 'auto' },
  'storage.s3_access_key_id': {
    env: 'CUEDO_S3_ACCESS_KEY_ID',
    defaultValue: '',
  },
  'storage.s3_secret_access_key': {
    env: 'CUEDO_S3_SECRET_ACCESS_KEY',
    defaultValue: '',
  },
  'security.session_secret': { env: 'CUEDO_SESSION_SECRET', defaultValue: '' },
} as const;

export type SettingKey = keyof typeof SETTING_DEFINITIONS;

export interface LlmRuntimeConfig {
  provider: LlmProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface S3RuntimeConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * 运行配置管理服务：实现“环境变量优先 > SQLite 持久化 > 默认值”三级读取与密钥脱敏
 */
export class SettingsService {
  private readonly db: AppDb;
  private readonly env: Record<string, string | undefined>;
  private cachedSessionSecret: string | null = null;

  constructor(
    db: AppDb,
    env: Record<string, string | undefined> = process.env,
  ) {
    this.db = db;
    this.env = env;
  }

  /** 判断指定配置键是否被环境变量锁定覆盖 */
  isEnvOverridden(key: SettingKey): boolean {
    const envName = SETTING_DEFINITIONS[key].env;
    const raw = this.env[envName];
    return raw !== undefined && raw !== '';
  }

  /** 获取单个配置键的生效值（环境变量优先） */
  get(key: SettingKey): string {
    const def = SETTING_DEFINITIONS[key];
    const envVal = this.env[def.env];
    if (envVal !== undefined && envVal !== '') {
      return envVal;
    }
    const row = this.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, key))
      .get();
    if (row) return row.value;
    return def.defaultValue;
  }

  /** 写入单个配置键到 SQLite（若被环境变量锁定则忽略不落库） */
  set(key: SettingKey, value: string): boolean {
    if (this.isEnvOverridden(key)) {
      return false;
    }
    const now = new Date().toISOString();
    this.db
      .insert(appSettings)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value, updatedAt: now },
      })
      .run();
    if (key === 'security.session_secret') {
      this.cachedSessionSecret = value;
    }
    return true;
  }

  /** 确保 Session 签名密钥已就绪；若环境变量与数据库均无值则自动生成并落库 */
  ensureSessionSecret(): string {
    const envVal = this.env[SETTING_DEFINITIONS['security.session_secret'].env];
    if (envVal !== undefined && envVal !== '') {
      return envVal;
    }
    if (this.cachedSessionSecret) {
      return this.cachedSessionSecret;
    }
    const row = this.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, 'security.session_secret'))
      .get();
    if (row && row.value.length >= 16) {
      this.cachedSessionSecret = row.value;
      return row.value;
    }
    const secret = generateRandomHex(32);
    const now = new Date().toISOString();
    this.db
      .insert(appSettings)
      .values({ key: 'security.session_secret', value: secret, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: secret, updatedAt: now },
      })
      .run();
    this.cachedSessionSecret = secret;
    return secret;
  }

  /** 读取当前生效的 LLM 运行配置 */
  getLlmConfig(): LlmRuntimeConfig {
    const rawProvider = this.get('llm.provider');
    const provider: LlmProvider =
      rawProvider === 'anthropic' ? 'anthropic' : 'openai_compatible';
    return {
      provider,
      baseUrl: this.get('llm.base_url').replace(/\/+$/, ''),
      model: this.get('llm.model'),
      apiKey: this.get('llm.api_key'),
    };
  }

  /** 是否已配置可用的 LLM API Key */
  isLlmConfigured(): boolean {
    return this.get('llm.api_key').trim().length > 0;
  }

  /** 当前生效的附件存储驱动 */
  getStorageDriver(): StorageDriver {
    return this.get('storage.driver') === 's3' ? 's3' : 'local';
  }

  /** 读取 S3/R2/MinIO 运行配置 */
  getS3Config(): S3RuntimeConfig {
    return {
      endpoint: this.get('storage.s3_endpoint'),
      bucket: this.get('storage.s3_bucket'),
      region: this.get('storage.s3_region') || 'auto',
      accessKeyId: this.get('storage.s3_access_key_id'),
      secretAccessKey: this.get('storage.s3_secret_access_key'),
    };
  }

  /** 获取对外访问基址（去除尾部斜杠） */
  getPublicUrl(fallbackOrigin = ''): string {
    const configured = this.get('instance.public_url').trim();
    const base = configured || fallbackOrigin;
    return base.replace(/\/+$/, '');
  }

  /** 获取最大单文件上传大小（字节），默认 100MB，可通过 CUEDO_MAX_UPLOAD_MB 覆盖 */
  getMaxUploadBytes(): number {
    const rawMb = this.env.CUEDO_MAX_UPLOAD_MB;
    const parsed = rawMb ? Number.parseFloat(rawMb) : 100;
    const mb = Number.isFinite(parsed) && parsed > 0 ? parsed : 100;
    return Math.floor(mb * 1024 * 1024);
  }

  integrations() {
    return integrationConfig(this.env, this);
  }

  /** 返回前端与设置页使用的完整脱敏配置视图 */
  getView(): AppSettingsView {
    const { feishu, oidc } = this.integrations();
    const llm = this.getLlmConfig();
    const s3 = this.getS3Config();
    const envOverridden: Record<string, boolean> = {};
    for (const key of Object.keys(SETTING_DEFINITIONS) as SettingKey[]) {
      if (key === 'security.session_secret') continue;
      envOverridden[key] = this.isEnvOverridden(key);
    }

    return {
      feishu: {
        enabled: feishu.enabled,
        app_id: feishu.appId,
        tenant_key: feishu.tenant,
        has_app_secret: !!feishu.appSecret,
        callback_url: feishu.callback,
        issue: feishu.issue,
      },
      oidc: {
        name: oidc.name,
        issuer: oidc.issue ? '' : oidc.issuer,
        callback_url: oidc.callback,
        issue: oidc.issue,
      },
      instance: {
        name: this.get('instance.name'),
        public_url: this.get('instance.public_url'),
      },
      llm: {
        provider: llm.provider,
        base_url: llm.baseUrl,
        model: llm.model,
        has_api_key: llm.apiKey.trim().length > 0,
      },
      storage: {
        driver: this.getStorageDriver(),
        s3_endpoint: s3.endpoint,
        s3_bucket: s3.bucket,
        s3_region: s3.region,
        has_s3_credentials:
          s3.accessKeyId.trim().length > 0 &&
          s3.secretAccessKey.trim().length > 0,
      },
      env_overridden: envOverridden,
    };
  }

  /** 批量更新未被环境变量锁定的运行配置项 */
  update(patch: UpdateAppSettingsRequest): AppSettingsView {
    return this.db.transaction(() => {
      const before = this.integrations().feishu;
      if (patch.feishu) {
        const f = patch.feishu;
        if (f.enabled !== undefined)
          this.set('feishu.enabled', String(f.enabled));
        if (f.app_id !== undefined) this.set('feishu.app_id', f.app_id);
        if (f.tenant_key !== undefined)
          this.set('feishu.tenant_key', f.tenant_key);
        if (f.app_secret !== undefined)
          this.set('feishu.app_secret', f.app_secret ?? '');
        if (
          before.appId &&
          this.get('feishu.app_id').trim() !== before.appId &&
          before.appSecret &&
          (!f.app_secret || this.isEnvOverridden('feishu.app_secret'))
        ) {
          throw Errors.validation('更换 App ID 时请同时更新对应的 App Secret');
        }
      }
      if (patch.instance) {
        if (patch.instance.name !== undefined) {
          this.set('instance.name', patch.instance.name);
        }
        if (patch.instance.public_url !== undefined) {
          this.set('instance.public_url', patch.instance.public_url);
        }
      }

      if (patch.llm) {
        if (patch.llm.provider !== undefined) {
          this.set('llm.provider', patch.llm.provider);
        }
        if (patch.llm.base_url !== undefined) {
          this.set('llm.base_url', patch.llm.base_url);
        }
        if (patch.llm.model !== undefined) {
          this.set('llm.model', patch.llm.model);
        }
        if (patch.llm.api_key !== undefined) {
          this.set('llm.api_key', patch.llm.api_key);
        }
      }

      if (patch.storage) {
        if (patch.storage.driver !== undefined) {
          this.set('storage.driver', patch.storage.driver);
        }
        if (patch.storage.s3_endpoint !== undefined) {
          this.set('storage.s3_endpoint', patch.storage.s3_endpoint);
        }
        if (patch.storage.s3_bucket !== undefined) {
          this.set('storage.s3_bucket', patch.storage.s3_bucket);
        }
        if (patch.storage.s3_region !== undefined) {
          this.set('storage.s3_region', patch.storage.s3_region);
        }
        if (patch.storage.s3_access_key_id !== undefined) {
          this.set('storage.s3_access_key_id', patch.storage.s3_access_key_id);
        }
        if (patch.storage.s3_secret_access_key !== undefined) {
          this.set(
            'storage.s3_secret_access_key',
            patch.storage.s3_secret_access_key,
          );
        }
      }

      const view = this.getView();
      if (
        view.feishu.enabled &&
        view.feishu.issue &&
        (patch.feishu ||
          (patch.instance?.public_url !== undefined && !before.issue))
      ) {
        throw Errors.validation(view.feishu.issue);
      }
      return view;
    });
  }
}
