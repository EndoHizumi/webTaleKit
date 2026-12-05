/*
 * wtk-fb — runs WebTaleKit on the Linux framebuffer, without X or a browser.
 *
 * QuickJS (quickjs-ng) runs the engine (Core, ScenarioManager, commands) from
 * a bundled JavaScript file; this program adds a small drawing module,
 * "wtk:fb", that the native platform (native/js/) calls:
 *
 *   init(opts)            open /dev/fb0 (or an off-screen buffer), load the font
 *   loadImage(path)       -> { id, width, height } | null
 *   setLayers([...])      background + images: { id, x, y, w, h, reverse, alpha }
 *   setWindow({...})      message window: name, text, status, input, hint, wait, visible
 *   setChoices(labels, i) choice list over the screen (null to hide)
 *   setFade(a)            black over the whole screen (0..255)
 *   render(full)          redraw (full, or only the message window) and show it
 *   shot(path)            save the screen as PPM
 *   ttyRaw(on)            raw keyboard + stop the text console from drawing over us
 *   size()                -> { width, height } of the screen
 *
 * Coordinates from JavaScript are in the game's logical resolution
 * (engineConfig.resolution); the screen is scaled to fit and letterboxed.
 *
 * usage: wtk-fb wtk-native.js [game options]   (see native/README.md)
 */
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <errno.h>
#include <fcntl.h>
#include <linux/fb.h>
#include <linux/kd.h>
#include <math.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <termios.h>
#include <unistd.h>

#include "quickjs.h"
#include "quickjs-libc.h"

#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_ONLY_JPEG
#include "third/stb_image.h"
#define STB_TRUETYPE_IMPLEMENTATION
#include "third/stb_truetype.h"

/* ------------------------------------------------------------ screen */

static int W = 1280, H = 720;          /* screen pixels */
static int LW = 1280, LH = 720;        /* logical (game) resolution */
static float S = 1;                    /* logical -> screen scale */
static int OX, OY;                     /* letterbox offset */
static uint32_t *base;                 /* layers */
static uint32_t *cv;                   /* what is shown */

static inline uint32_t blend(uint32_t d, uint32_t s, int a)
{
	int r = ((d >> 16) & 255) * (255 - a) + ((s >> 16) & 255) * a;
	int g = ((d >> 8) & 255) * (255 - a) + ((s >> 8) & 255) * a;
	int b = (d & 255) * (255 - a) + (s & 255) * a;
	return ((r / 255) << 16) | ((g / 255) << 8) | (b / 255);
}

static void fill(uint32_t *c, int x, int y, int w, int h, uint32_t col, int a)
{
	for (int j = y < 0 ? 0 : y; j < y + h && j < H; j++)
		for (int i = x < 0 ? 0 : x; i < x + w && i < W; i++)
			c[j * W + i] = a >= 255 ? col : blend(c[j * W + i], col, a);
}

static void round_rect(uint32_t *c, int x, int y, int w, int h, int r, uint32_t col, int a)
{
	for (int j = y; j < y + h; j++) {
		if (j < 0 || j >= H)
			continue;
		for (int i = x; i < x + w; i++) {
			float cx, cy, d, cov = 1;
			if (i < 0 || i >= W)
				continue;
			cx = i < x + r ? x + r : i > x + w - r - 1 ? x + w - r - 1 : i;
			cy = j < y + r ? y + r : j > y + h - r - 1 ? y + h - r - 1 : j;
			d = sqrtf((i - cx) * (i - cx) + (j - cy) * (j - cy));
			if (d > r)
				cov = 1 - (d - r);
			if (cov <= 0)
				continue;
			c[j * W + i] = blend(c[j * W + i], col, (int)(a * (cov > 1 ? 1 : cov)));
		}
	}
}

static void tri_down(uint32_t *c, float cx, float cy, float r, uint32_t col)
{
	for (int j = (int)(cy - r); j <= (int)(cy + r); j++)
		for (int i = (int)(cx - r); i <= (int)(cx + r); i++) {
			float t = (j - (cy - r)) / (2 * r); /* 0 at top, 1 at the tip */
			if (i < 0 || j < 0 || i >= W || j >= H || t < 0 || t > 1)
				continue;
			if (fabsf(i - cx) <= r * (1 - t))
				c[j * W + i] = col;
		}
}

