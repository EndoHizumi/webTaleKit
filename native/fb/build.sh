#!/bin/sh
# Builds wtk-fb (the framebuffer host) with quickjs-ng.
#   ./build.sh            native build (for trying it on a PC)
#   ./build.sh i686       static 32-bit build for old Atom machines (VAIO Type-P)
# QuickJS: $QUICKJS_DIR, or a checkout of quickjs-ng at the pinned commit in ./quickjs
set -e
cd "$(dirname "$0")"
QJS_COMMIT=6ec2310
Q=${QUICKJS_DIR:-quickjs}
if [ ! -f "$Q/quickjs.c" ]; then
	git clone -q https://github.com/quickjs-ng/quickjs.git "$Q"
	git -C "$Q" checkout -q "$QJS_COMMIT"
fi
SRC="wtk-fb.c $Q/quickjs.c $Q/libregexp.c $Q/libunicode.c $Q/dtoa.c $Q/quickjs-libc.c"
DEFS="-D_GNU_SOURCE -DQJS_VERSION_STR=\"wtk\""
case "$1" in
i686)
	gcc -O2 -m32 -march=atom -mtune=atom -mfpmath=sse -static $DEFS -I"$Q" \
		-o wtk-fb-i686 $SRC fmod32.c -lm -lpthread
	echo "built wtk-fb-i686" ;;
*)
	gcc -O2 $DEFS -I"$Q" -o wtk-fb $SRC -lm -lpthread
	echo "built wtk-fb" ;;
esac
