"""Prebake original tree bark and plant cutouts. No files other than the four maps are needed at runtime."""

from math import sin, cos, exp, pi, tau, sqrt
from pathlib import Path
from random import Random

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import map_coordinates

OUT = Path(__file__).resolve().parents[2] / 'public' / 'grove'
OUT.mkdir(exist_ok=True)
rng = Random(1973)
uniform, choice = rng.uniform, rng.choice
noise = np.random.default_rng(1981)


def write(name, image, quality):
    path = OUT / (name + '.webp')
    temp = path.with_suffix('.tmp')
    image.save(temp, format='WEBP', quality=quality, method=6)
    temp.replace(path)
    print(f'{name}: {round(path.stat().st_size/1024)} KiB')


def tint(color, intensity):
    return tuple(max(0, min(round(c * intensity), 255)) for c in color)


def rot(a):
    return complex(cos(a), sin(a))


def xy(points):
    return [(p.real, p.imag) for p in points]


def line(d, path, c, w):
    d.line(xy(path), c, max(1, round(w)), joint='curve')


def leaf(d, root, direction, width, color, bend=0.0):
    """Vary venation, mid-rib arch, projection of the two folded halves and tip angle."""
    n = 9 if abs(direction) > 48 else 4
    ribs = [root + direction * (i/n + 1j*bend*sin(pi*i/n)) for i in range(n+1)]
    for sign in [-1, 1]:
        scale = uniform(.84, 1.15) * width * sign * 1j
        edge = [r + direction*scale*sin(pi*(i/n)**.82)**.86*uniform(.90, 1.08) for i, r in enumerate(ribs)]
        d.polygon(xy(ribs + edge[::-1]), tint(color, 1 + sign*uniform(.02, .15)))
        if n == 9:
            for j in range(1, n-1):
                end = .16*ribs[j+1] + .84*edge[j+1]
                line(d, [ribs[j], end], tint(color, uniform(.93, 1.26)), abs(direction)*.005)
    if abs(direction) > 45:
        line(d, ribs[:-1], tint(color, 1.29), abs(direction)*.014)


def twig(d, start, end, leaves, length, value, kind='leaf'):
    v = end-start
    bend = 1j*v*uniform(-.11, .11)
    points = [start + i/leaves*v + bend*sin(pi*i/leaves) for i in range(leaves+1)]
    for i in range(leaves):
        line(d, points[i:i+2], tint((111, 90, 44), value*uniform(.9, 1.25)),
             length*(.028-.016*i/leaves))
    for i in range(1, leaves+1):
        for side in [-1, 1]:
            if rng.random() < .10:
                continue
            root = points[i] - v*uniform(0, .75)/leaves
            ray = v/abs(v)*rot(side*uniform(.36, 1.63))
            for j in range(4):
                tip = root + ray*length*1.15
                if 42 < tip.real < 982 and 42 < tip.imag < 985:
                    break
                ray *= .76
            ray *= length*uniform(.58, 1.13)
            stem = root + ray*uniform(.06, .16)
            line(d, [root, stem], (132, 123, 55), max(1, length*.018))
            color = tint(choice([(96, 127, 45), (83, 117, 42), (103, 129, 45), (108, 133, 49)]),
                         value*uniform(.75, 1.20))
            if kind == 'maple':
                for j in range(-3, 4):
                    leaf(d, stem, ray*rot(j*.43)*(.87-.15*abs(j)), .135, color)
            elif kind == 'bamboo':
                leaf(d, stem, ray, uniform(.043, .083), color, uniform(-.19, .13))
            else:
                leaf(d, stem, ray, uniform(.12, .31), color, uniform(-.12, .12))


def bough(d, root, end, size, kind):
    direction = end-root
    points = [root + direction*(i/9 + 1j*(.045*sin(i*.9) + uniform(-.018, .018))) for i in range(10)]
    for i in range(9):
        line(d, points[i:i+2], tint((89, 74, 48), uniform(.86, 1.1)), size*(.073-.006*i))
    for i in range(2, 9):
        for side in [-1, 1]:
            if rng.random() < .22:
                continue
            endpoint = points[i] + direction*rot(side*uniform(.48, 1.58))*uniform(.29, .56)
            endpoint = complex(np.clip(endpoint.real, size*.68, 1024-size*.68),
                               np.clip(endpoint.imag, size*.75, 845))
            twig(d, points[i], endpoint, rng.randint(3, 6), size, uniform(.77, 1.06), kind)
    twig(d, points[6], points[-1], 5, size, 1.10, kind)


