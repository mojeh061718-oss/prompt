#!/usr/bin/env python3
"""Generate PWA icons (pure stdlib: zlib + struct, no PIL)."""
import zlib, struct, os

def png(width, height, pixels):
    def chunk(typ, data):
        c = typ + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xffffffff)
    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)  # 8-bit RGBA
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # filter type 0
        row = pixels[y]
        for px in row:
            raw += bytes(px)
    idat = zlib.compress(bytes(raw), 9)
    return sig + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def make(size, maskable=False):
    # Brand gradient: indigo -> violet
    c0 = (79, 70, 229)    # indigo-600
    c1 = (147, 51, 234)   # purple-600
    bg_pad = 0 if maskable else 0
    pixels = []
    # geometry for a stylized "text lines / lexicon" mark
    cx = size / 2
    # rounded-corner radius for non-maskable
    r = size * 0.22
    for y in range(size):
        row = []
        for x in range(size):
            t = (x + y) / (2 * size)
            col = lerp(c0, c1, t)
            a = 255
            if not maskable:
                # rounded square alpha
                dx = max(r - x, x - (size - 1 - r), 0)
                dy = max(r - y, y - (size - 1 - r), 0)
                if dx * dx + dy * dy > r * r:
                    a = 0
            # draw three white "text lines" of varying width + an accent dot
            white = None
            line_h = size * 0.085
            gap = size * 0.16
            start_y = size * 0.30
            margin = size * 0.24
            widths = [0.52, 0.40, 0.30]
            for i, w in enumerate(widths):
                ly = start_y + i * gap
                if ly <= y < ly + line_h:
                    if margin <= x <= margin + (size - 2 * margin) * w:
                        white = (255, 255, 255)
            # accent dot (period) at end of last line
            dot_cx = margin + (size - 2 * margin) * 0.40 + line_h * 0.7
            dot_cy = start_y + 2 * gap + line_h / 2
            if (x - dot_cx) ** 2 + (y - dot_cy) ** 2 <= (line_h * 0.55) ** 2:
                white = (186, 230, 253)  # sky accent
            if white and a > 0:
                col = white
            row.append((col[0], col[1], col[2], a))
        pixels.append(row)
    return png(size, size, pixels)

out = os.path.join(os.path.dirname(__file__), "..", "icons")
os.makedirs(out, exist_ok=True)
for size in (192, 512):
    with open(os.path.join(out, f"icon-{size}.png"), "wb") as f:
        f.write(make(size))
    with open(os.path.join(out, f"maskable-{size}.png"), "wb") as f:
        f.write(make(size, maskable=True))
with open(os.path.join(out, "apple-touch-icon.png"), "wb") as f:
    f.write(make(180, maskable=True))
print("icons written to", os.path.abspath(out))
for fn in sorted(os.listdir(out)):
    print(" ", fn, os.path.getsize(os.path.join(out, fn)), "bytes")
