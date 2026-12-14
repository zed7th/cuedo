import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { CreateApiTokenRequest, CreateApiTokenResponse } from '@cuedo/shared';
import { generateApiToken } from '../crypto.ts';
import type { AppDb } from '../db/index.ts';
import { actors, apiTokens } from '../db/schema.ts';
import { Errors } from '../errors.ts';
import { toActorSummary } from '../middleware/auth.ts';

/** 手动签发和 CLI 授权共用身份归属校验与令牌存储。 */
export function issueToken(
  db: AppDb,
  ownerId: string,
  input: CreateApiTokenRequest,
): CreateApiTokenResponse {
  const targetActor = db.select().from(actors).where(eq(actors.id, input.actor_id)).get();
  if (!targetActor) {
    throw Errors.notFound('目标 Actor 不存在');
  }

  const isSelf = targetActor.id === ownerId;
  const isOwnedAgent = targetActor.kind === 'agent' && targetActor.ownerId === ownerId;
  if (!isSelf && !isOwnedAgent) {
    throw Errors.forbidden('只能为自己或名下 Agent 签发 API Token');
  }

  const allowedSpaceIds =
    input.allowed_space_ids === null ? null : Array.from(new Set(input.allowed_space_ids));

  const { plainToken, tokenHash, tokenPrefix } = generateApiToken();
  const id = ulid();
  const now = new Date().toISOString();

  db.insert(apiTokens)
    .values({
      id,
      actorId: targetActor.id,
      name: input.name,
      tokenHash,
      tokenPrefix,
      allowedSpaceIds: allowedSpaceIds === null ? null : JSON.stringify(allowedSpaceIds),
      lastUsedAt: null,
      createdAt: now,
    })
    .run();

  return {
    token_info: {
      id,
      actor_id: targetActor.id,
      actor: toActorSummary(targetActor),
      name: input.name,
      token_prefix: tokenPrefix,
      allowed_space_ids: allowedSpaceIds,
      last_used_at: null,
      created_at: now,
    },
    plain_token: plainToken,
  };
}
