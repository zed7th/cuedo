import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { drizzle, type BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { schema } from './schema.ts';

export type AppDb = BunSQLiteDatabase<typeof schema>;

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
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('urgent', 'normal', 'low')),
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

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  item_seq INTEGER NOT NULL,
  item_version INTEGER NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(id),
  source TEXT NOT NULL CHECK (source IN ('web_chat', 'ui', 'mcp', 'cli', 'git_sync', 'api')),
  type TEXT NOT NULL CHECK (type IN (
    'item.created', 'item.updated', 'item.status_changed',
    'item.cued', 'item.assigned', 'item.reverted', 'external.synced'
  )),
  raw_input TEXT,
  diff TEXT NOT NULL,
  prev_state TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_space_created ON events(space_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_item_ver ON events(item_id, item_version DESC);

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

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

/**
 * 打开 SQLite 连接、启用 WAL / 外键 / 锁等待并自动执行幂等 DDL 建表
 */
export function createDatabase(dbPath: string): { sqlite: Database; db: AppDb } {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  let sqlite: Database | undefined;
  try {
    sqlite = new Database(dbPath, { create: true });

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

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}
