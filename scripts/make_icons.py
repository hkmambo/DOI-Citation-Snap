"""Generate the four PNG icons required by manifest.json using only the stdlib.

Run:  C:/Python313/python.exe scripts/make_icons.py
Chrome extension icons must be real image files (PNG is the standard choice);
SVG is not accepted for the "icons" / "action.default_icon" manifest keys.
"""
import os
import struct
import zlib

FONT = {
    "D": ["110", "101", "101", "101", "110"],
    "O": ["111", "101", "101", "101", "111"],
    "I": ["111", "010", "010", "010", "111"],
}
GLYPH_W, GLYPH_H, GAP = 3, 5, 1
BG = (26, 115, 232, 255)   # #1A73E8
FG = (255, 255, 255, 255)
TRANSPARENT = (0, 0, 0, 0)


def _chunk(tag, data):
    return (struct.pack(">I", len(data)) + tag + data +
            struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))


def write_png(path, size, pixels):
    raw = b"".join(b"\x00" + bytes(c for px in row for c in px) for row in pixels)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)  # RGBA, 8-bit
    blob = (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) +
            _chunk(b"IDAT", zlib.compress(raw, 9)) + _chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(blob)


def make(size):
    radius = max(2, int(size * 0.20))
    px = [[TRANSPARENT for _ in range(size)] for _ in range(size)]
    for y in range(size):
        for x in range(size):
            cx, cy = x + 0.5, y + 0.5
            in_corner = False
            corner_ok = True
            for dx, dy in ((radius, radius), (size - radius, radius),
                           (radius, size - radius), (size - radius, size - radius)):
                near_x = (cx < radius) if dx == radius else (cx > size - radius)
                near_y = (cy < radius) if dy == radius else (cy > size - radius)
                if near_x and near_y:
                    in_corner = True
                    if (cx - dx) ** 2 + (cy - dy) ** 2 > radius * radius:
                        corner_ok = False
            if in_corner and not corner_ok:
                continue
            px[y][x] = BG

    scale = max(1, round(size / 16))
    text = "DOI"
    w = (len(text) * GLYPH_W + (len(text) - 1) * GAP) * scale
    h = GLYPH_H * scale
    ox, oy = (size - w) // 2, (size - h) // 2
    for idx, ch in enumerate(text):
        for gy, row in enumerate(FONT[ch]):
            for gx, bit in enumerate(row):
                if bit != "1":
                    continue
                x0 = ox + (idx * (GLYPH_W + GAP) + gx) * scale
                y0 = oy + gy * scale
                for dy in range(scale):
                    for dx in range(scale):
                        X, Y = x0 + dx, y0 + dy
                        if 0 <= X < size and 0 <= Y < size:
                            px[Y][X] = FG
    return px


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, "..", "assets")
    os.makedirs(out, exist_ok=True)
    for size in (16, 32, 48, 128):
        path = os.path.join(out, "icon%d.png" % size)
        write_png(path, size, make(size))
        print("wrote", os.path.abspath(path))


if __name__ == "__main__":
    main()
