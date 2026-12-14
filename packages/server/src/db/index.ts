import { EVENT_SOURCES, EVENT_TYPES } from '@cuedo/shared';
import type { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { SQLiteBunSession } from 'drizzle-orm/bun-sqlite/session';
import {
  createTableRelationsHelpers,
  extractTablesRelationalConfig,
} from 'drizzle-orm/relations';
import { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core/db';
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core/dialect';
import { schema } from './schema.ts';

export type AppDb = BunSQLiteDatabase<typeof schema>;

/** 获取兼容 file: 与 @hono/cli data: 模块上下文的 require 加载器 */
function getRuntimeRequire(): NodeRequire {
  const base =
    typeof import.meta.url === 'string' && import.meta.url.startsWith('file:')
      ? import.meta.url
      : pathToFileURL(join(process.cwd(), 'package.json')).href;
  return createRequire(base);
}

/** 将 Drizzle 绑定参数归一化为 node:sqlite 可接受的原始标量 */
function normalizeNodeSqliteParams(params: unknown[]): unknown[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

/**
 * 在 Node.js 运行时（如 @hono/cli）基于内置 node:sqlite 构造与 bun:sqlite 同构的客户端包装
 */
function openNodeSqliteCompat(dbPath: string): Database {
  const req = getRuntimeRequire();
  const nodeSqliteMod = 'node:sqlite';
  const { DatabaseSync } = req(nodeSqliteMod) as {
    DatabaseSync: new (path: string) => {
      exec: (sql: string) => void;
      prepare: (sql: string) => {
        run: (...params: unknown[]) => unknown;
        all: (...params: unknown[]) => unknown[];
        setReturnArrays: (enabled: boolean) => void;
      };
      close: () => void;
    };
  };

  const nativeDb = new DatabaseSync(dbPath);
  const compat = {
    exec(sql: string) {
      nativeDb.exec(sql);
    },
    prepare(sql: string) {
      const stmt = nativeDb.prepare(sql);
      return {
        run(...params: unknown[]) {
          return stmt.run(...normalizeNodeSqliteParams(params));
        },
        all(...params: unknown[]) {
          stmt.setReturnArrays(false);
          return stmt.all(...normalizeNodeSqliteParams(params));
        },
        values(...params: unknown[]) {
          stmt.setReturnArrays(true);
          return stmt.all(...normalizeNodeSqliteParams(params));
        },
      };
    },
    transaction<T extends (...args: unknown[]) => unknown>(fn: T) {
      const runWithMode =
        (mode: 'DEFERRED' | 'IMMEDIATE' | 'EXCLUSIVE') =>
        (...args: Parameters<T>): ReturnType<T> => {
          nativeDb.exec(`BEGIN ${mode}`);
          try {
            const res = fn(...args) as ReturnType<T>;
            nativeDb.exec('COMMIT');
            return res;
          } catch (err) {
            try {
              nativeDb.exec('ROLLBACK');
            } catch {
              // 忽略回滚二次异常
            }
            throw err;
          }
        };
      const wrapped = runWithMode('DEFERRED') as ReturnType<typeof runWithMode> & {
        deferred: typeof runWithMode extends (...a: never[]) => infer R ? R : never;
        immediate: typeof runWithMode extends (...a: never[]) => infer R ? R : never;
        exclusive: typeof runWithMode extends (...a: never[]) => infer R ? R : never;
      };
      wrapped.deferred = runWithMode('DEFERRED');
      wrapped.immediate = runWithMode('IMMEDIATE');
      wrapped.exclusive = runWithMode('EXCLUSIVE');
      return wrapped;
    },
    close() {
      nativeDb.close();
    },
  };

  return compat as unknown as Database;
}

/** 按当前运行时打开 SQLite 连接（Bun 走原生 bun:sqlite，Node/@hono/cli 走内置 node:sqlite） */
function openSqliteDatabase(dbPath: string): Database {
  if (typeof Bun !== 'undefined') {
    const req = getRuntimeRequire();
    const bunSqliteMod = 'bun:sqlite';
    const { Database: BunDatabase } = req(bunSqliteMod) as {
      Database: typeof Database;
    };
    return new BunDatabase(dbPath, { create: true });
  }
  return openNodeSqliteCompat(dbPath);
}

/** 基于同步 SQLite 客户端构造 Drizzle 实例（避免静态引入 bun:sqlite 阻断 @hono/cli 打包） */
function createDrizzleInstance(client: Database): AppDb {
  const dialect = new SQLiteSyncDialect();
  const tablesConfig = extractTablesRelationalConfig(
    schema,
    createTableRelationsHelpers,
  );
  const relationalSchema = {
    fullSchema: schema,
    schema: tablesConfig.tables,
    tableNamesMap: tablesConfig.tableNamesMap,
  };
  const session = new SQLiteBunSession(client, dialect, relationalSchema, {});
  const db = new BaseSQLiteDatabase('sync', dialect, session, relationalSchema);
  (db as unknown as { $client: Database }).$client = client;
  return db as unknown as AppDb;
}

const EVENT_COLUMNS = `
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  item_seq INTEGER NOT NULL,
  item_version INTEGER NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(id),
  source TEXT NOT NULL CHECK (source IN ('${EVENT_SOURCES.join("', '")}')),
  type TEXT NOT NULL CHECK (type IN ('${EVENT_TYPES.join("', '")}')),
  raw_input TEXT,
  diff TEXT NOT NULL,
  created_at TEXT NOT NULL
`;
const EVENT_INDEXES = `
CREATE INDEX IF NOT EXISTS idx_events_space_created ON events(space_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_item_ver ON events(item_id, item_version DESC);
`;

/** 幂等初始化全量表结构与索引的 DDL 语句 */
const INIT_SQL = `
CREATE TABLE IF NOT EXISTS actors (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('human', 'agent')),
  description TEXT,
  owner_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  password_hash TEXT,
  instance_role TEXT NOT NULL DEFAULT 'member' CHECK(instance_role IN ('admin','member')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  allowed_space_ids TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_tokens_actor ON api_tokens(actor_id);

CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  next_seq INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS space_members (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (space_id, actor_id)
);
CREATE INDEX IF NOT EXISTS idx_space_members_actor ON space_members(actor_id);

CREATE TABLE IF NOT EXISTS invite_links (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  created_by TEXT NOT NULL REFERENCES actors(id),
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invite_links_space ON invite_links(space_id);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'cue', 'done', 'canceled')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('urgent', 'high', 'normal', 'low')),
  tags TEXT NOT NULL DEFAULT '[]',
  creator_id TEXT NOT NULL REFERENCES actors(id),
  assignee_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  cue_to_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  parent_seq INTEGER,
  snapshot TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  due_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_space_seq ON items(space_id, seq);
CREATE INDEX IF NOT EXISTS idx_items_space_status ON items(space_id, status);
CREATE INDEX IF NOT EXISTS idx_items_cue_lookup ON items(status, cue_to_id);
CREATE INDEX IF NOT EXISTS idx_items_assignee_status ON items(assignee_id, status);

CREATE TABLE IF NOT EXISTS events (${EVENT_COLUMNS});
${EVENT_INDEXES}

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  item_id TEXT REFERENCES items(id) ON DELETE SET NULL,
  uploader_id TEXT NOT NULL REFERENCES actors(id),
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  storage_driver TEXT NOT NULL CHECK (storage_driver IN ('local', 's3')),
  storage_key TEXT NOT NULL,
  caption TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_space ON attachments(space_id);
CREATE INDEX IF NOT EXISTS idx_attachments_item ON attachments(item_id);

CREATE TABLE IF NOT EXISTS git_integrations (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('github', 'gitlab', 'gitea')),
  base_url TEXT,
  repo TEXT NOT NULL,
  access_token TEXT NOT NULL,
  webhook_secret TEXT NOT NULL,
  sync_direction TEXT NOT NULL DEFAULT 'bidirectional' CHECK (sync_direction IN ('bidirectional', 'pull_only', 'push_only')),
  cue_label TEXT NOT NULL DEFAULT 'cue',
  auto_sync_new_items INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_git_integrations_space ON git_integrations(space_id);

CREATE TABLE IF NOT EXISTS external_links (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  integration_id TEXT REFERENCES git_integrations(id) ON DELETE SET NULL,
  provider TEXT NOT NULL CHECK (provider IN ('github', 'gitlab', 'gitea')),
  repo TEXT NOT NULL,
  external_id TEXT NOT NULL,
  external_url TEXT NOT NULL,
  sync_direction TEXT NOT NULL DEFAULT 'bidirectional' CHECK (sync_direction IN ('bidirectional', 'pull_only', 'push_only')),
  last_synced_hash TEXT NOT NULL,
  last_synced_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_external_links_remote ON external_links(provider, repo, external_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_external_links_item_repo ON external_links(item_id, provider, repo);

CREATE TABLE IF NOT EXISTS webhooks (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  events TEXT NOT NULL DEFAULT '["*"]',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhooks_space ON webhooks(space_id);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
  attempt INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  response_status INTEGER,
  response_body TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_pending ON webhook_deliveries(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_webhook ON webhook_deliveries(webhook_id, created_at DESC);

CREATE TABLE IF NOT EXISTS identities (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('oidc','feishu')),
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  tenant_key TEXT,
  name TEXT NOT NULL,
  mentions INTEGER NOT NULL DEFAULT 1,
  cue INTEGER NOT NULL DEFAULT 1,
  assignments INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_identities_subject ON identities(provider, issuer, subject);
CREATE UNIQUE INDEX IF NOT EXISTS idx_identities_actor ON identities(actor_id, provider);

CREATE TABLE IF NOT EXISTS item_comments (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_item ON item_comments(item_id, created_at);

CREATE TABLE IF NOT EXISTS feishu_deliveries (
  id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES actors(id),
  reason TEXT NOT NULL CHECK (reason IN ('mentions','cue','assignments')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempt INTEGER NOT NULL DEFAULT 0,
  next_at TEXT NOT NULL,
  error TEXT,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_feishu_event ON feishu_deliveries(event_id,identity_id);
CREATE INDEX IF NOT EXISTS idx_feishu_retry ON feishu_deliveries(status,next_at);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

/**
 * 幂等平滑迁移历史数据库的 items.priority CHECK 约束（3 档 -> 4 档：新增 'high'）。
 * 严格遵循 SQLite 官方无损重建表流程，零破坏保留全部历史任务及 events / attachments / external_links 外键引用。
 */
function migrateItemsPriorityConstraint(sqlite: Database): void {
  const rows = sqlite
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'items'",
    )
    .all() as Array<{ sql?: string | null }>;
  const tableSql = rows[0]?.sql ?? '';
  // 新建库或已完成迁移的库 DDL 已包含 'high'，直接跳过
  if (!tableSql || /priority\s+TEXT[\s\S]*?'high'/i.test(tableSql)) {
    return;
  }

  // SQLite 要求在事务外临时关闭外键检查后再执行无损重建表迁移
  sqlite.exec('PRAGMA foreign_keys = OFF;');
  try {
    sqlite.exec(`
      BEGIN IMMEDIATE;
      DROP TABLE IF EXISTS items__priority_v2;
      CREATE TABLE items__priority_v2 (
        id TEXT PRIMARY KEY,
        space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'cue', 'done', 'canceled')),
        priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('urgent', 'high', 'normal', 'low')),
        tags TEXT NOT NULL DEFAULT '[]',
        creator_id TEXT NOT NULL REFERENCES actors(id),
        assignee_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
        cue_to_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
        parent_seq INTEGER,
        snapshot TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        due_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT
      );
      INSERT INTO items__priority_v2 (
        id, space_id, seq, title, status, priority, tags,
        creator_id, assignee_id, cue_to_id, parent_seq,
        snapshot, version, due_at, created_at, updated_at, completed_at
      )
      SELECT
        id, space_id, seq, title, status, priority, tags,
        creator_id, assignee_id, cue_to_id, parent_seq,
        snapshot, version, due_at, created_at, updated_at, completed_at
      FROM items;
      DROP TABLE items;
      ALTER TABLE items__priority_v2 RENAME TO items;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_items_space_seq ON items(space_id, seq);
      CREATE INDEX IF NOT EXISTS idx_items_space_status ON items(space_id, status);
      CREATE INDEX IF NOT EXISTS idx_items_cue_lookup ON items(status, cue_to_id);
      CREATE INDEX IF NOT EXISTS idx_items_assignee_status ON items(assignee_id, status);
      COMMIT;
    `);
  } catch (err) {
    try {
      sqlite.exec('ROLLBACK;');
    } catch {
      // 忽略回滚二次异常
    }
    throw err;
  } finally {
    sqlite.exec('PRAGMA foreign_keys = ON;');
  }
}

/**
 * 旧库只保留审计差异。重建表以同步 CHECK 约束，保留事件 ID 和投递记录的外键。
 */
function migrateEventHistory(sqlite: Database): void {
  const legacy = sqlite.prepare("SELECT 1 FROM pragma_table_info('events') WHERE name='prev_state'");
  if (!legacy.all().length) return;

  // 避免删除旧表时级联清空 webhook_deliveries。
  sqlite.exec('PRAGMA foreign_keys = OFF;');
  try {
    sqlite.transaction(() => {
      // 其他进程可能已在当前连接等待写锁时完成升级。
      if (!legacy.all().length) return;
      sqlite.exec(`
        CREATE TABLE events__audit (${EVENT_COLUMNS});
        INSERT INTO events__audit (
          id, space_id, item_id, item_seq, item_version, actor_id,
          source, type, raw_input, diff, created_at
        )
        SELECT id, space_id, item_id, item_seq, item_version, actor_id, source,
               CASE WHEN type = 'item.reverted' THEN 'item.updated' ELSE type END,
               raw_input, diff, created_at
        FROM events;

        -- 旧投递不能以不同的事件类型重试。
        UPDATE webhook_deliveries
        SET status = 'failed', next_retry_at = NULL, error_message = '事件类型已停用'
        WHERE status = 'pending' AND event_id IN (SELECT id FROM events WHERE type = 'item.reverted');

        -- 只订阅旧事件的 Webhook 必须停用，避免扩大投递范围。
        WITH subscriptions AS MATERIALIZED (
          SELECT id, (SELECT json_group_array(value) FROM json_each(webhooks.events)
                      WHERE value <> 'item.reverted') AS remaining
          FROM webhooks WHERE json_valid(events) AND events LIKE '%item.reverted%'
        )
        UPDATE webhooks
        SET enabled = CASE WHEN remaining = '[]' THEN 0 ELSE enabled END,
            events = CASE WHEN remaining = '[]' THEN '["item.updated"]' ELSE remaining END
        FROM subscriptions WHERE webhooks.id = subscriptions.id;

        DROP TABLE events;
        ALTER TABLE events__audit RENAME TO events;
        ${EVENT_INDEXES}
      `);
      if (sqlite.prepare('PRAGMA foreign_key_check(webhook_deliveries)').all().length) {
        throw new Error('迁移活动历史后 Webhook 投递记录的外键校验失败');
      }
    }).immediate();
  } finally {
    sqlite.exec('PRAGMA foreign_keys = ON;');
  }
}

/** 只在旧库首次新增角色列时提升最早注册的人类账号，避免重启重置授权。 */
function migrateInstanceAccess(sqlite: Database) {
  sqlite
    .transaction(() => {
      if (
        !sqlite
          .prepare(
            "SELECT 1 FROM pragma_table_info('actors') WHERE name='instance_role'",
          )
          .all().length
      ) {
        sqlite.exec(`ALTER TABLE actors ADD COLUMN instance_role TEXT NOT NULL DEFAULT 'member' CHECK(instance_role IN ('admin','member'));
        UPDATE actors SET instance_role='admin' WHERE id=(
          SELECT id FROM actors WHERE kind='human' ORDER BY created_at,id LIMIT 1
        );`);
      }
      if (
        !sqlite
          .prepare(
            "SELECT 1 FROM pragma_table_info('identities') WHERE name='tenant_key'",
          )
          .all().length
      ) {
        sqlite.exec('ALTER TABLE identities ADD COLUMN tenant_key TEXT;');
      }
    })
    .immediate();
}

/**
 * 打开 SQLite 连接、启用 WAL / 外键 / 锁等待并自动执行幂等 DDL 建表与平滑迁移
 */
export function createDatabase(dbPath: string): {
  sqlite: Database;
  db: AppDb;
} {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  let sqlite: Database | undefined;
  try {
    sqlite = openSqliteDatabase(dbPath);

    // 按规格强制启用 WAL 模式、外键约束与并发写超时等待
    sqlite.exec('PRAGMA journal_mode = WAL;');
    sqlite.exec('PRAGMA foreign_keys = ON;');
    sqlite.exec('PRAGMA busy_timeout = 5000;');
  } catch (err) {
    if (sqlite) {
      try {
        sqlite.close();
      } catch {
        // 忽略关闭异常，保留原始初始化错误
      }
    }
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    const errno =
      typeof err === 'object' && err !== null && 'errno' in err
        ? (err as { errno?: unknown }).errno
        : undefined;
    if (code === 'SQLITE_CANTOPEN' || errno === 14) {
      const uid =
        typeof process.getuid === 'function' ? process.getuid() : 'unknown';
      const gid =
        typeof process.getgid === 'function' ? process.getgid() : 'unknown';
      console.error(
        `[CueDo DB] 无法打开 SQLite 数据库文件（SQLITE_CANTOPEN）：dbPath=${dbPath}, uid=${uid}, gid=${gid}。请检查数据目录及文件读写权限。`,
      );
    }
    throw err;
  }

  // 幂等建表与索引初始化
  sqlite.exec(INIT_SQL);
  migrateInstanceAccess(sqlite);
  // 历史库平滑升级（3 档优先级 CHECK 约束 -> 4 档）
  migrateItemsPriorityConstraint(sqlite);
  migrateEventHistory(sqlite);

  const db = createDrizzleInstance(sqlite);
  return { sqlite, db };
}
