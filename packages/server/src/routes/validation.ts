import type { Context } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import type { z } from 'zod';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSessionToken,
} from '../crypto.ts';
import { Errors } from '../errors.ts';
import type { AppEnv } from '../middleware/auth.ts';
import type { SettingsService } from '../services/settings.ts';

/** 安全解析并校验 JSON 请求体 */
export async function parseJsonBody<T extends z.ZodType>(
  c: Context<AppEnv>,
  schema: T,
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw Errors.validation('请求体必须为合法的 JSON');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw Errors.validation(
      parsed.error.issues[0]?.message ?? '请求参数校验失败',
      parsed.error.issues,
    );
  }
  return parsed.data;
}

/** 校验并解析任务短号路径参数 */
export function parseSeqParam(raw: string | undefined): number {
  if (!raw || !/^\d+$/.test(raw)) {
    throw Errors.validation('任务短号必须为正整数');
  }
  const seq = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(seq) || seq <= 0) {
    throw Errors.validation('任务短号必须为正整数');
  }
  return seq;
}

/** 推导当前请求对外 Origin（供未配 CUEDO_PUBLIC_URL 时生成邀请/Webhook 链接） */
export function getRequestOrigin(c: Context<AppEnv>): string {
  const forwardedHost = c.req.header('x-forwarded-host');
  const forwardedProto = c.req.header('x-forwarded-proto');
  if (forwardedHost) {
    const proto = forwardedProto || 'https';
    return `${proto}://${forwardedHost}`;
  }
  try {
    const url = new URL(c.req.url);
    return url.origin;
  } catch {
    return '';
  }
}

/** 写入签名 Session Cookie（HttpOnly + SameSite=Lax） */
export function writeSessionCookie(
  c: Context<AppEnv>,
  actorId: string,
  settings: SettingsService,
): void {
  const secret = settings.ensureSessionSecret();
  const signed = signSessionToken(actorId, secret, SESSION_TTL_SECONDS);
  const proto =
    c.req.header('x-forwarded-proto') ||
    (c.req.url.startsWith('https://') ? 'https' : 'http');

  setCookie(c, SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: proto === 'https',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

/** 清除 Session Cookie */
export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
}