def cedar(d):
    """One tapered and slightly pendant fan of sugi foliage."""
    root = 512+1021j
    drift = uniform(-195, 195)
    axis = [root+(drift-836j)*i/22+85*sin(i*.22) for i in range(23)]
    for i in range(22):
        line(d, axis[i:i+2], (74, 64, 38), 8-i*.3)
    for i in range(2, 23):
        for side in [-1, 1]:
            a = axis[i]
            size = uniform(.7, 1.2) * (318-i*8)
            v = complex(side*(1-i*.028), uniform(-.68, -.28)-i*.023)*size
            last = a
            for j in range(1, 15):
                p = a + v*j/14 + .11j*size*sin(j*pi/14)
                line(d, [last, p], (55, 76, 41), 5-j*.23)
                last = p
                for k in [-1, 1]:
                    w = v*rot(k*uniform(.62, 1.43))*uniform(.11, .52)
                    color = tint((66, 99, 58), uniform(.7, 1.25)*(.88+.024*j+.004*i))
                    q = p + w
                    line(d, [p, q], color, 4)
                    for l in range(5):
                        tip = p + w*l/5
                        line(d, [tip, tip + w*rot((-1)**l*.97)*uniform(.12, .32)],
                             tint(color, uniform(.94, 1.25)), 3)


def blossom(d):
    # Each bloom sits on a slender lateral stem. The lightly crinkled petals
    # overlap but keep small gaps between neighbouring florets.
    local = Random(173)
    u = local.uniform
    stems = []
    root = 512 + 1022j
    top = 501 + 108j
    line(d, [root, top], (105, 111, 48), 7)
    for j in range(19):
        t = j / 19
        base = root + (top-root) * (t*.85+.08)
        center = base + complex((-1)**j * (.45+u(.21,.64)) * (1-t)**.5 * 366, -u(72,138))
        line(d, [base, center], (107, 91, 42), 5)
        for k in range(5):
            flower = center + rot(tau*k/5)*u(32,92)
            line(d, [center, flower], (119, 94, 52), 4)
            stems.append((flower, u(23,74)))
    for pos, radius in stems:
        if u(0,1) < .15:
            leaf(d, pos, rot(u(-2,2))*radius*.66, .48, (147, 51, 63))
            continue
        color = tint(local.choice([(202, 45, 101), (231, 78, 122), (239, 92, 132), (245, 86, 149)]), u(.8,1.05))
        phase = u(0,1)
        for j in range(6):
            ray = rot(phase + tau*j/6) * radius * u(.62,1.21)
            shape = [pos]
            for m in range(19):
                edge = complex(.64,0) + rot((m/18-.5)*pi*1.65)*.43*u(.73,1.12)
                shape.append(pos + ray * edge)
            d.polygon(xy(shape), tint(color,u(.82,1.18)))
            line(d, [pos, pos+ray*.45], tint(color,.71), 4)
        for i in range(11):
            tip = pos + rot(u(-pi,pi))*u(.07,.33)*radius
            line(d, [pos, tip], (232,149,104), 2)
            line(d, [tip, tip+2], (249,206,102), 4)


def herb(d, blue=False):
    for k in range(6):
        start = complex(512+uniform(-182, 182), 1024)
        end = complex(128+k*144+uniform(-42, 42), uniform(100, 685) if k != 2 else 79)
        vector = end-start
        origin = start
        for i in range(1, 15):
            pos = start + vector*(i/14) + sin(i*.47)*uniform(12, 28)
            line(d, [origin, pos], (91, 116, 39), 4.2)
            origin = pos
            if i < 12 and i % 3:
                ray = complex((-1)**i*uniform(45, 140), uniform(-112, -35))
                leaf(d, pos, ray, uniform(.12, .26) if blue else uniform(.065, .155),
                     tint((79, 121, 49), uniform(.82, 1.26)), uniform(-.21, .21))
        if blue:
            leaf(d, end, -67-29j, .35, (112, 149, 64))
            for side in [-1, 1]:
                leaf(d, end, complex(side*34, -38), .50, (68, 120, 224))
            line(d, [end, end-25j], (255, 232, 125), 8)
        else:
            scale = uniform(.6, 1.1)
            for i in range(28):
                q = rot(i*tau/28)*uniform(28, 41)*scale
                line(d, [end, end+complex(q.real, q.imag*.66)], tint((244, 240, 221), uniform(.91, 1.12)), 6)
            d.ellipse((end.real-13, end.imag-9, end.real+13, end.imag+9), (245, 186, 37))


