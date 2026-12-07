# ==============================================================================
# CueDo V1 生产级多阶段构建 Dockerfile
# 基于官方 oven/bun:1.3-slim（Debian glibc 底座），确保：
# 1. Vite 8 (Rolldown) 与 Tailwind CSS v4 (Oxide) 原生二进制构建零兼容隐患
# 2. `bun build --compile` 编出的单文件 `cuedo` CLI 与运行阶段共享同一 glibc 环境
# 3. 最终运行阶段仅保留生产依赖、前端静态产物与服务端代码，并以非 root 用户 bun 运行
# ==============================================================================

# ---------- 阶段 1：安装完整工作区依赖（供前端与 CLI 构建） ----------
FROM oven/bun:1.3-slim AS deps
WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/web/package.json packages/web/package.json
COPY packages/cli/package.json packages/cli/package.json

RUN bun install --frozen-lockfile

# ---------- 阶段 2：构建前端静态资源与单文件原生 CLI 二进制 ----------
FROM deps AS builder
WORKDIR /app

COPY packages/shared packages/shared
COPY packages/web packages/web
COPY packages/cli packages/cli
COPY packages/server packages/server

# 构建 React 19 + Vite + Tailwind v4 静态产物 -> /app/packages/web/dist
RUN bun run --cwd packages/web build

# 将 cuedo CLI 编译为单文件原生可执行二进制
RUN bun build packages/cli/src/index.ts --compile --outfile /tmp/cuedo && chmod 0755 /tmp/cuedo

# ---------- 阶段 3：安装仅运行期需要的精简生产依赖 ----------
FROM oven/bun:1.3-slim AS prod-deps
WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/web/package.json packages/web/package.json
COPY packages/cli/package.json packages/cli/package.json

RUN bun install --frozen-lockfile --production

# ---------- 阶段 4：极简非 root 生产运行阶段 ----------
FROM oven/bun:1.3-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    CUEDO_PORT=3000 \
    CUEDO_DATA_DIR=/app/data \
    CUEDO_STATIC_DIR=/app/packages/web/dist

# 拷贝根元数据与 Bun isolated linker 依赖树（保留相对符号链接结构）
COPY --from=prod-deps --chown=bun:bun /app/package.json /app/tsconfig.base.json ./
COPY --from=prod-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=prod-deps --chown=bun:bun /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=prod-deps --chown=bun:bun /app/packages/server/node_modules ./packages/server/node_modules

# 拷贝共享契约、服务端代码、前端静态构建产物及全局 cuedo CLI 二进制
COPY --from=builder --chown=bun:bun /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder --chown=bun:bun /app/packages/shared/src ./packages/shared/src
COPY --from=builder --chown=bun:bun /app/packages/server/package.json ./packages/server/package.json
COPY --from=builder --chown=bun:bun /app/packages/server/src ./packages/server/src
COPY --from=builder --chown=bun:bun /app/packages/web/dist ./packages/web/dist
COPY --from=builder /tmp/cuedo /usr/local/bin/cuedo

# 拷贝自动修权与降权入口脚本（默认由 root 修复挂载卷属主后通过 setpriv 降权为 bun）
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 0755 /usr/local/bin/docker-entrypoint.sh \
    && mkdir -p /app/data/blobs \
    && chown -R bun:bun /app/data

EXPOSE 3000
VOLUME ["/app/data"]

# 使用 Bun 内置 fetch 探测健康端点（零额外 curl/wget 依赖）
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "const port = process.env.CUEDO_PORT || '3000'; const res = await fetch('http://127.0.0.1:' + port + '/api/v1/health'); if (!res.ok) process.exit(1);"

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["bun", "packages/server/src/index.ts"]
