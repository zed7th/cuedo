import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { API_TOKEN_DISPLAY_PREFIX_LENGTH, API_TOKEN_PREFIX } from '@cuedo/shared';

/** Session Cookie 名称与默认有效期（30 天） */
export const SESSION_COOKIE_NAME = 'cuedo_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

/** 生成高熵安全随机十六进制字符串 */
export function generateRandomHex(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

/** 生成 URL 安全的随机 Token（用于免 SMTP 邀请链接与 API Token） */
export function generateRandomBase64Url(bytes = 24): string {
  return randomBytes(bytes).toString('base64url');
}

/** 计算字符串的 SHA-256 十六进制摘要 */
export function sha256Hex(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

/** 计算 HMAC-SHA256 十六进制签名 */
export function hmacSha256Hex(secret: string, payload: string | Uint8Array): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/** 恒定时间字符串比对，防止时序侧信道攻击 */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** 使用 Bun 内置 argon2id 对人类账号密码做哈希（Node/@hono/cli 内存调试环境回落 scrypt） */
export async function hashPassword(password: string): Promise<string> {
  if (typeof Bun !== 'undefined') {
    return Bun.password.hash(password, {
      algorithm: 'argon2id',
    });
  }
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `$scrypt$${salt}$${derived}`;
}

/** 校验人类账号明文密码与哈希是否匹配 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (hash.startsWith('$scrypt$')) {
    const parts = hash.split('$');
    if (parts.length !== 4) return false;
    const salt = parts[2];
    const expected = parts[3];
    if (!salt || !expected) return false;
    const derived = scryptSync(password, salt, 64).toString('hex');
    return constantTimeEqual(derived, expected);
  }
  if (typeof Bun === 'undefined') {
    return false;
  }
  try {
    return await Bun.password.verify(password, hash);
  } catch {
    return false;
  }
}

/** 签发一枚全新明文 API Token 及其脱敏前缀与 SHA-256 哈希 */
export function generateApiToken(): {
  plainToken: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const plainToken = `${API_TOKEN_PREFIX}${generateRandomHex(24)}`;
  const tokenHash = sha256Hex(plainToken);
  const tokenPrefix = plainToken.slice(0, API_TOKEN_DISPLAY_PREFIX_LENGTH);
  return { plainToken, tokenHash, tokenPrefix };
}

interface SessionPayload {
  sub: string;
  iat: number;
  exp: number;
}

/** 生成带 HMAC-SHA256 签名的 Session Cookie 值（格式：<base64urlPayload>.<hexSig>） */
export function signSessionToken(
  actorId: string,
  secret: string,
  ttlSeconds = SESSION_TTL_SECONDS,
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: actorId,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSha256Hex(secret, encoded);
  return `${encoded}.${sig}`;
}

/** 校验 Session Cookie 签名与有效期，合法返回 actorId，否则返回 null */
export function verifySessionToken(token: string, secret: string): string | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expected = hmacSha256Hex(secret, encoded);
  if (!constantTimeEqual(sig, expected)) return null;

  try {
    const raw = Buffer.from(encoded, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as Partial<SessionPayload>;
    if (typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (parsed.exp <= nowSec) return null;
    return parsed.sub;
  } catch {
    return null;
  }
}
