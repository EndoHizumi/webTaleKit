"""Generates the sample game's pictures (an original robot and a night sky).
   python3 make_assets.py   (needs Pillow)"""
import math, random
from PIL import Image, ImageDraw, ImageFilter

SS = 3  # supersampling for smooth edges

def robot(face):
    W, H = 560, 760
    im = Image.new('RGBA', (W * SS, H * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    s = SS
    cx = W / 2
    edge, body, scr, glow = (55, 71, 79, 255), (238, 242, 247, 255), (27, 42, 58, 255), (110, 231, 255, 255)
    def rr(x0, y0, x1, y1, r, c): d.rounded_rectangle([x0 * s, y0 * s, x1 * s, y1 * s], r * s, fill=c)
    def circ(x, y, r, c): d.ellipse([(x - r) * s, (y - r) * s, (x + r) * s, (y + r) * s], fill=c)
    def ln(pts, w, c): d.line([(x * s, y * s) for x, y in pts], fill=c, width=int(w * s), joint='curve')
    # antenna
    ln([(cx, 70), (cx, 30)], 8, edge)
    circ(cx, 28, 17, (255, 213, 79, 255) if face == 'think' else (255, 122, 122, 255))
    # head
    rr(cx - 190, 60, cx + 190, 350, 58, edge)
    rr(cx - 180, 70, cx + 180, 340, 50, body)
    rr(cx - 142, 108, cx + 142, 300, 38, scr)
    ey, ex = 196, 64
    if face == 'think':
        circ(cx - ex + 10, ey - 20, 16, glow); circ(cx + ex + 10, ey - 20, 16, glow)
        for k in range(3): circ(cx - 28 + k * 28, ey + 52, 7, glow)
    elif face == 'happy':
        for sx in (-ex, ex):
            ln([(cx + sx - 24, ey + 6), (cx + sx, ey - 18), (cx + sx + 24, ey + 6)], 10, glow)
        pts = [(cx + math.sin(a) * 52, ey + 40 + math.cos(a) * 18) for a in [k * 0.25 for k in range(-5, 6)]]
        ln(pts, 8, glow)
    elif face == 'sorry':
        ln([(cx - ex - 24, ey - 10), (cx - ex + 24, ey + 6)], 10, glow)
        ln([(cx + ex - 24, ey + 6), (cx + ex + 24, ey - 10)], 10, glow)
        ln([(cx - 32, ey + 58), (cx + 32, ey + 58)], 8, glow)
    else:
        circ(cx - ex, ey, 20, glow); circ(cx + ex, ey, 20, glow)
        ln([(cx - 34, ey + 52), (cx + 34, ey + 52)], 8, glow)
    circ(cx - 162, 280, 15, (255, 179, 193, 160)); circ(cx + 162, 280, 15, (255, 179, 193, 160))
    # neck and body
    rr(cx - 50, 340, cx + 50, 380, 10, edge)
    rr(cx - 150, 370, cx + 150, 760 + 40, 56, edge)
    rr(cx - 140, 380, cx + 140, 760 + 40, 48, body)
    circ(cx, 460, 24, (144, 164, 174, 255) if face == 'sorry' else glow)
    # arms
    rr(cx - 196, 400, cx - 150, 620, 22, edge); rr(cx - 188, 408, cx - 158, 612, 16, body)
    rr(cx + 150, 400, cx + 196, 620, 22, edge); rr(cx + 158, 408, cx + 188, 612, 16, body)
    return im.resize((W, H), Image.LANCZOS)

for f, name in [('normal', 'robot.png'), ('think', 'robot_think.png'), ('happy', 'robot_happy.png'), ('sorry', 'robot_sorry.png')]:
    robot(f).save(f'src/resource/chara/{name}')

W, H = 1600, 768
bg = Image.new('RGB', (W, H))
px = bg.load()
for y in range(H):
    t = y / H
    c = (int(0x22 + t * 0x40), int(0x2e + t * 0x48), int(0x58 + t * 0x48))
    for x in range(W):
        px[x, y] = c
d = ImageDraw.Draw(bg)
random.seed(4)
for _ in range(160):
    x, y, r = random.random() * W, random.random() * H * 0.7, random.choice([1, 1, 1.5, 2, 2.5])
    a = random.randint(120, 255)
    d.ellipse([x - r, y - r, x + r, y + r], fill=(a, a, min(255, a + 20)))
d.ellipse([180, 80, 300, 200], fill=(255, 244, 214))  # moon
d.ellipse([205, 70, 325, 190], fill=(int(0x22 + 0.15 * 0x40), int(0x2e + 0.15 * 0x48), int(0x58 + 0.15 * 0x48)))
# a low town silhouette
random.seed(9)
x = 0
while x < W:
    w, h = random.randint(40, 120), random.randint(40, 150)
    d.rectangle([x, H - h, x + w, H], fill=(18, 24, 40))
    for wy in range(H - h + 12, H - 10, 22):
        for wx in range(x + 8, x + w - 8, 18):
            if random.random() < 0.3:
                d.rectangle([wx, wy, wx + 6, wy + 9], fill=(255, 214, 120))
    x += w + random.randint(0, 20)
bg.save('src/resource/bg/night.png')
print('ok')
