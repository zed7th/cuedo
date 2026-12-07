#!/bin/sh
# ==============================================================================
# CueDo 容器安全启动入口脚本
# - 以 root 启动时：自动创建数据目录并修正宿主机挂载卷的属主权限，随后通过
#   setpriv 原地 exec 降权为非 root 用户 bun（保持 PID 1 完整接收 SIGTERM/SIGINT）
# - 外部通过 `--user` 以非 root 启动时：跳过 chown，直接 exec 执行目标命令
# ==============================================================================
set -eu

DATA_DIR="${CUEDO_DATA_DIR:-/app/data}"

if [ "$(id -u)" = "0" ]; then
  BUN_UID="$(id -u bun)"
  BUN_GID="$(id -g bun)"
  BUN_HOME="$(getent passwd bun | cut -d: -f6)"
  BUN_HOME="${BUN_HOME:-/home/bun}"

  # 确保数据持久化根目录与本地附件子目录存在
  mkdir -p "$DATA_DIR" "$DATA_DIR/blobs"

  # 当数据目录不可被 bun 写入或存在非 bun 属主条目时，自动修正属主与权限
  if ! setpriv --reuid="$BUN_UID" --regid="$BUN_GID" --init-groups -- test -w "$DATA_DIR" \
    || ! setpriv --reuid="$BUN_UID" --regid="$BUN_GID" --init-groups -- test -w "$DATA_DIR/blobs" \
    || [ -n "$(find "$DATA_DIR" \( ! -user "$BUN_UID" -o ! -group "$BUN_GID" \) -print -quit 2>/dev/null)" ]; then
    if ! chown -R "${BUN_UID}:${BUN_GID}" "$DATA_DIR" 2>/dev/null; then
      if ! setpriv --reuid="$BUN_UID" --regid="$BUN_GID" --init-groups -- test -w "$DATA_DIR"; then
        echo "[CueDo Entrypoint] 错误：无法修正数据目录 ${DATA_DIR} 的属主为 bun(${BUN_UID}:${BUN_GID})，且 bun 无写入权限。" >&2
        exit 1
      fi
      echo "[CueDo Entrypoint] 警告：无法对 ${DATA_DIR} 执行 chown，但目录当前对 bun 可写，将继续启动。" >&2
    else
      chmod u+rwx "$DATA_DIR" "$DATA_DIR/blobs" 2>/dev/null || true
    fi
  fi

  # 同步 HOME 为 bun 用户目录，避免降权后指向 /root
  export HOME="$BUN_HOME"

  # 使用 setpriv 原地 exec 降权，确保业务进程作为 PID 1 直接接收 SIGTERM/SIGINT
  exec setpriv --reuid="$BUN_UID" --regid="$BUN_GID" --init-groups -- "$@"
fi

# 外部已通过 --user 指定非 root 身份：跳过修权直接执行
exec "$@"