def sunflower(d):
    base = 512+1018j
    for half in [1, -1]:
        edge = []
        for i in range(161):
            t = i/160
            shape = 465*sin(t**.75*pi)**.91*(1+.026*sin(t*177))
            y = 893-864*t+139*sin(2*pi*t)*exp(-10*t*t)-118*exp(-185*t*t)
            p = complex(512+shape*half, y)
            edge.append(p)
        d.polygon(xy(edge+[base]), (80, 118+6*half, 44))
        for i in range(10):
            end = edge[31+i*12]
            origin = complex(512, 779-66*i)
            segment = end-origin
            points = [origin+segment*j/16-1j*half*segment*.084*sin(j*pi/16) for j in range(17)]
            for k in range(16):
                line(d, points[k:k+2], (135, 161, 70), 7-.35*k)
                if k % 2 and k < 11:
                    line(d, [points[k], points[k]+segment*rot(-half*.78)*.19], (104, 137, 54), 2)
    line(d, [base, 512+40j], (157, 171, 88), 10)


def single_leaf():
    # A single blade, mapped along its midrib on the nearest folded twigs.
    size = 1024
    y, x = np.mgrid[:size,:size]/size
    t = np.clip(1.0 - y, 0, 1)
    v = (x-.5)*2
    edge = np.sin(pi*t**.815)**.83*(.98-.21*t)
    serration = ((t*26+np.sin(t*13.13)*.38+np.sign(v)*.21) % 1)*.041
    margin = abs(v) - edge + serration
    uv = (t - .29 * np.maximum(0, abs(v))**1.42 + .028*np.sign(v))*11
    main = np.exp(-abs(v)*(38+99*t))
    ribs = np.exp(-abs(np.sin(pi*uv))*13)
    veins = np.exp(-abs(np.sin(pi*uv*6 + 8*v - t*33))*6)
    shape = noise.normal(0., 1., (32,32))
    spots = map_coordinates(shape, (t*32,v*26), order=2, mode='grid-wrap')
    light = .83 + .23*t + .15*abs(v) + .085*spots + noise.normal(0., .052, t.shape)
    color = light[:, :, None] * [99, 126, 45]
    color += (main + ribs*.37 + veins*.12)[:, :, None]*[81, 63, 31]
    color += np.exp(-abs(margin)*82)[:, :, None]*[46, 32, 8]
    alpha = (margin < 0)*255
    return Image.fromarray(np.uint8(np.clip(np.dstack((color,alpha)),0,255)))


def disk(d):
    for i in range(200, 0, -1):
        r = i*2.42
        t = i/200
        c = (61, 41, 24) if t < .6 else (113, 53, 13) if t < .92 else (148, 96, 29)
        d.ellipse((512-r, 512-r, 512+r, 512+r), c)
    for i in range(2250):
        t = sqrt(i/2250)
        ray = rot(i*2.39996323)
        center = 512+512j + ray*(463*t + uniform(-3, 5))
        if t < .57:
            c = tint((73, 55, 24), uniform(.65, 1.31))
        elif t < .82:
            c = tint((128, 78, 26), uniform(.5, 1.25))
        else:
            c = tint((229, 151, 24), uniform(.69, 1.16))
        d.ellipse((center.real-10, center.imag-10, center.real+10, center.imag+10), c)
        line(d, [center-5-4j, center-4+3j], tint(c, 1.75), 4)