/* ------------------------------------------------------------ images */

typedef struct {
	char *path;
	int w, h;
	uint8_t *px; /* RGBA */
} image_t;

#define MAXIMG 256
static image_t images[MAXIMG];
static int nimages;

typedef struct {
	int id, x, y, w, h, reverse, alpha;
} layer_t;

#define MAXLAYER 64
static layer_t layers[MAXLAYER];
static int nlayers;

/* draws an image into logical rect (x, y, w, h) */
static void draw_image(uint32_t *c, const image_t *im, int lx, int ly, int lw, int lh, int reverse, int alpha)
{
	int x0 = OX + (int)floorf(lx * S), y0 = OY + (int)floorf(ly * S);
	int w = (int)ceilf(lw * S), h = (int)ceilf(lh * S);
	if (!im->px || w <= 0 || h <= 0)
		return;
	for (int j = 0; j < h; j++) {
		int yy = y0 + j, sy = (int)((long)j * im->h / h);
		if (yy < OY || yy >= H - OY)
			continue;
		const uint8_t *row = im->px + (size_t)sy * im->w * 4;
		uint32_t *dst = c + (size_t)yy * W;
		for (int i = 0; i < w; i++) {
			int xx = x0 + i, sx = (int)((long)i * im->w / w);
			if (xx < OX || xx >= W - OX)
				continue;
			const uint8_t *p = row + (reverse ? im->w - 1 - sx : sx) * 4;
			int a = p[3] * alpha / 255;
			if (a >= 255)
				dst[xx] = (p[0] << 16) | (p[1] << 8) | p[2];
			else if (a)
				dst[xx] = blend(dst[xx], (p[0] << 16) | (p[1] << 8) | p[2], a);
		}
	}
}

/* ------------------------------------------------------------ text */

static stbtt_fontinfo font;
static unsigned char *font_data;

typedef struct {
	int cp, size, w, h, xoff, yoff, adv;
	unsigned char *bmp;
} glyph_t;

#define GCACHE 4096
static glyph_t gcache[GCACHE];

static const glyph_t *glyph(int cp, int size)
{
	unsigned hsh = ((unsigned)cp * 2654435761u + (unsigned)size) % GCACHE;
	glyph_t *g = &gcache[hsh];
	float sc;
	int adv, lsb;
	if (g->bmp && g->cp == cp && g->size == size)
		return g;
	if (g->bmp)
		free(g->bmp);
	sc = stbtt_ScaleForPixelHeight(&font, (float)size);
	g->cp = cp;
	g->size = size;
	g->bmp = stbtt_GetCodepointBitmap(&font, 0, sc, cp, &g->w, &g->h, &g->xoff, &g->yoff);
	stbtt_GetCodepointHMetrics(&font, cp, &adv, &lsb);
	g->adv = (int)(adv * sc + 0.5f);
	if (!g->bmp) {
		g->bmp = malloc(1);
		g->w = g->h = 0;
	}
	return g;
}

static int utf8_next(const char **s)
{
	const unsigned char *p = (const unsigned char *)*s;
	int cp, n;
	if (!*p)
		return 0;
	if (*p < 0x80) { cp = *p; n = 1; }
	else if ((*p & 0xe0) == 0xc0) { cp = *p & 0x1f; n = 2; }
	else if ((*p & 0xf0) == 0xe0) { cp = *p & 0x0f; n = 3; }
	else { cp = *p & 0x07; n = 4; }
	for (int i = 1; i < n; i++) {
		if ((p[i] & 0xc0) != 0x80) { *s += i; return 0xfffd; }
		cp = (cp << 6) | (p[i] & 0x3f);
	}
	*s += n;
	return cp;
}

static int ascent_of(int size)
{
	int a, d, l;
	stbtt_GetFontVMetrics(&font, &a, &d, &l);
	return (int)(a * stbtt_ScaleForPixelHeight(&font, (float)size) + 0.5f);
}

