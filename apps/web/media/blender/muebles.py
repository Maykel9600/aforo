"""Modela el mobiliario de Aforo y sus texturas. Todo sale de este archivo: no parte de ningún otro.

    blender --background --factory-startup --python muebles.py -- <carpeta de salida>

Convenciones:
- Metros. Lo que en la web mira hacia +Z aquí mira hacia -Y.
- Cada mueble es una sola malla. El color, el brillo y el metal salen de una paleta de 8 × 8 píxeles,
  así que todos comparten material y cada uno cuesta una sola llamada de dibujo.
- La sombra de contacto (oclusión) va en el color de los vértices.
- Mesa, pantallas, pizarra y ventana se estiran sin deformarse: la web separa sus mitades. Por eso
  ninguna lleva detalles sobre los ejes centrales.
"""

import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

OUT = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
OUT.mkdir(parents=True, exist_ok=True)

# nombre: (color sRGB, rugosidad, metal)
PALETTE = {
    "shell": ("41806f", 0.52, 0),
    "felt": ("1f5245", 0.95, 0),
    "steel": ("1b2422", 0.42, 0.35),
    "rubber": ("0e1413", 0.85, 0),
    "white": ("f1f3f0", 0.5, 0),
    "board": ("ffffff", 0.45, 0),
    "aluminium": ("c3c9c6", 0.34, 0.85),
    "black": ("0b100f", 0.3, 0),
    "glass": ("1c2a33", 0.08, 0.2),
    "oak": ("cba577", 0.55, 0),
    "oakdark": ("a87c4c", 0.6, 0),
    "clay": ("b9603f", 0.8, 0),
    "claydark": ("8a3a1f", 0.8, 0),
    "soil": ("33261d", 1, 0),
    "stem": ("6b5a3a", 0.85, 0),
    "leaf1": ("2f6a3f", 0.42, 0),
    "leaf2": ("3f8049", 0.42, 0),
    "leaf3": ("61994f", 0.45, 0),
    "red": ("b23a2a", 0.5, 0),
    "blue": ("2b4f8c", 0.5, 0),
    "fabric": ("e9ece9", 0.9, 0),
    "mesh": ("26302d", 0.95, 0),
}
CELLS = 8
OAK_TILE = 1.2  # metros que cubre la textura de roble


