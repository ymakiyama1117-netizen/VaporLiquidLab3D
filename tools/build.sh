#!/bin/sh
# Run from repository root with Zig 0.13.0 and Node.js on PATH.
set -eu
zig cc -target wasm32-freestanding -O3 -mbulk-memory -nostdlib -fno-builtin \
 -Wl,--no-entry -Wl,--export=reset -Wl,--export=configure -Wl,--export=step \
 -Wl,--export=snapshot -Wl,--export=observe -Wl,--export=waves -Wl,--export=sample -Wl,--export=flow_mode -Wl,--export=resistances -Wl,--export=details -Wl,--export=bubbles -Wl,--export=profile -Wl,--export=test_bubble \
 -Wl,--export=test_psat -Wl,--export-memory -s src/model.c -o model.wasm
zig cc -target wasm32-freestanding -Os -nostdlib -fno-builtin -Wl,--no-entry -Wl,--export-memory -s src/render.c -o render.wasm
node tools/embed.cjs
node tests/check.cjs
node tests/pure.cjs
node tests/flow.cjs
node tests/waves.cjs
node tests/render.cjs
node tests/cfd.cjs