static int text_width(const char *s, int size)
{
	int w = 0, cp;
	while ((cp = utf8_next(&s)))
		w += glyph(cp, size)->adv;
	return w;
}

static int draw_text(uint32_t *c, int x, int y, const char *s, int size, uint32_t col)
{
	int cp, by = y + ascent_of(size);
	while ((cp = utf8_next(&s))) {
		const glyph_t *g = glyph(cp, size);
		for (int j = 0; j < g->h; j++) {
			int yy = by + g->yoff + j;
			if (yy < 0 || yy >= H)
				continue;
			for (int i = 0; i < g->w; i++) {
				int xx = x + g->xoff + i, a = g->bmp[j * g->w + i];
				if (a && xx >= 0 && xx < W)
					c[yy * W + xx] = blend(c[yy * W + xx], col, a);
			}
		}
		x += g->adv;
	}
	return x;
}

#define MAXLINES 96
static int wrap(const char *s, int size, int width, char lines[][512])
{
	int n = 0, w = 0, len = 0, cp;
	lines[0][0] = 0;
	while (*s && n < MAXLINES) {
		const char *p = s;
		cp = utf8_next(&s);
		if (cp == '\n') {
			lines[n][len] = 0;
			if (++n >= MAXLINES)
				break;
			w = len = 0;
			lines[n][0] = 0;
			continue;
		}
		int a = glyph(cp, size)->adv;
		int nobreak = cp == 0x3002 || cp == 0x3001 || cp == 0x300d || cp == 0xff01 || cp == 0xff1f;
		if (w + a > width && len && !nobreak) {
			lines[n][len] = 0;
			if (++n >= MAXLINES)
				break;
			w = len = 0;
		}
		if (len + (s - p) < 511) {
			memcpy(lines[n] + len, p, s - p);
			len += s - p;
		}
		w += a;
	}
	if (n < MAXLINES)
		lines[n][len] = 0;
	return n < MAXLINES ? n + 1 : MAXLINES;
}

/* ------------------------------------------------------------ framebuffer */

static int fbfd = -1, ttyfd = -1, kd_set;
static uint8_t *fbmem;
static struct fb_var_screeninfo vinfo;
static struct fb_fix_screeninfo finfo;

static void blit(int x, int y, int w, int h)
{
	int bpp;
	if (fbfd < 0)
		return;
	bpp = vinfo.bits_per_pixel / 8;
	if (x < 0) { w += x; x = 0; }
	if (y < 0) { h += y; y = 0; }
	if (x + w > W) w = W - x;
	if (y + h > H) h = H - y;
	for (int j = y; j < y + h; j++) {
		uint8_t *row = fbmem + (size_t)(j + vinfo.yoffset) * finfo.line_length + (size_t)(x + vinfo.xoffset) * bpp;
		const uint32_t *src = cv + (size_t)j * W + x;
		if (bpp == 4) {
			if (vinfo.red.offset == 16 && vinfo.green.offset == 8 && vinfo.blue.offset == 0) {
				memcpy(row, src, (size_t)w * 4);
				continue;
			}
			for (int i = 0; i < w; i++) {
				uint32_t p = src[i];
				((uint32_t *)row)[i] = (((p >> 16) & 255) << vinfo.red.offset) |
						       (((p >> 8) & 255) << vinfo.green.offset) |
						       ((p & 255) << vinfo.blue.offset);
			}
		} else if (bpp == 2) {
			for (int i = 0; i < w; i++) {
				uint32_t p = src[i];
				((uint16_t *)row)[i] = (uint16_t)((((p >> 16) & 255) >> 3) << 11 |
								  (((p >> 8) & 255) >> 2) << 5 | ((p & 255) >> 3));
			}
		} else if (bpp == 3) {
			for (int i = 0; i < w; i++) {
				uint32_t p = src[i];
				row[i * 3 + vinfo.red.offset / 8] = (p >> 16) & 255;
				row[i * 3 + vinfo.green.offset / 8] = (p >> 8) & 255;
				row[i * 3 + vinfo.blue.offset / 8] = p & 255;
			}
		}
	}
}

/* ------------------------------------------------------------ scene state */

