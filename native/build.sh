#!/bin/sh
# Builds everything for the framebuffer runtime:
#   native/dist/wtk-native.js   the engine bundle (Core + native platform)
#   native/fb/wtk-fb[-i686]     the host program (QuickJS + drawing)
#   native/sample/src/js/       the sample scenes, compiled with wtc
# usage: native/build.sh [i686]     (run from anywhere; needs npm install at the top)
set -e
cd "$(dirname "$0")"
node js/build.mjs
for s in sample/scene/*.scene; do node ../parser/cli.js "$s" sample/src/js >/dev/null; done
echo "compiled sample scenes"
./fb/build.sh "$@"