def save_cutouts(name, tiles, rows):
    atlas = Image.new('RGBA', (2048, rows*512))
    for i, im in enumerate(tiles):
        array = np.asarray(im.resize((512, 512), Image.Resampling.LANCZOS)).astype(float)
        # Dilate color beyond the alpha boundary to avoid a black fringe on mipmapped foliage.
        array[:, :, :3] *= noise.normal(1, .034, (512,512,1))
        array[:, :, 3] *= 1.19
        coverage = array[:, :, 3] > 45
        for j in range(5):
            for axis, shift in [(0,1), (0,-1), (1,1), (1,-1)]:
                edge = ~coverage & np.roll(coverage, shift, axis=axis)
                array[edge, :3] = np.roll(array[:, :, :3], shift, axis=axis)[edge]
                coverage |= edge
        array[~coverage, :3] = (81, 117, 42)
        atlas.paste(Image.fromarray(np.uint8(np.clip(array, 0, 255))), (i % 4*512, i//4*512))
    write(name, atlas, 91)


def foliage():
    tiles = []
    for i in range(16):
        tile = Image.new('RGBA', (1024, 1024))
        d = ImageDraw.Draw(tile)
        if i < 4:
            bough(d, 512+1022j, complex(512+uniform(-167, 167), 144), [132, 169, 196, 152][i],
                  'maple' if i == 3 else 'leaf')
        if i == 4 or i == 5:
            for k in range(7):
                bough(d, 512+1022j, complex(uniform(92, 932), uniform(94, 543)), 62 if i == 4 else 84, 'leaf')
        if i == 6:
            cedar(d)
        if i == 7:
            blossom(d)
        if i in [8, 9]:
            bough(d, 512+1022j, complex(512+uniform(-124, 124), 185), 241, 'bamboo')
        if i == 10:
            tile = single_leaf()
        if i == 11:
            for k in range(10):
                root = complex(512+uniform(-145, 145), 1022)
                twig(d, root, complex(uniform(155, 847), uniform(132, 560)), 8, 139, uniform(.68, 1.26))
        if i in [12, 13]:
            herb(d, i==13)
        if i == 14:
            sunflower(d)
        if i == 15:
            disk(d)
        tiles.append(tile)
    save_cutouts('sprays', tiles, 4)


def bark():
    """Periodic domain-warped ridges, crevices, exfoliated plates and patches of pale lichen."""
    size = 1024
    y, x = np.mgrid[:size,:size] / size

    def field(nx, ny, u=x, v=y):
        grid = noise.standard_normal((ny,nx))
        return map_coordinates(grid, (v*ny, u*nx), order=3, mode='grid-wrap')

    u = x + field(4,6)*.012 + field(11,12)*.0052 + field(37,31)*.0027 + field(98,99)*.0015
    f = lambda n, dy=1: field(n, max(4, round(n*dy)), u, y)
    coarse = f(18,.31)
    grain = f(94,.32)
    fine = f(263,.57)
    flake = f(26,.81) + f(78,.84)*.56 + f(160)*.36 + f(338)*.21
    pits = np.maximum(0, -1.04 - flake)
    crack = np.maximum(0, 1-abs(f(38,.4)+grain*.18)*3.6)
    crack *= np.clip(.52+.6*f(14,.36),0,1)
    chip = np.maximum(0, 1-abs(flake-.12)*2.9)
    flecks = noise.standard_normal((size,size))
    algae = f(6) + f(25)*.48 + flake*.26
    organic = f(14) + f(43)*.67 + f(88)*.35 + f(186)*.30 + fine*.36
    lichen = np.clip((organic-1.75)*6.7,0,1)
    patina = np.clip(organic-.8,0,.6)
    wood = 93 + 12*coarse + 15*grain + 7*fine + 10*flecks - 17*pits - 42*crack - 20*chip
    colors = np.dstack((wood+2-algae*3, wood-7+algae*2, wood-19-algae*2))
    colors += patina[:, :, None]*[18, 30, 22]
    palette = (154+flake*13+flecks*9)[:, :, None]+[-6, 11, 3]
    colors += (palette-colors)*lichen[:, :, None]
    height = .58*coarse+.16*grain+.068*fine+.022*flecks-.87*crack-.22*chip-.20*pits+.26*lichen
    dx = np.roll(height, 1, 1) - np.roll(height, -1, 1)
    dy = np.roll(height, -1, 0) - np.roll(height, 1, 0)
    normals = np.stack((dx, dy, np.full_like(dx, .74)), axis=-1)
    normals /= np.linalg.norm(normals, axis=-1, keepdims=True)
    write('bark', Image.fromarray(np.uint8(np.clip(colors, 0, 255))), 91)
    write('bark-normal', Image.fromarray(np.uint8(127.5*(1+normals))), 92)


def crown(seed, conifer):
    """Bake a distant tree impostor from the depth of irregular overlapping branch crowns."""
    size = 1024
    draw = Image.new('RGBA', (size, size))
    stroke = ImageDraw.Draw(draw)
    depth = np.full((size, size), -1e3)
    y, x = np.mgrid[:size,:size]
    noise = np.random.default_rng(seed)
    def rough(n):
        q = noise.standard_normal((n,n))
        return map_coordinates(q, (y*n/size, x*n/size), order=1, mode='grid-wrap')

    granular = rough(400)
    coarse = rough(39)
    medium = rough(106)
    shape = granular*2 + medium*4 + coarse*6
    def lobe(px, py, pz, sx, sy, sz):
        a, b = max(0, int(px-sx-23)), min(size, int(px+sx+23))
        c, e = max(0, int(py-sy-23)), min(size, int(py+sy+23))
        if b <= a or e <= c:
            return
        sq = np.s_[c:e,a:b]
        d = 1 - ((x[sq]-px)/sx)**2 - ((y[sq]-py)/sy)**2 + (granular[sq]*.25 + medium[sq]*.36)
        zz = np.where(d > 0, np.sqrt(np.maximum(d,0))*sz + pz, -1e3)
        depth[sq] = np.maximum(zz, depth[sq])

    lean = uniform(-48, 48)
    def trunk(t):
        return complex(512+lean*t+.22*lean*sin(6*t),1024-973*t)
    for i in range(18 if conifer else 13):
        line(stroke, [trunk(i/18), trunk((i+1)/18)], (60, 49, 38), (31 if not conifer else 58)*(1-i/18))
    if conifer:
        nadir = uniform(.11, .31)
        for i in range(270):
            t, a = i/270, 2.39996*i
            b = trunk(nadir+(1-nadir)*t)
            length = (1-t)**.6*uniform(228, 405)
            fall = (.058-.21*t+uniform(-.1, .18))*length
            vx, vz = cos(a)*length, sin(a)*length*.55
            line(stroke, [b, b+complex(vx, fall)], (57, 54, 30), 6)
            for j in range(8):
                s = (j+1)/8
                scale = 19*(1-t)**.63 + 27*(1-s) + 4
                q = b + complex(vx*s, fall*s+sin(s*pi)*uniform(5, 47)*(1-t))
                lobe(q.real, q.imag, vz*s, scale*uniform(1.49, 2.22), scale, scale)
    else:
        b = trunk(uniform(.14, .32))
        for i in range(88):
            a, radius = 2.39996*i, uniform(.11, 1)
            h = uniform(-1, 1)
            s = sqrt(1-h*h)
            p = trunk(.63) + complex(316*s*radius*cos(a), 224*h)
            z = 324*s*radius*sin(a)
            y0 = b+complex((p.real-b.real)*.4, (p.imag-b.imag)*.61)
            if i % 9 == 0:
                line(stroke, [b, y0], (66, 55, 41), 12)
                line(stroke, [y0, p], (75, 63, 45), 7)
            width = uniform(49, 118)
            for j in range(16):
                delta = rot(2.39*j)*width*uniform(.12,.83)
                k = width * uniform(.23,.68)
                lobe(p.real+delta.real, p.imag+delta.imag*.83, z+uniform(-39, 39), 1.26*k, k, k)
    exposed = depth > -500
    z = depth + shape
    sun = np.zeros_like(depth)
    for dist in [4, 12, 24, 51, 125, 206]:
        ray = np.roll(z, (dist, int(dist*.4)), (0,1)) - dist*.61
        sun += (ray < z)
    sun = np.clip((sun - .25)*.207, .0, 1.)**2
    sun *= 1.15-.35*x/size
    light = .45 + sun*.74 + np.clip(.65-y/size,-.3,.5)*.45 + .092*granular + .082*coarse
    rgb = light[:, :, None] * ([64, 93, 58] if conifer else [87, 117, 50])
    rgb += (1 - sun[:, :, None])*[-9, -7, 5]
    image = np.array(draw)
    image[exposed, :3] = np.uint8(np.clip(rgb[exposed], 0, 255))
    image[exposed, 3] = 255
    image[:6, :, 3] = 0
    image[:, :6, 3] = image[:, -6:, 3] = 0
    return Image.fromarray(image)


def woodland():
    rng.seed(1987)
    save_cutouts('woodland', [crown(i, i < 4) for i in range(8)], 2)


if __name__ == '__main__':
    foliage()
    bark()
    woodland()