static char w_name[256], w_text[16384], w_status[512], w_input[2048], w_hint[256];
static int w_visible = 1, w_wait, w_input_on;
static char *choices[32];
static int nchoices, choice_sel = -1;
static int fade_a;

/* window geometry (screen pixels) */
static int WX, WY, WW, WH, PAD, FS, FSS;

static void layout(void)
{
	PAD = (int)(LH / 32 * S);
	WX = OX + (int)(LW / 24 * S);
	WW = W - 2 * WX;
	WH = (int)(LH * 30 / 100 * S);
	WY = H - OY - WH - (int)(LH / 30 * S);
	FS = (int)(LH / 22 * S);
	if (FS < 16)
		FS = 16;
	FSS = FS * 3 / 4;
}

static void build_base(void)
{
	for (size_t i = 0; i < (size_t)W * H; i++)
		base[i] = 0;
	for (int k = 0; k < nlayers; k++) {
		layer_t *l = &layers[k];
		if (l->id >= 0 && l->id < nimages)
			draw_image(base, &images[l->id], l->x, l->y, l->w, l->h, l->reverse, l->alpha);
	}
}

static int frame_dirty = 1;   /* the cached window background must be rebuilt */
static uint32_t *winbg;        /* base + window frame, for fast text updates */

/* the window without its changing content: box, name tag, status, input rule */
static void draw_window_frame(uint32_t *c)
{
	if (!w_visible)
		return;
	round_rect(c, WX, WY, WW, WH, PAD, 0x10182a, 232);
	if (w_name[0]) {
		int tw = text_width(w_name, FSS) + 2 * PAD;
		round_rect(c, WX + PAD, WY - FSS, tw, FSS * 18 / 10, FSS / 2, 0xff8fab, 245);
		draw_text(c, WX + 2 * PAD, WY - FSS + FSS * 2 / 10, w_name, FSS, 0xffffff);
	}
	if (w_status[0]) {
		int sw = text_width(w_status, FSS);
		draw_text(c, WX + WW - PAD - sw, WY + PAD / 2, w_status, FSS, 0xffe082);
	}
	if (w_input_on) {
		int iy = WY + WH - PAD - FSS * 13 / 10;
		fill(c, WX + 2 * PAD, iy - PAD / 3, WW - 4 * PAD, 1, 0x50607a, 255);
		if (w_hint[0]) {
			int hs = FSS * 8 / 10;
			draw_text(c, WX + WW - 2 * PAD - text_width(w_hint, hs), iy + FSS / 6, w_hint, hs, 0x6f7f99);
		}
	}
}

/* the text (last lines that fit), the click-wait mark and the input line */
static void draw_window_content(uint32_t *c)
{
	static char lines[MAXLINES][512];
	int y, n, maxl, lh = FS * 14 / 10;
	if (!w_visible)
		return;
	y = WY + PAD + FSS / 3;
	int bottom = WY + WH - PAD - (w_input_on ? FSS * 16 / 10 : 0);
	maxl = (bottom - y) / lh;
	if (maxl < 1)
		maxl = 1;
	n = w_text[0] ? wrap(w_text, FS, WW - 4 * PAD, lines) : 0;
	int first = n > maxl ? n - maxl : 0, lastx = WX + 2 * PAD;
	for (int i = first; i < n; i++, y += lh)
		lastx = draw_text(c, WX + 2 * PAD, y, lines[i], FS, 0xffffff);
	if (w_wait && n > 0)
		tri_down(c, lastx + FS * 0.6f, y - lh + FS * 0.6f, FS * 0.28f, 0xffd1dc);
	if (w_input_on) {
		int iy = WY + WH - PAD - FSS * 13 / 10;
		draw_text(c, WX + 2 * PAD, iy, w_input, FSS, 0xc8e6ff);
	}
}