def cell_uv(color):
    index = list(PALETTE).index(color)
    return ((index % CELLS) + 0.5) / CELLS, ((index // CELLS) + 0.5) / CELLS


# --------------------------------------------------------------------------- texturas


def save_image(name, rgb, data=False):
    """rgb: alto × ancho × 3, en 0..1 y tal como debe quedar escrito en el archivo."""
    height, width, _ = rgb.shape
    image = bpy.data.images.new(name, width, height, alpha=False)
    image.colorspace_settings.name = "Non-Color" if data else "sRGB"
    pixels = np.ones((height, width, 4), dtype=np.float32)
    pixels[..., :3] = np.clip(rgb, 0, 1)
    image.pixels.foreach_set(pixels.ravel())
    image.filepath_raw = str(OUT / f"{name}.png")
    image.file_format = "PNG"
    image.save()
    return image


def srgb(code):
    return np.array([int(code[i : i + 2], 16) / 255 for i in (0, 2, 4)])


def palette_images():
    base = np.zeros((CELLS, CELLS, 3))
    surface = np.zeros((CELLS, CELLS, 3))
    for index, (code, rough, metal) in enumerate(PALETTE.values()):
        row, column = divmod(index, CELLS)
        base[row, column] = srgb(code)
        surface[row, column] = (1, rough, metal)
    return save_image("palette", base), save_image("surface", surface, data=True)


def periodic_noise(rng, size, stretch_x, stretch_y):
    """Ruido suave que casa consigo mismo por los cuatro lados. Media 0 y desviación 1."""
    spectrum = np.fft.fft2(rng.standard_normal((size, size)))
    fy = np.fft.fftfreq(size)[:, None] * stretch_y
    fx = np.fft.fftfreq(size)[None, :] * stretch_x
    noise = np.fft.ifft2(spectrum * np.exp(-(fx**2 + fy**2) / 2)).real
    return (noise - noise.mean()) / noise.std()


def grain(rng, size):
    """Veta de roble a lo largo de X: 0 oscuro, 1 claro."""
    broad = periodic_noise(rng, size, 1500, 70)
    rings = 0.5 + 0.5 * np.sin(broad * 5.5 + periodic_noise(rng, size, 700, 30) * 0.8)
    fibre = periodic_noise(rng, size, 340, 5)
    pores = np.clip(periodic_noise(rng, size, 130, 3) - 1.5, 0, 1)
    return np.clip(0.55 + 0.17 * (rings - 0.5) + 0.07 * fibre - 0.3 * pores, 0, 1)


def oak(value, dark="a8794a", light="dcb685"):
    return srgb(dark) + (srgb(light) - srgb(dark)) * value[..., None]


def floor_texture(veins, size=1024, plank=4, repeats=2):
    """Espiga: cada tabla mide `plank` anchos de largo. La baldosa son `repeats` periodos por lado."""
    rng = np.random.default_rng(7)
    cells = 2 * plank * repeats
    axis = (np.arange(size) + 0.5) / size * cells
    x, y = np.meshgrid(axis, axis)
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - i, y - j
    u = (i - j) % (2 * plank)
    flat = u < plank
    along = np.where(flat, u + fx, 2 * plank - 1 - u + fy)
    across = np.where(flat, fy, fx)
    anchor_x = np.where(flat, i - u, i) % cells
    anchor_y = np.where(flat, j, j - (2 * plank - 1 - u)) % cells
    board = anchor_y * cells + anchor_x + np.where(flat, 0, cells * cells)
    count = 2 * cells * cells
    shift_x, shift_y = rng.integers(0, size, (2, count))
    tone = rng.normal(0, 0.06, count)
    warmth = rng.normal(0, 0.007, count)
    scale = size / cells
    column = (along * scale * 0.9 + shift_x[board]).astype(int) % size
    row = (across * scale * 0.9 + shift_y[board]).astype(int) % size
    color = oak(np.clip(veins[row, column] + tone[board], 0, 1), "ab8a66", "dcc3a2")
    color += warmth[board][..., None] * np.array([1, 0, -1])
    edge = np.minimum.reduce([across, 1 - across, along, plank - along])
    groove = np.clip(edge / 0.035, 0, 1)[..., None]
    return color * (0.62 + 0.38 * groove)


# --------------------------------------------------------------------------- piezas


class Build:
    """Acumula piezas en una malla. `slot` 0 es la paleta y 1, el roble con veta."""

    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")

    def paint(self, faces, color, slot=0):
        at = cell_uv(color)
        for face in faces:
            face.smooth = True
            face.material_index = slot
            for loop in face.loops:
                loop[self.uv].uv = at

    def grain(self, faces, along="x"):
        for face in faces:
            face.smooth = True
            face.material_index = 1
            axis = max(range(3), key=lambda k: abs(face.normal[k]))
            for loop in face.loops:
                x, y, z = loop.vert.co
                a, b = {0: (y, z), 1: (x, z), 2: (x, y)}[axis]
                if along == "z" and axis != 2:
                    a, b = b, a
                loop[self.uv].uv = (a / OAK_TILE, b / OAK_TILE)

    def box(self, size, at, color, bevel=0.004, segments=2, grain=None):
        before = set(self.bm.faces)
        made = bmesh.ops.create_cube(self.bm, size=1)
        verts = made["verts"]
        bmesh.ops.scale(self.bm, vec=size, verts=verts)
        bmesh.ops.translate(self.bm, vec=at, verts=verts)
        if bevel:
            edges = {edge for vert in verts for edge in vert.link_edges}
            bmesh.ops.bevel(
                self.bm, geom=list(edges), offset=bevel, segments=segments, affect="EDGES", profile=0.5
            )
        # El bisel rehace también las caras planas: se buscan todas las nuevas.
        faces = set(self.bm.faces) - before
        self.bm.normal_update()
        if grain:
            self.grain(faces, grain)
        else:
            self.paint(faces, color)
        return faces

    def lathe(self, profile, color, sides=20, at=(0, 0), closed=True):
        """Gira un perfil (radio, altura) alrededor de Z."""
        rings = []
        for radius, z in profile:
            rings.append(
                [
                    self.bm.verts.new(
                        (
                            at[0] + radius * math.cos(2 * math.pi * k / sides),
                            at[1] + radius * math.sin(2 * math.pi * k / sides),
                            z,
                        )
                    )
                    for k in range(sides)
                ]
            )
        faces = []
        for low, high in zip(rings, rings[1:]):
            for k in range(sides):
                n = (k + 1) % sides
                faces.append(self.bm.faces.new((low[k], low[n], high[n], high[k])))
        if closed:
            faces.append(self.bm.faces.new(list(reversed(rings[0]))))
        self.paint(faces, color)
        return faces

    def tube(self, points, radius, color, sides=8, bend=0.0, taper=1.0, steps=4):
        """Tubo por una línea de puntos, con las esquinas redondeadas."""
        path = rounded(points, bend, steps)
        side = None
        rings = []
        for index, point in enumerate(path):
            before, after = path[max(index - 1, 0)], path[min(index + 1, len(path) - 1)]
            forward = (after - before).normalized()
            if side is None:
                side = forward.orthogonal().normalized()
            side = (side - forward * side.dot(forward)).normalized()
            up = forward.cross(side)
            r = radius * (1 + (taper - 1) * index / (len(path) - 1))
            rings.append(
                [
                    self.bm.verts.new(
                        point
                        + side * math.cos(2 * math.pi * k / sides) * r
                        + up * math.sin(2 * math.pi * k / sides) * r
                    )
                    for k in range(sides)
                ]
            )
        faces = []
        for low, high in zip(rings, rings[1:]):
            for k in range(sides):
                n = (k + 1) % sides
                faces.append(self.bm.faces.new((low[k], low[n], high[n], high[k])))
        faces.append(self.bm.faces.new(list(reversed(rings[0]))))
        faces.append(self.bm.faces.new(rings[-1]))
        self.paint(faces, color)

    def sheet(self, rows, color, thickness=0.0):
        """Superficie a partir de filas de puntos; con grosor, cierra también el canto."""
        height, width = len(rows), len(rows[0])
        grid = np.array([[tuple(p) for p in row] for row in rows])
        front = [[self.bm.verts.new(p) for p in row] for row in grid]
        faces = []
        for r in range(height - 1):
            for c in range(width - 1):
                faces.append(
                    self.bm.faces.new(
                        (front[r][c], front[r][c + 1], front[r + 1][c + 1], front[r + 1][c])
                    )
                )
        if thickness:
            normal = np.cross(np.gradient(grid, axis=1), np.gradient(grid, axis=0))
            normal /= np.linalg.norm(normal, axis=2, keepdims=True)
            back = [[self.bm.verts.new(p) for p in row] for row in grid - normal * thickness]
            for r in range(height - 1):
                for c in range(width - 1):
                    faces.append(
                        self.bm.faces.new(
                            (back[r][c], back[r + 1][c], back[r + 1][c + 1], back[r][c + 1])
                        )
                    )
            loop = (
                [(0, c) for c in range(width)]
                + [(r, width - 1) for r in range(1, height)]
                + [(height - 1, c) for c in range(width - 2, -1, -1)]
                + [(r, 0) for r in range(height - 2, 0, -1)]
            )
            for (r0, c0), (r1, c1) in zip(loop, loop[1:] + loop[:1]):
                faces.append(
                    self.bm.faces.new((front[r0][c0], back[r0][c0], back[r1][c1], front[r1][c1]))
                )
        self.paint(faces, color)

    def finish(self, name, materials, sharp=math.radians(38)):
        self.bm.normal_update()
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for material in materials:
            mesh.materials.append(material)
        mesh.set_sharp_from_angle(angle=sharp)
        item = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(item)
        modifier = item.modifiers.new("Normales", "WEIGHTED_NORMAL")
        modifier.keep_sharp = True
        with bpy.context.temp_override(
            object=item, active_object=item, selected_objects=[item], selected_editable_objects=[item]
        ):
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        return item


def rounded(points, radius, steps):
    points = [Vector(p) for p in points]
    if not radius:
        return points
    path = [points[0]]
    for before, corner, after in zip(points, points[1:], points[2:]):
        start = corner + (before - corner).normalized() * radius
        end = corner + (after - corner).normalized() * radius
        for step in range(steps + 1):
            t = step / steps
            path.append(start * (1 - t) ** 2 + corner * 2 * t * (1 - t) + end * t**2)
    path.append(points[-1])
    return path


def smooth_curve(points, t):
    """Catmull-Rom sobre puntos (fondo, altura, medio ancho, curvatura); t en 0..1."""
    points = np.array(points, dtype=float)
    span = t * (len(points) - 1)
    k = min(int(span), len(points) - 2)
    f = span - k
    p0, p1, p2, p3 = (points[min(max(k + d, 0), len(points) - 1)] for d in (-1, 0, 1, 2))
    return 0.5 * (
        2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f**2 + (3 * p1 - p0 - 3 * p2 + p3) * f**3
    )


# --------------------------------------------------------------------------- muebles


def chair():
    """Carcasa moldeada de una pieza, almohadilla de fieltro y dos patines de varilla."""
    # (hacia delante, altura, medio ancho, cuánto envuelven los lados)
    profile = [
        (0.225, 0.432, 0.205, -0.004),
        (0.195, 0.449, 0.218, 0.004),
        (0.110, 0.452, 0.226, 0.014),
        (0.000, 0.444, 0.228, 0.020),
        (-0.100, 0.440, 0.222, 0.026),
        (-0.165, 0.455, 0.206, 0.034),
        (-0.203, 0.505, 0.192, 0.040),
        (-0.222, 0.580, 0.196, 0.040),
        (-0.238, 0.670, 0.206, 0.036),
        (-0.253, 0.760, 0.206, 0.030),
        (-0.264, 0.822, 0.190, 0.024),
    ]

    def surface(t, s, lift=0.0):
        forward, height, half, wrap = smooth_curve(profile, t)
        ahead, behind = smooth_curve(profile, min(t + 0.01, 1)), smooth_curve(profile, max(t - 0.01, 0))
        tangent = np.array([ahead[0] - behind[0], ahead[1] - behind[1]])
        tangent /= np.linalg.norm(tangent)
        # La normal mira hacia quien se sienta: arriba en el asiento y adelante en el respaldo.
        normal = np.array([tangent[1], -tangent[0]])
        offset = wrap * abs(s) ** 2.4 + lift
        return Vector((half * s, -(forward + normal[0] * offset), height + normal[1] * offset))

    build = Build()
    rows = []
    ends = [0, 0.006, 0.02, 0.045, 0.08]
    for t in ends + list(np.linspace(0.13, 0.87, 13)) + [1 - e for e in reversed(ends)]:
        # Esquinas redondeadas en el borde delantero y arriba del respaldo.
        distance = min(t, 1 - t) / 0.08
        corner = 1 - 0.3 * (1 - math.sqrt(1 - (1 - min(distance, 1)) ** 2))
        rows.append([surface(t, s * corner) for s in np.linspace(-1, 1, 11)])
    build.sheet(rows, "shell", 0.009)

    pad = []
    for t in np.linspace(0.045, 0.43, 9):
        edge = min(t - 0.045, 0.43 - t) / 0.05
        corner = 1 - 0.16 * (1 - math.sqrt(1 - (1 - min(edge, 1)) ** 2))
        # Se hunde en la carcasa por los bordes: no hace falta canto.
        row = []
        for s in np.linspace(-1, 1, 9):
            rim = min(1, (1 - abs(s)) / 0.2, edge * 1.6)
            row.append(surface(t, s * 0.86 * corner, -0.003 + 0.015 * math.sqrt(max(rim, 0))))
        pad.append(row)
    build.sheet(pad, "felt")

    for side in (-1, 1):
        build.tube(
            [
                (side * 0.222, -0.215, 0.012),
                (side * 0.172, -0.120, 0.428),
                (side * 0.172, 0.105, 0.424),
                (side * 0.215, 0.225, 0.012),
            ],
            0.0095,
            "steel",
            sides=7,
            bend=0.045,
        )
        for y in (-0.215, 0.225):
            x = side * (0.222 if y < 0 else 0.215)
            build.lathe([(0.013, 0), (0.013, 0.016)], "rubber", sides=7, at=(x, y))
    for y in (-0.085, 0.075):
        build.tube([(-0.172, y, 0.424), (0.172, y, 0.424)], 0.008, "steel", sides=6)
    return build.finish("chair", [PAINT], math.radians(60))


def table():
    """Tablero de roble de 2 × 1 m con cantos redondeados y caballetes de acero."""
    build = Build()
    half_x, half_y, radius, top, thick = 1.0, 0.5, 0.055, 0.742, 0.030

    def ring(inset, z):
        verts = []
        r = radius - inset
        for quadrant, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for step in range(6):
                angle = math.pi / 2 * (quadrant + step / 5)
                verts.append(
                    build.bm.verts.new(
                        (
                            sx * (half_x - radius) + r * math.cos(angle),
                            sy * (half_y - radius) + r * math.sin(angle),
                            z,
                        )
                    )
                )
        return verts

    rings = [
        ring(0.012, top - thick),
        ring(0.0, top - thick + 0.012),
        ring(0.0, top - 0.004),
        ring(0.004, top),
    ]
    faces = [build.bm.faces.new(rings[-1]), build.bm.faces.new(list(reversed(rings[0])))]
    for low, high in zip(rings, rings[1:]):
        for k in range(len(low)):
            n = (k + 1) % len(low)
            faces.append(build.bm.faces.new((low[k], low[n], high[n], high[k])))
    build.bm.normal_update()
    build.grain(faces)

    under = top - thick
    for sx in (-1, 1):
        x = sx * 0.82
        build.tube(
            [(x, -0.43, 0.004), (x, -0.36, under - 0.018), (x, 0.36, under - 0.018), (x, 0.43, 0.004)],
            0.017,
            "steel",
            sides=8,
            bend=0.05,
        )
        for sy in (-1, 1):
            build.lathe([(0.021, 0), (0.021, 0.012)], "rubber", sides=8, at=(x, sy * 0.43))
            build.box((0.10, 0.05, 0.008), (x, sy * 0.26, under - 0.003), "steel", bevel=0)
    for sy in (-1, 1):
        build.box((1.64, 0.03, 0.03), (0, sy * 0.24, under - 0.026), "steel", bevel=0.003, segments=1)
    return build.finish("table", [PAINT, OAK])


def screen():
    """Marco de una pantalla de 1,80 × 1,0125 m. La imagen la pone la web."""
    build = Build()
    build.box((1.836, 0.034, 1.0485), (0, -0.045, 0), "black", bevel=0.006)
    for sx in (-1, 1):
        build.box((0.16, 0.03, 0.34), (sx * 0.4, -0.015, 0), "steel", bevel=0)
    return build.finish("screen", [PAINT])


def projection():
    """Pantalla de proyección enrollable de 1,80 × 1,0125 m con su caja y su contrapeso."""
    build = Build()
    build.box((1.98, 0.09, 0.09), (0, -0.05, 0.60), "white", bevel=0.012)
    build.box((1.88, 0.006, 1.12), (0, -0.05, 0.005), "black", bevel=0)
    build.box((1.90, 0.026, 0.032), (0, -0.05, -0.565), "aluminium", bevel=0.006)
    return build.finish("projection", [PAINT])


def projector():
    """Proyector de tiro ultracorto en su brazo de pared; el origen es el punto de anclaje."""
    build = Build()
    build.box((0.12, 0.014, 0.16), (0, -0.008, 0), "steel", bevel=0.003)
    build.box((0.05, 0.16, 0.04), (0, -0.09, 0.02), "steel", bevel=0.006)
    build.box((0.32, 0.20, 0.09), (0, -0.22, -0.03), "white", bevel=0.022, segments=3)
    build.box((0.13, 0.07, 0.012), (0, -0.17, -0.074), "glass", bevel=0.004)
    return build.finish("projector", [PAINT])


def camera_bar():
    """Barra de videoconferencia."""
    build = Build()
    build.box((0.62, 0.07, 0.075), (0, -0.045, 0), "mesh", bevel=0.026, segments=4)
    build.box((0.11, 0.012, 0.055), (0, -0.081, 0), "black", bevel=0.005)
    lens = build.lathe([(0.021, 0), (0.021, 0.008), (0.015, 0.010), (0.0, 0.007)], "glass", sides=16)
    verts = list({v for f in lens if f.is_valid for v in f.verts})
    bmesh.ops.transform(
        build.bm, matrix=Matrix.Translation((0, -0.086, 0)) @ Matrix.Rotation(math.pi / 2, 4, "X"), verts=verts
    )
    return build.finish("camera", [PAINT])


def speaker():
    """Altavoz de columna, de pared."""
    build = Build()
    build.box((0.05, 0.05, 0.16), (0, -0.025, 0), "steel", bevel=0.003)
    build.box((0.13, 0.12, 0.72), (0, -0.11, 0), "white", bevel=0.02, segments=3)
    build.box((0.098, 0.012, 0.67), (0, -0.168, 0), "mesh", bevel=0.005)
    return build.finish("speaker", [PAINT])


def board():
    """Pizarra de 1,80 × 1,10 m con marco de aluminio, bandeja y rotuladores."""
    build = Build()
    width, height = 1.8, 1.1
    build.box((width - 0.02, 0.014, height - 0.02), (0, -0.012, 0), "board", bevel=0)
    for sz in (-1, 1):
        build.box((width, 0.026, 0.026), (0, -0.015, sz * (height / 2 - 0.013)), "aluminium", bevel=0.004)
    for sx in (-1, 1):
        build.box((0.026, 0.026, height), (sx * (width / 2 - 0.013), -0.015, 0), "aluminium", bevel=0.004)
    build.box((0.62, 0.075, 0.012), (0, -0.055, -height / 2 + 0.004), "aluminium", bevel=0.004)
    for x, color in ((-0.2, "red"), (-0.06, "blue"), (0.08, "black")):
        build.box((0.115, 0.017, 0.017), (x, -0.062, -height / 2 + 0.019), color, bevel=0.006)
    build.box((0.10, 0.045, 0.03), (0.225, -0.06, -height / 2 + 0.026), "mesh", bevel=0.007)
    return build.finish("board", [PAINT])


def window():
    """Ventana de 1,50 × 2,00 m; el origen está en el centro del hueco y en la cara interior."""
    build = Build()
    width, height, bar, y = 1.5, 2.0, 0.05, 0.075
    for sz in (-1, 1):
        build.box((width, 0.06, bar), (0, y, sz * (height - bar) / 2), "steel", bevel=0.004)
    for sx in (-1, 1):
        build.box((bar, 0.06, height), (sx * (width - bar) / 2, y, 0), "steel", bevel=0.004)
        # Dos hojas: sus montantes quedan a ambos lados del centro.
        build.box((0.028, 0.045, height - 2 * bar), (sx * 0.017, y, 0), "steel", bevel=0.003)
        # Travesaño alto de cada hoja.
        build.box((width / 2 - bar, 0.04, 0.03), (sx * (width / 4 - 0.012), y, 0.48), "steel", bevel=0.003)
    build.box((width + 0.10, 0.15, 0.028), (0, -0.045, -height / 2 - 0.014), "oak", bevel=0.006)
    return build.finish("window", [PAINT])


def door():
    """Puerta de roble de 0,92 × 2,10 m; el origen está en el suelo."""
    build = Build()
    build.box((0.92, 0.036, 2.07), (0, -0.012, 1.041), "oak", bevel=0.004, grain="z")
    for sx in (-1, 1):
        build.box((0.07, 0.05, 2.12), (sx * 0.497, -0.014, 1.06), "white", bevel=0.005)
    build.box((1.064, 0.05, 0.07), (0, -0.014, 2.125), "white", bevel=0.005)
    build.tube(
        [(0.37, -0.028, 1.02), (0.37, -0.075, 1.02), (0.25, -0.075, 1.02)], 0.009, "steel", sides=8, bend=0.02
    )
    build.box((0.05, 0.01, 0.05), (0.37, -0.033, 1.02), "steel", bevel=0.004)
    return build.finish("door", [PAINT, OAK])


def plant():
    """Ficus en maceta de barro. Ocupa unos 0,70 m de ancho."""
    rng = random.Random(11)
    build = Build()
    build.lathe(
        [
            (0.120, 0.0),
            (0.132, 0.012),
            (0.168, 0.245),
            (0.176, 0.250),
            (0.182, 0.262),
            (0.184, 0.310),
            (0.178, 0.318),
            (0.162, 0.314),
            (0.158, 0.285),
        ],
        "clay",
        sides=24,
    )
    build.lathe([(0.160, 0.284), (0.09, 0.292), (0.0, 0.296)], "soil", sides=24, closed=False)

    def leaf(base, heading, pitch, length, color):
        """Hoja con nervio marcado que cae por su peso."""
        out = Vector((math.cos(heading), math.sin(heading), 0))
        side = Vector((-out.y, out.x, 0))
        rows = []
        position, angle = Vector(base), pitch
        steps = 6
        for step in range(steps + 1):
            t = step / steps
            half = length * 0.27 * (math.sin(math.pi * min(1, 0.06 + t * 0.94) ** 0.82)) ** 0.75
            up = -out * math.sin(angle) + Vector((0, 0, math.cos(angle)))
            rows.append([position + side * half * s + up * half * 0.42 * abs(s) for s in (-1, -0.5, 0, 0.5, 1)])
            position = position + (out * math.cos(angle) + Vector((0, 0, math.sin(angle)))) * (length / steps)
            angle -= 0.24
        build.sheet(rows, color)

    trunks = [
        [(0.015, 0.01, 0.28), (0.035, -0.01, 0.62), (0.01, 0.02, 0.98), (0.03, 0.0, 1.22)],
        [(-0.04, 0.03, 0.28), (-0.09, 0.055, 0.55), (-0.08, 0.075, 0.84)],
        [(0.01, -0.05, 0.28), (0.05, -0.11, 0.48), (0.05, -0.12, 0.70)],
    ]
    heading = 0.4
    for trunk in trunks:
        build.tube(trunk, 0.013, "stem", sides=6, bend=0.09, taper=0.45)
        path = [Vector(p) for p in trunk]
        length = path[-1].z - path[0].z
        count = max(6, round(length / 0.052))
        for index in range(count):
            t = 0.24 + 0.76 * index / (count - 1)
            span = t * (len(path) - 1)
            k = min(int(span), len(path) - 2)
            base = path[k].lerp(path[k + 1], span - k)
            heading += 2.39996 + rng.uniform(-0.25, 0.25)
            size = (0.31 - 0.11 * t) * rng.uniform(0.9, 1.1)
            color = "leaf3" if t > 0.9 else rng.choice(("leaf1", "leaf1", "leaf2"))
            leaf(base, heading, 0.35 + 0.75 * t + rng.uniform(-0.12, 0.12), size, color)
    return build.finish("plant", [FOLIAGE], math.radians(70))


# --------------------------------------------------------------------------- materiales y salida


def material(name, base, surface=None, roughness=0.5, nearest=True, double=False):
    made = bpy.data.materials.new(name)
    tree = made.node_tree
    shader = next(node for node in tree.nodes if node.type == "BSDF_PRINCIPLED")
    color = tree.nodes.new("ShaderNodeTexImage")
    color.image = base
    color.interpolation = "Closest" if nearest else "Linear"
    # El color de los vértices multiplica a la textura, igual que en la web.
    shade = tree.nodes.new("ShaderNodeVertexColor")
    shade.layer_name = "Shade"
    mix = tree.nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 1
    a, b = (socket for socket in mix.inputs if socket.type == "RGBA")
    tree.links.new(color.outputs["Color"], a)
    tree.links.new(shade.outputs["Color"], b)
    result = next(socket for socket in mix.outputs if socket.type == "RGBA")
    tree.links.new(result, shader.inputs["Base Color"])
    if surface:
        data = tree.nodes.new("ShaderNodeTexImage")
        data.image = surface
        data.interpolation = "Closest"
        split = tree.nodes.new("ShaderNodeSeparateColor")
        tree.links.new(data.outputs["Color"], split.inputs["Color"])
        tree.links.new(split.outputs["Green"], shader.inputs["Roughness"])
        tree.links.new(split.outputs["Blue"], shader.inputs["Metallic"])
    else:
        shader.inputs["Roughness"].default_value = roughness
    made.use_backface_culling = not double
    return made


def bake_shade(item, against):
    """Oclusión en los vértices, con el suelo o la pared donde se apoya el mueble."""
    scene = bpy.context.scene
    mesh = item.data
    layer = mesh.color_attributes.new("Shade", "FLOAT_COLOR", "POINT")
    mesh.color_attributes.active_color = layer
    mesh.color_attributes.render_color_index = mesh.color_attributes.active_color_index
    blocker = None
    if against:
        plane = bpy.data.meshes.new("Apoyo")
        if against == "floor":
            corners = [(-4, -4, -0.001), (4, -4, -0.001), (4, 4, -0.001), (-4, 4, -0.001)]
        else:
            corners = [(-4, 0.001, -4), (4, 0.001, -4), (4, 0.001, 4), (-4, 0.001, 4)]
        plane.from_pydata(corners, [], [(0, 1, 2, 3)])
        blocker = bpy.data.objects.new("Apoyo", plane)
        scene.collection.objects.link(blocker)
    for other in scene.collection.objects:
        other.select_set(other == item)
        other.hide_render = other not in (item, blocker)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    values = np.empty(len(mesh.vertices) * 4, dtype=np.float32)
    layer.data.foreach_get("color", values)
    values = values.reshape(-1, 4)
    # Suavizada: la luz de la escena ya pone parte de la sombra.
    # En la pared hay cantos metidos unos en otros, que saldrían negros: el mínimo es más alto.
    darkest = 0.32 if against == "floor" else 0.78
    shade = darkest + (1 - darkest) * np.clip(values[:, 0], 0, 1) ** 0.8
    values[:, :3] = shade[:, None]
    values[:, 3] = 1
    layer.data.foreach_set("color", values.ravel())
    if blocker:
        bpy.data.objects.remove(blocker)


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 96
scene.cycles.seed = 0
if scene.world is None:
    scene.world = bpy.data.worlds.new("Mundo")
scene.world.light_settings.distance = 0.4

palette_image, surface_image = palette_images()
veins = grain(np.random.default_rng(3), 1024)
save_image("floor", floor_texture(veins))
oak_image = save_image("oak", oak(veins, "b08a5f", "dcbc92")[::2, ::2])

PAINT = material("paint", palette_image, surface_image)
FOLIAGE = material("foliage", palette_image, surface_image, double=True)
OAK = material("oak", oak_image, roughness=0.5, nearest=False)

pieces = [
    (chair(), "floor"),
    (table(), "floor"),
    (plant(), "floor"),
    (door(), "wall"),
    (screen(), "wall"),
    (projection(), "wall"),
    (projector(), "wall"),
    (camera_bar(), "wall"),
    (speaker(), "wall"),
    (board(), "wall"),
    (window(), None),
]
for piece, against in pieces:
    bake_shade(piece, against)
    piece.data.calc_loop_triangles()
    low, high = (
        [round(f(v.co[k] for v in piece.data.vertices), 3) for k in range(3)] for f in (min, max)
    )
    print(f"PIEZA {piece.name}: {len(piece.data.loop_triangles)} triángulos, de {low} a {high}")
for item in scene.collection.objects:
    item.hide_render = False
    item.select_set(True)

bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "muebles.blend"))
bpy.ops.export_scene.gltf(
    filepath=str(OUT / "furniture.gltf"),
    export_format="GLTF_SEPARATE",
    export_yup=True,
    export_apply=True,
    export_vertex_color="ACTIVE",
    export_animations=False,
    export_cameras=False,
    export_lights=False,
)
print("LISTO")
