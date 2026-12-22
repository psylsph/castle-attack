"""Paint the game's tiling textures with numpy.

Usage: blender -b --factory-startup -P blender/scripts/textures.py

Writes public/assets/textures/<name>.jpg (colour) and <name>_n.jpg (normal).
Castle materials also get _damaged and _critical colour versions with cracks.
One tile covers one metre. Every texture wraps.
"""

import os

import bpy
import numpy as np

SIZE = 256
OUT = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "../../public/assets/textures"
)
V, U = np.mgrid[0:SIZE, 0:SIZE] / SIZE  # v runs up, u runs right


def noise(rng, cells_u, cells_v=None):
    """Smooth wrapping value noise in [0, 1]."""
    cells_v = cells_v or cells_u
    grid = rng.random((cells_v, cells_u))
    x, y = U * cells_u, V * cells_v
    xi, yi = x.astype(int), y.astype(int)
    fx, fy = x - xi, y - yi
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)

    def at(dx, dy):
        return grid[(yi + dy) % cells_v, (xi + dx) % cells_u]

    top = at(0, 1) * (1 - fx) + at(1, 1) * fx
    bottom = at(0, 0) * (1 - fx) + at(1, 0) * fx
    return bottom * (1 - fy) + top * fy


def fbm(rng, cells_u, cells_v=None, octaves=4):
    cells_v = cells_v or cells_u
    total = np.zeros((SIZE, SIZE))
    weight = 0.0
    for o in range(octaves):
        amp = 0.5**o
        total += noise(rng, cells_u * 2**o, cells_v * 2**o) * amp
        weight += amp
    return total / weight


def wrapped(d):
    """Shortest distance on a unit circle."""
    d = np.abs(d) % 1.0
    return np.minimum(d, 1.0 - d)