static void draw_choices(void)
{
	int bh, gap, bw, y0;
	if (!nchoices)
		return;
	fill(cv, 0, 0, W, H, 0x000000, 90);
	bh = FS * 2;
	gap = FS / 2;
	bw = (int)(LW * 0.55f * S);
	y0 = OY + ((int)(LH * 0.42f * S)) - (nchoices * (bh + gap)) / 2;
	if (w_visible && y0 + nchoices * (bh + gap) > WY - FS)
		y0 = WY - FS - nchoices * (bh + gap);
	if (y0 < OY + PAD)
		y0 = OY + PAD;
	for (int i = 0; i < nchoices; i++) {
		int x = (W - bw) / 2, y = y0 + i * (bh + gap), sel = i == choice_sel;
		char label[600];
		round_rect(cv, x, y, bw, bh, bh / 2, sel ? 0xff8fab : 0x10182a, sel ? 245 : 225);
		snprintf(label, sizeof(label), "%d  %s", i + 1, choices[i]);
		int tw = text_width(label, FS);
		draw_text(cv, x + (bw - tw) / 2, y + (bh - FS) / 2 - FS / 10, label, FS, 0xffffff);
	}
}

static void render(int full)
{
	int y0 = WY - FSS * 2;
	if (y0 < 0)
		y0 = 0;
	if (full)
		build_base();
	if (full || nchoices || fade_a) {
		memcpy(cv, base, (size_t)W * H * 4);
		draw_window_frame(cv);
		draw_window_content(cv);
		draw_choices();
		if (fade_a)
			fill(cv, 0, 0, W, H, 0x000000, fade_a);
		blit(0, 0, W, H);
		frame_dirty = 1;
		return;
	}
	/* only the message window changed: cached frame + new content */
	if (frame_dirty) {
		memcpy(winbg + (size_t)y0 * W, base + (size_t)y0 * W, (size_t)(H - y0) * W * 4);
		draw_window_frame(winbg);
		frame_dirty = 0;
	}
	memcpy(cv + (size_t)y0 * W, winbg + (size_t)y0 * W, (size_t)(H - y0) * W * 4);
	draw_window_content(cv);
	blit(0, y0, W, H - y0);
}

/* ------------------------------------------------------------ tty */

static struct termios saved_tio;
static int tio_saved;

static void restore_tty(void)
{
	if (tio_saved) {
		tcsetattr(0, TCSANOW, &saved_tio);
		tio_saved = 0;
	}
	if (kd_set && ttyfd >= 0) {
		ioctl(ttyfd, KDSETMODE, KD_TEXT);
		kd_set = 0;
	}
}

static void on_signal(int sig)
{
	restore_tty();
	signal(sig, SIG_DFL);
	raise(sig);
}

/* ------------------------------------------------------------ JS bindings */

static const char *str_prop(JSContext *ctx, JSValueConst o, const char *k, char *out, size_t max)
{
	JSValue v = JS_GetPropertyStr(ctx, o, k);
	if (JS_IsUndefined(v) || JS_IsNull(v)) {
		JS_FreeValue(ctx, v);
		return NULL;
	}
	const char *s = JS_ToCString(ctx, v);
	if (s) {
		snprintf(out, max, "%s", s);
		JS_FreeCString(ctx, s);
	}
	JS_FreeValue(ctx, v);
	return out;
}

static int int_prop(JSContext *ctx, JSValueConst o, const char *k, int def)
{
	JSValue v = JS_GetPropertyStr(ctx, o, k);
	double d;
	int r = def;
	if (!JS_IsUndefined(v) && !JS_IsNull(v) && !JS_ToFloat64(ctx, &d, v))
		r = (int)lround(d);
	JS_FreeValue(ctx, v);
	return r;
}

static int has_prop(JSContext *ctx, JSValueConst o, const char *k)
{
	JSValue v = JS_GetPropertyStr(ctx, o, k);
	int r = !JS_IsUndefined(v);
	JS_FreeValue(ctx, v);
	return r;
}

static int load_font(const char *path)
{
	FILE *f = fopen(path, "rb");
	long n;
	if (!f)
		return -1;
	fseek(f, 0, SEEK_END);
	n = ftell(f);
	fseek(f, 0, SEEK_SET);
	font_data = malloc(n);
	if (fread(font_data, 1, n, f) != (size_t)n) {
		fclose(f);
		return -1;
	}
	fclose(f);
	return stbtt_InitFont(&font, font_data, stbtt_GetFontOffsetForIndex(font_data, 0)) ? 0 : -1;
}

