#!/bin/sh
# 从脚本所属的 GitHub Release 安装，校验通过才替换原文件。
(
  set -eu
  version='__CUEDO_VERSION__'
  base="https://github.com/__CUEDO_REPOSITORY__/releases/download/v$version"
  dest=${CUEDO_INSTALL_DIR:-"$HOME/.local/bin"}
  fail() { printf 'CueDo: %s\n' "$1" >&2; exit 1; }
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) fail '仅支持 Linux 和 macOS，Windows 请使用 install.ps1' ;;
  esac
  case "$(uname -m)" in
    x86_64|amd64) arch=x64 ;;
    arm64|aarch64) arch=arm64 ;;
    *) fail '不支持此处理器架构' ;;
  esac
  asset="cuedo-$os-$arch.tar.gz"
  command -v curl >/dev/null || fail '请先安装 curl'
  mkdir -p "$dest"
  tmp=$(mktemp -d "$dest/.cuedo.XXXXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  download() {
    curl -q -fsSL --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 15 --max-time 300 -o "$tmp/$1" "$base/$1" ||
      fail "无法下载 $base/$1，请确认该版本已发布且可以访问 GitHub"
  }
  download SHA256SUMS
  expected=$(awk -v file="$asset" 'NF == 2 && $2 == file {print $1}' "$tmp/SHA256SUMS")
  [ "${#expected}" -eq 64 ] || fail "找不到 $asset 的唯一校验值"
  download "$asset"
  if command -v sha256sum >/dev/null; then
    digest=$(sha256sum < "$tmp/$asset")
  elif command -v shasum >/dev/null; then
    digest=$(shasum -a 256 < "$tmp/$asset")
  else
    fail '缺少 sha256sum 或 shasum'
  fi
  [ "${digest%% *}" = "$expected" ] || fail 'SHA256 校验失败，已停止安装'
  tar -xOzf "$tmp/$asset" cuedo > "$tmp/cuedo"
  chmod 755 "$tmp/cuedo"
  [ "$("$tmp/cuedo" --version)" = "$version" ] || fail '下载的程序版本不匹配或无法运行'
  [ ! -d "$dest/cuedo" ] || fail '安装路径指向目录'
  mv -f "$tmp/cuedo" "$dest/cuedo"
  printf '已安装 CueDo CLI v%s  %s/cuedo\n' "$version" "$dest"
  case ":${PATH:-}:" in
    *":$dest:"*) ;;
    *) printf '请将 %s 加入 PATH。当前终端可执行 export PATH="%s:$PATH"\n' "$dest" "$dest" ;;
  esac
)