def smooth(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def rgb(r, g, b):
    return np.array([r, g, b], dtype=float) / 255.0


def tint(color, shade):
    return color[None, None, :] * shade[:, :, None]


def mix(a, b, mask):
    return a * (1 - mask[:, :, None]) + b * mask[:, :, None]


def cracks(rng, count, width, steps=26):
    """Mask (1 = crack) of jagged wrapping lines, some with a side branch."""
    best = np.ones((SIZE, SIZE))

    def walk(x, y, angle, n, w):
        for i in range(n):
            angle += rng.normal(0, 0.5)
            nx, ny = x + np.cos(angle) * 0.03, y + np.sin(angle) * 0.03
            for t in (0.0, 0.33, 0.66):
                px, py = x + (nx - x) * t, y + (ny - y) * t
                d = np.hypot(wrapped(U - px), wrapped(V - py))
                np.minimum(best, d / (w * (1.15 - i / n)), out=best)
            x, y = nx, ny
            if n > 12 and i == n // 3:
                walk(x, y, angle + rng.choice([-1.0, 1.0]), n // 2, w * 0.7)

    for _ in range(count):
        walk(rng.random(), rng.random(), rng.random() * 6.28, steps, width)
    return 1 - smooth(0.6, 1.0, best)


def save(name, color):
    pixels = np.ones((SIZE, SIZE, 4), dtype=np.float32)
    pixels[:, :, :3] = np.clip(color, 0, 1)
    image = bpy.data.images.new(name, SIZE, SIZE)
    image.pixels.foreach_set(pixels.ravel())
    image.file_format = "JPEG"
    image.save(filepath=os.path.join(OUT, f"{name}.jpg"), quality=86)
    bpy.data.images.remove(image)


def save_normal(name, height, strength):
    du = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dv = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-du, -dv, np.ones_like(du)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    save(f"{name}_n", n * 0.5 + 0.5)


def masonry(rng, base, mortar, rows=3):
    """Irregular coursed stonework. Returns colour and height."""
    row = np.minimum((V * rows).astype(int), rows - 1)
    fv = V * rows - row
    height = np.zeros((SIZE, SIZE))
    shade = np.zeros((SIZE, SIZE))
    warm = np.zeros((SIZE, SIZE))
    edge_noise = (fbm(rng, 8) - 0.5) * 0.05
    for r in range(rows):
        n = 2 if r % 2 else 3
        joints = np.sort(
            (np.arange(n) + rng.uniform(-0.12, 0.12, n)) / n + r * 0.17
        ) % 1.0
        joints.sort()
        for j in range(n):
            left = joints[j]
            width = (joints[(j + 1) % n] - left) % 1.0
            x = (U - left) % 1.0
            inside = (row == r) & (x < width)
            du = np.minimum(x, width - x)
            dv = np.minimum(fv, 1 - fv) / rows
            # Rounded-corner distance to the mortar line.
            c = 0.05
            corner = c - np.hypot(np.maximum(c - du, 0), np.maximum(c - dv, 0))
            d = np.minimum(np.minimum(du, dv), corner) + edge_noise
            height = np.where(inside, smooth(0.006, 0.045, d), height)
            shade = np.where(inside, rng.uniform(0.86, 1.12), shade)
            warm = np.where(inside, rng.uniform(-0.04, 0.05), warm)
    grain = fbm(rng, 6, octaves=5)
    stone = tint(base, shade * (0.78 + 0.44 * grain))
    stone[:, :, 0] += warm
    stone[:, :, 2] -= warm
    color = mix(tint(mortar, 0.8 + 0.4 * grain), stone, height)
    # Lighter upper lips read as chiselled edges at a distance.
    lip = height * (1 - height) * 4 * (fv > 0.5)
    color += (lip * 0.10)[:, :, None]
    return color, height * 0.8 + grain * 0.35


def wood(rng, base, planks):
    """Grain along u. `planks` gaps across v; 0 for a solid beam."""
    streak = fbm(rng, 2, 40, octaves=3)
    broad = fbm(rng, 2, 6, octaves=3)
    shade = 0.62 + 0.4 * streak + 0.32 * broad
    height = streak * 0.5
    color = tint(base, shade)
    if planks:
        index = (V * planks).astype(int)
        shades = rng.uniform(0.84, 1.14, planks + 1)
        f = V * planks - index
        gap = 1 - smooth(0.02, 0.08, np.minimum(f, 1 - f))
        color = color * shades[index][:, :, None]
        color = mix(color, tint(base * 0.28, np.ones_like(gap)), gap)
        height = height * (1 - gap) + (1 - gap)
        for p in range(planks):  # nail heads at both ends
            for u in (0.06, 0.94):
                d = np.hypot(wrapped(U - u), V - (p + 0.5) / planks)
                nail = 1 - smooth(0.009, 0.014, d)
                color = mix(color, np.full_like(color, 0.16), nail)
    return color, height


def with_damage(rng, name, color, crack_color, base_count):
    save(name, color)
    dark = np.broadcast_to(crack_color, color.shape)
    light = cracks(rng, base_count, 0.011)
    heavy = np.maximum(light, cracks(rng, base_count * 2, 0.018))
    save(f"{name}_damaged", mix(color * 0.9, dark, light))
    save(f"{name}_critical", mix(color * 0.74, dark, heavy))


def main():
    os.makedirs(OUT, exist_ok=True)
    rng = np.random.default_rng(11)

    color, height = masonry(rng, rgb(196, 184, 163), rgb(120, 108, 92))
    with_damage(rng, "stone", color, rgb(38, 31, 26), 3)
    save_normal("stone", height, 3.0)

    # Reinforced stone: darker blocks framed by a riveted iron strap.
    color, height = masonry(rng, rgb(146, 144, 142), rgb(84, 80, 78), rows=2)
    d = np.minimum(wrapped(U), wrapped(V))
    strap = 1 - smooth(0.075, 0.085, d)
    iron = tint(rgb(86, 88, 96), 0.75 + 0.5 * fbm(rng, 10))
    color = mix(color, iron, strap)
    height = np.where(strap > 0.5, 1.35, height)
    for k in np.arange(8) / 8 + 0.0625:
        for du, dv in ((U - k, V - 0.04), (U - k, V + 0.04 - 1), (U - 0.04, V - k), (U + 0.04 - 1, V - k)):
            rivet = 1 - smooth(0.012, 0.018, np.hypot(wrapped(du), wrapped(dv)))
            color += (rivet * 0.22)[:, :, None]
            height += rivet * 0.4
    with_damage(rng, "reinforced_stone", color, rgb(26, 23, 22), 3)
    save_normal("reinforced_stone", height, 3.0)

    color, height = wood(rng, rgb(190, 122, 66), planks=4)
    with_damage(rng, "wood", color, rgb(52, 28, 14), 3)
    save_normal("wood", height, 2.0)

    color, height = wood(rng, rgb(176, 110, 58), planks=0)
    save("timber", color)
    save_normal("timber", height, 2.0)

    # Iron plate: quarters with rivets.
    grain = fbm(rng, 12)
    seam = 1 - smooth(0.008, 0.02, np.minimum(wrapped(U * 2), wrapped(V * 2)) / 2)
    color = tint(rgb(104, 108, 118), 0.7 + 0.55 * grain) * (1 - 0.55 * seam)[:, :, None]
    height = grain * 0.25 - seam
    for u in (0.06, 0.44, 0.56, 0.94):
        for v in (0.06, 0.44, 0.56, 0.94):
            rivet = 1 - smooth(0.014, 0.022, np.hypot(U - u, V - v))
            color += (rivet * 0.2)[:, :, None]
            height += rivet * 0.8
    with_damage(rng, "iron", color, rgb(18, 18, 22), 3)
    save_normal("iron", height, 2.0)

    # Leaded glass: diamond panes.
    a, b = (U + V) * 3, (U - V) * 3
    lead = 1 - smooth(0.05, 0.09, np.minimum(wrapped(a), wrapped(b)))
    pane = (np.floor(a) * 7 + np.floor(b) * 13) % 5 / 5
    color = tint(rgb(150, 205, 226), 0.85 + 0.25 * pane)
    color = mix(color, np.broadcast_to(rgb(62, 64, 70), color.shape), lead)
    with_damage(rng, "glass", color, rgb(240, 250, 255), 5)
    save_normal("glass", lead, 1.5)

    # Roof tiles: overlapping scallops, v up the slope.
    rows = 6
    row = (V * rows).astype(int)
    fv = V * rows - row
    x = (U * rows + (row % 2) * 0.5) % 1.0
    curve = 0.32 * (2 * np.abs(x - 0.5)) ** 2.2
    body = smooth(curve - 0.02, curve + 0.10, fv)
    cell = ((U * rows + (row % 2) * 0.5).astype(int) % rows) * 5 + row * 11
    tones = rng.uniform(0.8, 1.18, 200)[cell]
    color = tint(rgb(203, 84, 52), tones * (0.8 + 0.35 * fbm(rng, 8)))
    color *= (0.45 + 0.55 * body)[:, :, None] * (1.12 - 0.3 * fv)[:, :, None]
    save("rooftile", color)
    save_normal("rooftile", body * (1 - 0.7 * fv), 2.0)

    # Neutral ground: tinted per environment, so it must average mid-light.
    patch = fbm(rng, 4, octaves=6)
    blades = fbm(rng, 48, 48, octaves=2)
    save("ground", tint(rgb(255, 255, 255), 0.62 + 0.3 * patch + 0.22 * blades))

    grain = fbm(rng, 5, octaves=5)
    save("rock", tint(rgb(255, 250, 242), 0.45 + 0.7 * grain))
    save_normal("rock", grain, 5.0)
    print("TEXTURES", len(os.listdir(OUT)))


main()