static JSValue js_init(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	char fbdev[256] = "/dev/fb0", fontp[1024] = "";
	JSValueConst o = argv[0];
	(void)this_val;
	(void)argc;
	LW = int_prop(ctx, o, "logicalWidth", 1280);
	LH = int_prop(ctx, o, "logicalHeight", 720);
	str_prop(ctx, o, "font", fontp, sizeof(fontp));
	if (!fontp[0] || load_font(fontp))
		return JS_ThrowInternalError(ctx, "cannot load the font '%s'", fontp);
	if (!str_prop(ctx, o, "fbdev", fbdev, sizeof(fbdev)) || !strcmp(fbdev, "none")) {
		W = int_prop(ctx, o, "width", LW);
		H = int_prop(ctx, o, "height", LH);
	} else {
		fbfd = open(fbdev, O_RDWR);
		if (fbfd < 0 || ioctl(fbfd, FBIOGET_VSCREENINFO, &vinfo) || ioctl(fbfd, FBIOGET_FSCREENINFO, &finfo))
			return JS_ThrowInternalError(ctx, "cannot open %s: %s (run on a text console, as a member "
						     "of the video group)", fbdev, strerror(errno));
		fbmem = mmap(NULL, finfo.smem_len, PROT_READ | PROT_WRITE, MAP_SHARED, fbfd, 0);
		if (fbmem == MAP_FAILED)
			return JS_ThrowInternalError(ctx, "cannot map %s", fbdev);
		W = vinfo.xres;
		H = vinfo.yres;
	}
	S = fminf((float)W / LW, (float)H / LH);
	OX = (W - (int)(LW * S)) / 2;
	OY = (H - (int)(LH * S)) / 2;
	base = calloc((size_t)W * H, 4);
	cv = calloc((size_t)W * H, 4);
	winbg = calloc((size_t)W * H, 4);
	layout();
	JSValue r = JS_NewObject(ctx);
	JS_SetPropertyStr(ctx, r, "width", JS_NewInt32(ctx, W));
	JS_SetPropertyStr(ctx, r, "height", JS_NewInt32(ctx, H));
	return r;
}

static JSValue js_loadImage(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	const char *path = JS_ToCString(ctx, argv[0]);
	int id = -1, n;
	(void)this_val;
	(void)argc;
	if (!path)
		return JS_EXCEPTION;
	for (int i = 0; i < nimages; i++)
		if (!strcmp(images[i].path, path))
			id = i;
	if (id < 0 && nimages < MAXIMG) {
		image_t *im = &images[nimages];
		im->px = stbi_load(path, &im->w, &im->h, &n, 4);
		if (im->px) {
			im->path = strdup(path);
			id = nimages++;
		}
	}
	JS_FreeCString(ctx, path);
	if (id < 0)
		return JS_NULL;
	JSValue r = JS_NewObject(ctx);
	JS_SetPropertyStr(ctx, r, "id", JS_NewInt32(ctx, id));
	JS_SetPropertyStr(ctx, r, "width", JS_NewInt32(ctx, images[id].w));
	JS_SetPropertyStr(ctx, r, "height", JS_NewInt32(ctx, images[id].h));
	return r;
}

static JSValue js_setLayers(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	int64_t len = 0;
	(void)this_val;
	(void)argc;
	if (JS_GetLength(ctx, argv[0], &len))
		return JS_EXCEPTION;
	nlayers = 0;
	for (int64_t i = 0; i < len && nlayers < MAXLAYER; i++) {
		JSValue o = JS_GetPropertyUint32(ctx, argv[0], (uint32_t)i);
		layer_t *l = &layers[nlayers++];
		l->id = int_prop(ctx, o, "id", -1);
		l->x = int_prop(ctx, o, "x", 0);
		l->y = int_prop(ctx, o, "y", 0);
		l->w = int_prop(ctx, o, "w", LW);
		l->h = int_prop(ctx, o, "h", LH);
		l->reverse = int_prop(ctx, o, "reverse", 0);
		l->alpha = int_prop(ctx, o, "alpha", 255);
		JS_FreeValue(ctx, o);
	}
	return JS_UNDEFINED;
}

