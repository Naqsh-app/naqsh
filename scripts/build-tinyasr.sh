#!/usr/bin/env bash
# Builds src/main/voice/tinyasr/tinyasr.wasm from the source of TinyASR. Needs Docker, git and the internet.
# bash scripts/build-tinyasr.sh   The app ships the result, so nobody needs this to build NAQSH.
set -euo pipefail
commit=c2e03f26442ab2e4b9e14c3919a85eede2f86d84
rust=rust@sha256:80ef3a39857119e38e07dec5b547e64e0834a0454a94786fd3b4addf82d18f97 # 1.101.0
to="$(cd "$(dirname "$0")/.." && pwd)/src/main/voice/tinyasr"
work="$(mktemp -d)"
# Only the source: the whole repository holds more than a gigabyte of models.
git clone -q --no-checkout --depth 1 --filter=blob:limit=1m https://github.com/dkaraush/tinyasr "$work/tinyasr"
cd "$work/tinyasr"
git fetch -q --depth 1 --filter=blob:limit=1m origin "$commit"
git checkout -q "$commit" -- src include web/wasm Cargo.toml README.md LICENSE
box="$(docker create "$rust" sh -euc '
  rustup target add wasm32-unknown-unknown
  cd /w/web/wasm
  RUSTFLAGS="-C target-feature=+simd128,+relaxed-simd --remap-path-prefix=/w=tinyasr" cargo build --release --target wasm32-unknown-unknown --target-dir relaxed')"
docker cp -q . "$box:/w"
docker start -a "$box"
docker cp -q "$box:/w/web/wasm/relaxed/wasm32-unknown-unknown/release/tinyasr_web.wasm" "$to/tinyasr.wasm"
docker rm "$box" > /dev/null
cp LICENSE "$to/LICENSE"
sha256sum "$to/tinyasr.wasm"
