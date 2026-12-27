#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -z "${IN_NIX_SHELL:-}" ]]; then
  exec nix develop "path:${SCRIPT_DIR}" --command bash "$0" "$@"
fi

cd "$SCRIPT_DIR"

echo "==> Building and bundling DhwaniBridge (CLAP + VST3) in release mode..."
cargo xtask bundle dhwani_bridge --release

CLAP_SRC="${SCRIPT_DIR}/target/bundled/DhwaniBridge.clap"
VST3_SRC="${SCRIPT_DIR}/target/bundled/DhwaniBridge.vst3"
VST3_SO_SRC="${VST3_SRC}/Contents/x86_64-linux/DhwaniBridge.so"

if [[ -n "${DHWANI_RPATH:-}" ]]; then
  echo "==> Patching NixOS RPATH on plugin binaries..."
  for bin in "$CLAP_SRC" "$VST3_SO_SRC"; do
    EXISTING_RPATH="$(patchelf --print-rpath "$bin" 2>/dev/null || true)"
    if [[ -n "$EXISTING_RPATH" ]]; then
      patchelf --set-rpath "${EXISTING_RPATH}:${DHWANI_RPATH}" "$bin"
    else
      patchelf --set-rpath "${DHWANI_RPATH}" "$bin"
    fi
  done
fi

mkdir -p "${HOME}/.clap" "${HOME}/.vst3"
rm -rf "${HOME}/.clap/DhwaniBridge.clap" "${HOME}/.vst3/DhwaniBridge.vst3"
cp -f "$CLAP_SRC" "${HOME}/.clap/DhwaniBridge.clap"
cp -a "$VST3_SRC" "${HOME}/.vst3/DhwaniBridge.vst3"

echo "==> Installed:"
ls -lh "${HOME}/.clap/DhwaniBridge.clap"
ls -lh "${HOME}/.vst3/DhwaniBridge.vst3/Contents/x86_64-linux/DhwaniBridge.so"

echo "==> Checking dynamic library dependencies:"
ldd "${HOME}/.clap/DhwaniBridge.clap" | grep -E "not found" && exit 1 || echo "  CLAP: all shared libraries resolved"
ldd "${HOME}/.vst3/DhwaniBridge.vst3/Contents/x86_64-linux/DhwaniBridge.so" | grep -E "not found" && exit 1 || echo "  VST3: all shared libraries resolved"

echo "==> Checking exported plugin entry points:"
nm -D "${HOME}/.clap/DhwaniBridge.clap" | grep -w "clap_entry"
nm -D "${HOME}/.vst3/DhwaniBridge.vst3/Contents/x86_64-linux/DhwaniBridge.so" | grep -w "GetPluginFactory"

echo "==> Build & install complete."