static JSValue js_setWindow(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	JSValueConst o = argv[0];
	(void)this_val;
	(void)argc;
	if (has_prop(ctx, o, "name") || has_prop(ctx, o, "status") || has_prop(ctx, o, "hint") ||
	    has_prop(ctx, o, "visible") || has_prop(ctx, o, "input"))
		frame_dirty = 1;
	if (has_prop(ctx, o, "name") && !str_prop(ctx, o, "name", w_name, sizeof(w_name)))
		w_name[0] = 0;
	if (has_prop(ctx, o, "text") && !str_prop(ctx, o, "text", w_text, sizeof(w_text)))
		w_text[0] = 0;
	if (has_prop(ctx, o, "status") && !str_prop(ctx, o, "status", w_status, sizeof(w_status)))
		w_status[0] = 0;
	if (has_prop(ctx, o, "hint") && !str_prop(ctx, o, "hint", w_hint, sizeof(w_hint)))
		w_hint[0] = 0;
	if (has_prop(ctx, o, "input")) {
		w_input_on = str_prop(ctx, o, "input", w_input, sizeof(w_input)) != NULL;
		if (!w_input_on)
			w_input[0] = 0;
	}
	if (has_prop(ctx, o, "wait"))
		w_wait = int_prop(ctx, o, "wait", 0);
	if (has_prop(ctx, o, "visible"))
		w_visible = int_prop(ctx, o, "visible", 1);
	return JS_UNDEFINED;
}

static JSValue js_setChoices(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	int64_t len = 0;
	(void)this_val;
	for (int i = 0; i < nchoices; i++)
		free(choices[i]);
	nchoices = 0;
	choice_sel = -1;
	if (argc > 1) {
		int32_t s = -1;
		JS_ToInt32(ctx, &s, argv[1]);
		choice_sel = s;
	}
	if (JS_IsNull(argv[0]) || JS_IsUndefined(argv[0]))
		return JS_UNDEFINED;
	if (JS_GetLength(ctx, argv[0], &len))
		return JS_EXCEPTION;
	for (int64_t i = 0; i < len && nchoices < 32; i++) {
		JSValue v = JS_GetPropertyUint32(ctx, argv[0], (uint32_t)i);
		const char *s = JS_ToCString(ctx, v);
		choices[nchoices++] = strdup(s ? s : "");
		if (s)
			JS_FreeCString(ctx, s);
		JS_FreeValue(ctx, v);
	}
	return JS_UNDEFINED;
}

static JSValue js_setFade(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	int32_t a = 0;
	(void)this_val;
	(void)argc;
	JS_ToInt32(ctx, &a, argv[0]);
	fade_a = a < 0 ? 0 : a > 255 ? 255 : a;
	return JS_UNDEFINED;
}

static JSValue js_render(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	(void)this_val;
	render(argc > 0 && JS_ToBool(ctx, argv[0]) > 0);
	return JS_UNDEFINED;
}

static JSValue js_shot(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	const char *path = JS_ToCString(ctx, argv[0]);
	FILE *f;
	(void)this_val;
	(void)argc;
	if (!path)
		return JS_EXCEPTION;
	f = fopen(path, "wb");
	if (f) {
		fprintf(f, "P6\n%d %d\n255\n", W, H);
		for (size_t i = 0; i < (size_t)W * H; i++) {
			unsigned char p[3] = {(cv[i] >> 16) & 255, (cv[i] >> 8) & 255, cv[i] & 255};
			fwrite(p, 1, 3, f);
		}
		fclose(f);
	}
	JS_FreeCString(ctx, path);
	return JS_NewBool(ctx, f != NULL);
}

static JSValue js_ttyRaw(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	(void)this_val;
	(void)argc;
	if (JS_ToBool(ctx, argv[0]) > 0) {
		struct termios t;
		if (!tio_saved && tcgetattr(0, &saved_tio) == 0) {
			tio_saved = 1;
			t = saved_tio;
			t.c_lflag &= ~(ICANON | ECHO | ISIG);
			t.c_iflag &= ~(ICRNL | IXON);
			t.c_cc[VMIN] = 1;
			t.c_cc[VTIME] = 0;
			tcsetattr(0, TCSANOW, &t);
		}
		if (fbfd >= 0 && !kd_set) {
			ttyfd = open("/dev/tty", O_RDWR);
			if (ttyfd >= 0 && ioctl(ttyfd, KDSETMODE, KD_GRAPHICS) == 0)
				kd_set = 1;
		}
	} else {
		restore_tty();
	}
	return JS_UNDEFINED;
}

