"""Rebuild the original, tileable PBR maps. Requires Python, Pillow, numpy and scipy."""
from os import environ
from pathlib import Path
from sys import argv

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import map_coordinates

OUT = Path(__file__).resolve().parents[2] / "public/farm"
OUT.mkdir(parents=True, exist_ok=True)
FONT = environ.get("FARM_FONT", "/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf")


def clamp(a):
    return np.clip(a, 0, 1)


def ramp(a, low, high):
    v = clamp((a - low) / (high - low))
    return v**2 * (3 - 2 * v)


def tint(value, color):
    return np.asarray(value)[..., None] * np.array(color, dtype=np.float32)


def mix(a, b, mask):
    return a + (b - a) * mask[..., None]


class Grid:
    """Periodic fields. Pixel addresses are baked as floating point meters."""
    def __init__(self, w, h, length, height, seed):
        self.w, self.h = w, h
        self.length, self.height = length, height
        self.v, self.u = np.mgrid[0:h, 0:w].astype(np.float32)
        self.u /= w
        self.v /= h
        self.x, self.y = self.u * length, (1 - self.v) * height
        self.rng = np.random.default_rng(seed)

    def grain(self):
        return self.rng.standard_normal((self.h, self.w), dtype=np.float32)

    def noise(self, dx, dy=None, u=None, v=None):
        nx, ny = max(2, round(self.length / dx)), max(2, round(self.height / (dy or dx)))
        src = self.rng.standard_normal((ny, nx), dtype=np.float32)
        px = (self.u if u is None else u) * nx
        py = (self.v if v is None else v) * ny
        return map_coordinates(src, (py, px), order=1, mode="grid-wrap") * 1.5

    def fbm(self, size, levels=5, falloff=0.69, aspect=1):
        return sum(self.noise(size / 2**i, aspect * size / 2**i) * falloff**i for i in range(levels))

    def export(self, name, rgb, displacement, roughness):
        # Central differences look *up* in UV space and *down* in the image.
        dh = (np.roll(displacement, 1, axis=1) - np.roll(displacement, -1, axis=1)) * self.w / (2 * self.length)
        dv = (np.roll(displacement, -1, axis=0) - np.roll(displacement, 1, axis=0)) * self.h / (2 * self.height)
        n = np.stack((dh, dv, np.ones_like(dh)), axis=2)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        normal = (n * 0.5 + 0.5) * 255
        size = (self.w // 2, self.h // 2)
        save(name, rgb, 89)
        save(name + "-n", normal, 92)
        save(name + "-r", roughness * 255, 78, size)


def save(name, data, quality, size=None):
    img = Image.fromarray(np.clip(data, 0, 255).astype(np.uint8))
    if size:
        img = img.resize(size, Image.Resampling.LANCZOS)
    dest = OUT / (name + ".webp")
    img.save(dest, quality=quality, method=5)
    print(" %-20s %4dkB" % (dest.name, dest.stat().st_size // 1024), flush=True)


def concrete():
    g = Grid(2048, 640, 6.4, 2.0, 8205)
    grain = g.grain()
    variation = g.fbm(0.48) * 0.65
    sand = g.noise(0.0055)
    lime = g.noise(0.016)
    # Chips and rock inclusions have distinct albedo and micro relief.
    pits = ramp(sand * 0.6 + lime * 0.3 + 0.54 * grain, 1.02, 1.8)
    chips = ramp(g.noise(0.011) + 0.2 * sand, 1.4, 2.4)
    aggregate = ramp(0.5 * g.noise(0.008) + grain * 0.5, 0.8, 1.6)
    height = 0.001 * (0.36 * sand + 0.37 * lime + 0.25 * grain + 0.8 * variation
                      - 2.5 * pits - 2 * chips + 0.4 * aggregate)
    # Capillary water at the foot of the wall, runoff under the coping stones.
    runoff = g.fbm(0.22, levels=5, aspect=5) * 0.45 + 0.4 * g.noise(0.025, 0.67)
    run = ramp(runoff + sand * 0.13, 0.2, 1.2) * ramp(g.y, 0.21, 1.82)
    salt = ramp(g.fbm(0.17, aspect=2.7) + grain * 0.34, 1.4, 2.2)
    damp = ramp(g.y + variation * 0.083 + runoff * 0.098, 0.54, 0.045)
    edge = g.y - variation * 0.06 + g.fbm(0.08, 5) * 0.041
    moss = ramp(edge + grain * 0.026, 0.245, 0.092)
    lichen = ramp(g.fbm(0.09) + g.noise(0.006) * 0.35 + 0.32 * variation, 1.87, 2.24)
    stain = ramp(g.noise(0.3, 0.7) * 0.62 + sand * 0.18 + runoff * 0.62, 0.68, 1.55)
    grit = grain * 11 + sand * 8 + lime * 5
    base = 1 + 0.065 * variation - 0.27 * pits - 0.16 * chips + 0.17 * aggregate + 0.15 * salt
    base -= 0.19 * damp + 0.105 * run + 0.11 * stain
    color = tint(base, [181, 177, 167]) + grit[..., None]
    color -= tint(damp + stain * 0.4, [17, 12, 12])
    color = mix(color, tint(1 + 0.1 * variation, [146, 149, 116]) + grit[..., None], lichen * 0.69)
    color = mix(color, tint(1 + variation * 0.2, [76, 86, 47]) + grit[..., None] * 1.3, moss * 0.9)
    height += (moss * (1.1 + grain * 0.7) + lichen * 0.92) * 0.001
    # Cracks are drawn at individual, slightly meandering offsets.
    cracks = Image.new("L", (g.w, g.h))
    pen = ImageDraw.Draw(cracks)
    def fissure(x, y, dx, dy, length, width):
        for _ in range(length):
            x1 = x + dx + g.rng.normal() * 2.6
            y1 = y + dy + g.rng.normal() * 1.7
            pen.line((x, y, x1, y1), fill=int(g.rng.uniform(130, 255)), width=width)
            if width > 1 and g.rng.random() < 0.06:
                fissure(x1, y1, dx - 2, dy, 8, 1)
            x, y = x1, y1
    fissure(365, 164, 1.1, 4.4, 66, 2)
    fissure(876, 638, -5.0, -2.0, 31, 1)
    fissure(1541, 276, -1.3, 3.6, 36, 1)
    crack = np.asarray(cracks).astype(np.float32) / 255
    color *= (1 - crack[..., None] * 0.67)
    height -= crack * 0.0024
    g.export("block", color, height, 0.84 + 0.043 * grain + 0.11 * pits - 0.18 * damp + 0.21 * moss)


def thatch():
    # The outer reeds are laid from the ridge down. Courses overlap, their
    # exposed ends curl outwards, and moisture remains in the lower hollows.
    g = Grid(1024, 1024, 4.1, 4.1, 1887)
    grain = g.grain()
    variation = g.fbm(0.58, 5) * 0.5
    warp_x = g.noise(0.37, 0.52) * 0.004 + g.noise(0.045, 0.16) * 0.0009
    warp_y = g.fbm(0.18, aspect=2) * 0.0026
    u = g.u + warp_x
    phase = ((g.v + warp_y * 1.62) * 18 + g.noise(0.011, 0.16) * 0.066) % 1
    recess = ramp(phase, 0.7, 1) + 0.65 * ramp(phase, 0.22, 0)
    lip = ramp(phase, 0.40, 0.89) - ramp(phase, 0.89, 0.98)
    bundles = g.noise(0.067, 0.27, u) * 0.68 + g.noise(0.022, 0.15, u) * 0.36
    straws = g.noise(0.0044, 0.094, u) * 0.62 + g.noise(0.009, 0.057, u) * 0.43
    rot = ramp(g.noise(0.019, 0.035) + variation * 0.8, 0.38, 1.8)
    damp = ramp(variation + bundles * 0.52 + g.noise(0.096, 0.29) * 0.29, 0.3, 1.7)
    moss = ramp(g.fbm(0.21, aspect=1.7) * 0.65 + 0.48 * damp + 0.26 * grain + variation * 0.28, 1.4, 2.12)
    tips = ramp(g.noise(0.028, 0.012, u) * 0.6 + grain * 0.53, 0.51, 1.19)
    a = 1 + variation * 0.075 + straws * 0.244 + bundles * 0.115 - recess * 0.32 + lip * 0.12
    a += -0.14 * rot - 0.28 * damp + 0.11 * grain + tips * 0.19
    course = ((g.v + warp_y*1.92)*7 + g.noise(0.16, 0.3)*0.039 + bundles*0.015) % 1
    shadow = ramp(course, 0.18, 0.013)*0.82 + ramp(course, 0.91, 0.99)*0.37
    edge = ramp(course, 0.67, 0.89) - ramp(course, 0.91, 0.98)
    a *= 1.0 + edge*0.092 - shadow*0.35
    rgb = tint(a, [132, 115, 99])
    rgb += tint(ramp(a, 0.7, 1.25) * 0.8, [4, 7, 11])
    rgb = mix(rgb, tint(1 + grain * 0.27 + variation * 0.16, [91, 92, 42]), moss)
    h = (variation * 0.012 + straws * 0.003 + bundles * 0.0056 + lip * 0.006
         - recess * 0.006 + 0.0013 * grain + 0.007 * moss + tips * 0.001)
    g.export("kaya", rgb, h + edge*0.008 - shadow*0.009, 0.87 + 0.09 * straws - 0.09 * damp)


def cedar():
    g = Grid(512, 1024, 1.4, 2.8, 1953)
    grain = g.grain()
    warp = g.noise(0.11, 0.42) * 0.004 + g.noise(0.019, 0.25) * 0.0009
    knots = np.zeros_like(warp)
    for _ in range(19):
        kx, ky = g.rng.uniform(0.09, 0.91, 2)
        dx, dy = (g.u - kx) * 1.4, (g.v - ky) * 1.8
        distance = np.sqrt(dx * dx + dy * dy)
        radius = g.rng.uniform(0.012, 0.036)
        knots += ramp(distance, radius * 1.2, radius * 0.3)
        warp -= dx * np.exp(-distance / radius) * 1.16
    u = g.u + warp
    rings = np.sin(2 * np.pi * u * 108 + 1.3 * g.noise(0.18, 0.63))
    lines = g.noise(0.0034, 0.09, u) * 0.57 + g.noise(0.015, 0.44, u) * 0.37
    checks = ramp(g.noise(0.0051, 0.42, u) + 0.47 * lines, 1.42, 2.52)
    patina = g.fbm(0.105, aspect=4.2) * 0.52
    bleached = ramp(patina + lines * 0.6 + grain * 0.25, 0.26, 1.84)
    a = 1 + 0.046 * rings + 0.104 * lines + 0.072 * patina + 0.041 * grain - 0.38 * checks
    a -= knots * 0.31
    rgb = tint(a, [202, 174, 143]) + tint(bleached, [12, 28, 43])
    h = 0.001 * (rings * 0.41 + lines * 0.81 + grain * 0.2 + patina * 0.4 - checks * 2.8 - knots * 1.2)
    g.export("sugi", rgb, h, 0.72 + 0.09 * bleached + 0.05 * grain - 0.06 * rings)


def tile():
    g = Grid(512, 512, 2.4, 2.08, 1969)
    u, v = g.u * 8, g.v * 8
    ceramic = g.rng.standard_normal((8, 8))[np.int32(v), np.int32(u)]
    tile_u, tile_v = u % 1, v % 1
    # Traditional convex/concave interlocked tiles. Top row laps over the next.
    roll = np.sin(np.pi * tile_u) ** 0.68
    lip = ramp(tile_v, 0.965, 1)
    shadow = ramp(tile_v, 0.1, 0.003)
    dust = g.fbm(0.074, 4) * 0.46
    grain = g.grain()
    weather = ramp(dust + ceramic * 0.13, 0.53, 1.8)
    color = 1 + 0.066 * grain + 0.093 * dust + 0.074 * ceramic - 0.19 * roll - 0.36 * shadow
    h = 0.053 * (1 - roll) + 0.016 * (tile_v - lip) + 0.00047 * grain
    g.export("kawara", tint(color, [103, 110, 118]), h, 0.42 + 0.28 * weather + 0.038 * grain)


def zinc():
    g = Grid(512, 512, 2.72, 2.72, 1978)
    grain = g.grain()
    film = g.fbm(0.13, aspect=3.6) * 0.69
    rust = ramp(film + grain * 0.21 + g.noise(0.36) * 0.62, 0.43, 1.33)
    seam = np.sin(2 * np.pi * g.u * 36)
    color = mix(tint(1 + 0.08 * grain + 0.098 * film, [138, 146, 146]),
                tint(1 + 0.19 * grain - 0.14 * film, [165, 88, 51]), rust)
    h = seam * 0.008 + 0.0004 * grain + 0.001 * rust
    g.export("tin", color, h, 0.5 + rust * 0.38 + grain * 0.041)


def enamel():
    # All names and emblems here are invented for Minase.
    g = Grid(1536, 1536, 6, 6, 1976)
    plate = Image.new("RGB", (g.w, g.h))
    draw = ImageDraw.Draw(plate)
    vermilion, navy, cream = "#c73d2f", "#193d51", "#fff5ce"

    def label(x, y, words, size, color, weight=1):
        draw.text((x, y), words, font=ImageFont.truetype(FONT, size), fill=color, anchor="mm",
                  stroke_width=weight, stroke_fill=color)

    def stock(x, y, w, h, bg, border):
        draw.rectangle((x, y, x + w - 1, y + h - 1), bg)
        draw.rounded_rectangle((x + 10, y + 10, x + w - 11, y + h - 11), 16, outline=border, width=5)

    # A dairy co-op's enamel sign. A bottle cap and a cow in a red rising sun.
    stock(0, 0, 512, 640, vermilion, cream)
    draw.rectangle((18, 18, 493, 252), cream)
    draw.ellipse((148, 36, 364, 252), vermilion)
    draw.polygon([(205, 115), (189, 79), (218, 99), (302, 103), (325, 79), (314, 123)], navy)
    draw.ellipse((131, 102, 230, 141), navy)
    draw.ellipse((290, 104, 381, 141), navy)
    draw.ellipse((189, 83, 323, 225), cream, navy, 7)
    draw.ellipse((195, 104, 251, 167), navy)
    draw.ellipse((263, 92, 313, 144), navy)
    draw.ellipse((216, 127, 232, 151), cream)
    draw.ellipse((281, 131, 296, 154), navy)
    draw.ellipse((189, 160, 323, 220), navy)
    draw.ellipse((221, 175, 241, 191), cream)
    draw.ellipse((272, 175, 292, 191), cream)
    label(256, 315, "み な せ", 98, cream, 5)
    label(256, 463, "牛 乳", 166, cream, 8)
    label(256, 586, "水ノ瀬酪農組合", 43, cream)

    # Road safety, slightly faded. The ball has already rolled into the lane.
    black = "#252b2b"
    stock(512, 0, 512, 640, "#ebbf4e", black)
    label(768, 91, "とび出すな", 82, "#ae3124", 4)
    draw.ellipse((721, 156, 813, 248), black)
    draw.polygon([(712, 186), (851, 182), (803, 205), (754, 191)], black)
    draw.polygon([(735, 218), (784, 220), (759, 337), (671, 321), (716, 272)], black)
    for pts, width in [([(744, 250), (691, 244), (664, 293)], 22),
                       ([(745, 248), (809, 290), (856, 249)], 20),
                       ([(728, 317), (780, 360), (819, 433), (848, 427)], 32),
                       ([(697, 317), (660, 382), (600, 353), (586, 384)], 29)]:
        draw.line(pts, black, width=width, joint="curve")
    draw.ellipse((881, 383, 948, 450), vermilion)
    draw.arc((858, 377, 924, 444), 285, 40, cream, 6)
    draw.line((871, 361, 901, 344), black, 3)
    draw.line((899, 369, 953, 342), black, 4)
    label(768, 508, "右みて 左みて", 58, black, 2)
    label(768, 589, "水ノ瀬交通安全協会", 36, black)

    # 「氷」noren, traditional chidori birds over curling waves.
    preserved = plate.crop((0, 0, 1024, 640))
    blue = "#126395"
    draw.rectangle((1024, 0, 1535, 639), "#fff9e7")
    label(1280, 252, "氷", 369, vermilion, 14)
    for j in range(3):
        for x in range(1002 + 45 * j, 1660, 163):
            y = 582 + 50 * j
            for i in range(4):
                r = 113 - i * 13
                draw.pieslice((x - r, y - r, x + r, y + r), 180, 360, blue if i % 2 == 0 else cream)
    draw.rectangle((1024, 607, 1535, 639), blue)
    for x, y in [(1445, 94), (1105, 419), (1139, 457), (1423, 399)]:
        draw.polygon([(x - 25, y - 14), (x, y - 4), (x + 20, y - 19), (x + 8, y + 9),
                      (x + 10, y + 18), (x - 4, y + 12)], blue)
    plate.paste(preserved, (0, 0))
    stock(0, 640, 1024, 184, navy, cream)
    label(512, 723, "菓 子　　森 田 商 店", 91, cream, 3)
    stock(0, 824, 768, 200, "#208899", cream)
    label(384, 916, "山あいラムネ", 107, cream, 5)
    stock(768, 824, 256, 128, "#e4cfab", "#392e22")
    label(896, 881, "川瀬", 78, "#392e22", 2)
    stock(768, 952, 256, 72, "#2e545e", cream)
    label(896, 982, "水ノ瀬  38", 32, cream)
    draw.rectangle((1024, 640, 1279, 1023), "#f4efdd")
    draw.rectangle((1024, 640, 1279, 673), "#da4331")
    label(1152, 649, "水ノ瀬農協", 23, cream)
    label(1152, 732, "8", 112, "#da4331", 3)
    for i in range(31):
        col = (i + 2) % 7
        label(1050 + col * 34, 822 + ((i + 2) // 7) * 42, str(i+1), 21, vermilion if not col else black, 0)
    stock(1280, 640, 256, 112, cream, vermilion)
    label(1408, 691, "たばこ", 60, vermilion, 2)
    stock(1280, 752, 256, 112, vermilion, cream)
    label(1408, 803, "アイス", 57, cream, 2)
    stock(1280, 864, 256, 160, cream, blue)
    label(1408, 936, "営業中", 62, navy, 1)
    # A row of sweet boxes in the shop. The viewpoint gets close enough to see
    # the ink and lettering through the sliding doors.
    packs = [
        ("ドロップ", "果汁入り", "#377b7b"), ("あられ", "もち米", "#b44431"),
        ("みかん", "ゼリー", "#db7b35"), ("山の蜜", "はちみつ", "#a6813e"),
        ("ミルク", "キャラメル", "#c1a446"), ("落花生", "塩あじ", "#866b58"),
        ("サブレ", "バター", "#a44338"), ("ミント", "ハッカ糖", "#398879"),
        ("珈琲", "キャンデー", "#744439"), ("緑茶", "一番茶", "#486c4c"),
        ("チョコ", "ミルク", "#924235"), ("おこし", "黒砂糖", "#5c6858"),
        ("甘納豆", "小豆", "#b54c4b"), ("森の実", "くるみ", "#5d7667"),
        ("ミルク", "ビスケット", "#3385a3"), ("飴玉", "いちご", "#b23e36"),
    ]
    for k,(title,caption,c) in enumerate(packs):
        x, y = k%8*192, 1024 + k//8 * 256
        mid = x+96
        draw.rectangle((x,y,x+191,y+255), c)
        draw.rectangle((x+3,y+37,x+188,y+100), cream)
        draw.line((x+3,y+31,x+188,y+31),cream,3)
        draw.line((x+3,y+106,x+188,y+106),cream,3)
        label(mid,y+65,title,min(46,161//len(title)),navy,2)
        label(mid,y+226,caption,27,cream,1)
        label(mid,y+13,"水ノ瀬製菓",15,cream,0)
        if k%4==0:
            for j in range(4):
                x0, y0 = mid-47+j*21, y+149+(j%2)*20
                draw.ellipse((x0-19,y0-19,x0+19,y0+19),cream,c,3)
                draw.arc((x0-12,y0-12,x0+12,y0+12),204,290,c,4)
        elif k%4==1:
            draw.polygon([(x+18,y+177),(x+91,y+119),(x+175,y+183)],cream)
            draw.polygon([(x+14,y+186),(x+74,y+134),(x+154,y+191)],c)
            draw.line((x+24,y+195,x+168,y+195),cream,4)
        elif k%4==2:
            draw.ellipse((x+63,y+122,x+128,y+193),cream)
            draw.arc((x+70,y+128,x+122,y+187),203,298,c,3)
            draw.polygon([(x+97,y+132),(x+118,y+116),(x+136,y+120),(x+109,y+129)],navy)
        else:
            draw.ellipse((x+33,y+132,x+157,y+186),cream)
            draw.ellipse((x+63,y+136,x+130,y+191),c)
            draw.ellipse((x+79,y+149,x+113,y+181),cream)
    # Chipped glaze near the edges, stray scratches, uneven bleaching.
    y, x = np.mgrid[0:g.h, 0:g.w].astype(np.float32)
    dist = np.minimum(np.minimum(x % 512, 512 - (x % 512)), np.minimum(y, 640 - y))
    outer = (x < 1024) & (y < 640)
    grain = g.grain()
    tarnish = g.fbm(0.21, 6) * 0.57
    dust = g.noise(0.029, 0.41)
    scratch = 0.3 * grain + 0.36 * g.noise(0.013) + 0.33 * tarnish
    rust = ramp(scratch - np.minimum(dist, 38) * 0.026, 0.07, 0.39) * outer
    burnt = tint(1 + grain * 0.25, [102, 65, 41])
    color = np.asarray(plate) * (0.97 + 0.055 * tarnish + 0.032 * grain + 0.017 * dust)[..., None]
    color = mix(color, tint(1, [228, 222, 188]), ramp(tarnish + grain * 0.33, 0.29, 1.76) * 0.28)
    save("enamel", mix(color, burnt, rust), 92)


if __name__ == "__main__":
    for task in (concrete, thatch, cedar, tile, zinc, enamel):
        if len(argv) < 2 or task.__name__ in argv:
            task()