static JSValue js_size(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
	(void)this_val;
	(void)argc;
	(void)argv;
	JSValue r = JS_NewObject(ctx);
	JS_SetPropertyStr(ctx, r, "width", JS_NewInt32(ctx, W));
	JS_SetPropertyStr(ctx, r, "height", JS_NewInt32(ctx, H));
	return r;
}

static const JSCFunctionListEntry fb_funcs[] = {
	JS_CFUNC_DEF("init", 1, js_init),
	JS_CFUNC_DEF("loadImage", 1, js_loadImage),
	JS_CFUNC_DEF("setLayers", 1, js_setLayers),
	JS_CFUNC_DEF("setWindow", 1, js_setWindow),
	JS_CFUNC_DEF("setChoices", 2, js_setChoices),
	JS_CFUNC_DEF("setFade", 1, js_setFade),
	JS_CFUNC_DEF("render", 1, js_render),
	JS_CFUNC_DEF("shot", 1, js_shot),
	JS_CFUNC_DEF("ttyRaw", 1, js_ttyRaw),
	JS_CFUNC_DEF("size", 0, js_size),
};

static int fb_module_init(JSContext *ctx, JSModuleDef *m)
{
	return JS_SetModuleExportList(ctx, m, fb_funcs, sizeof(fb_funcs) / sizeof(fb_funcs[0]));
}

/* ------------------------------------------------------------ main */

static JSContext *new_context(JSRuntime *rt)
{
	JSContext *ctx = JS_NewContext(rt);
	JSModuleDef *m;
	if (!ctx)
		return NULL;
	js_init_module_std(ctx, "qjs:std");
	js_init_module_os(ctx, "qjs:os");
	m = JS_NewCModule(ctx, "wtk:fb", fb_module_init);
	if (m)
		JS_AddModuleExportList(ctx, m, fb_funcs, sizeof(fb_funcs) / sizeof(fb_funcs[0]));
	return ctx;
}

int main(int argc, char **argv)
{
	JSRuntime *rt;
	JSContext *ctx;
	uint8_t *buf;
	size_t len;
	int ret = 0;
	if (argc < 2) {
		fprintf(stderr, "usage: wtk-fb wtk-native.js [options]   (see native/README.md)\n");
		return 2;
	}
	signal(SIGINT, on_signal);
	signal(SIGTERM, on_signal);
	signal(SIGSEGV, on_signal);
	signal(SIGABRT, on_signal);
	atexit(restore_tty);

	rt = JS_NewRuntime();
	js_std_set_worker_new_context_func(new_context);
	js_std_init_handlers(rt);
	ctx = new_context(rt);
	JS_SetModuleLoaderFunc2(rt, NULL, js_module_loader, js_module_check_attributes, NULL);
	js_std_add_helpers(ctx, argc - 1, argv + 1);

	buf = js_load_file(ctx, &len, argv[1]);
	if (!buf) {
		fprintf(stderr, "wtk-fb: cannot read %s\n", argv[1]);
		return 1;
	}
	JSValue val = JS_Eval(ctx, (char *)buf, len, argv[1], JS_EVAL_TYPE_MODULE | JS_EVAL_FLAG_COMPILE_ONLY);
	js_free(ctx, buf);
	if (!JS_IsException(val)) {
		js_module_set_import_meta(ctx, val, true, true);
		val = JS_EvalFunction(ctx, val);
	}
	val = js_std_await(ctx, val);
	if (JS_IsException(val)) {
		js_std_dump_error(ctx);
		ret = 1;
	} else {
		ret = js_std_loop(ctx) ? 1 : 0;
	}
	JS_FreeValue(ctx, val);
	restore_tty();
	js_std_free_handlers(rt);
	JS_FreeContext(ctx);
	JS_FreeRuntime(rt);
	return ret;
}
