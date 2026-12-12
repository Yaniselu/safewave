"""
Builds SafeWave's detailed 1:1 festival site from the Nibiru 2026 site plan.

Input : tools/data/nibiru-2026-site.geojson, the georeferenced plan behind the official Nibiru 2026
        interactive map (surfaces, every structure with its footprint and height, trees, props),
        plus the existing OpenStreetMap basemap and demo festival file.
Output: frontend/projects/shared/assets/maps/costinesti-site.geojson   detailed site layer (2D + 3D)
        frontend/projects/shared/assets/maps/costinesti-walkways.json  routing network (paths only)
        backend/src/main/resources/demo/costinesti-walkways.json       same network, for the backend
        backend/src/main/resources/demo/festival-costinesti.json      zones and venues on the real plan
        frontend/projects/shared/assets/maps/costinesti-basemap.geojson  basemap minus what the plan replaces

Brand and vendor names are replaced with generic ones (e.g. "Pizza 2", "Bar 07"): this is a demo.
Usage: python3 tools/build_site.py
"""
import json, math, random, re, warnings
warnings.filterwarnings('ignore', category=DeprecationWarning)
from pathlib import Path

import numpy as np
from shapely.geometry import shape, mapping, Polygon, MultiPolygon, Point, LineString, box
from shapely.ops import unary_union, transform
from shapely import affinity

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "tools/data/nibiru-2026-site.geojson"
ASSETS = ROOT / "frontend/projects/shared/assets/maps"
DEMO = ROOT / "backend/src/main/resources/demo"

LAT0, LNG0 = 43.964672, 28.643956
KX = 111320 * math.cos(math.radians(LAT0)); KY = 111320.0
rnd = random.Random(2026)

def m_of(g): return transform(lambda x, y, z=None: ((x - LNG0) * KX, (y - LAT0) * KY), g)
def ll_of(g): return transform(lambda x, y, z=None: (LNG0 + x / KX, LAT0 + y / KY), g)
def r7(geom, nd=7):
    return json.loads(json.dumps(mapping(geom)), parse_float=lambda v: round(float(v), nd))

raw = json.load(open(SRC))["features"]
surfaces = [f for f in raw if f["properties"]["kind"] == "surface"]
structs = [f for f in raw if f["properties"]["kind"] == "building"]
props3d = [f for f in raw if f["properties"]["kind"] == "prop3d"]
points = {f["properties"]["id"]: f for f in raw if f["properties"]["kind"] in ("atm", "locker")}
for f in structs: f["m"] = m_of(shape(f["geometry"])).buffer(0)
for f in surfaces: f["m"] = m_of(shape(f["geometry"])).buffer(0)
S = {f["properties"]["id"]: f for f in structs}
def named(name): return next(f for f in structs if f["properties"].get("name") == name)

# ─────────────────────────────────────────────────────────────── categories and generic names
CAT_RULES = [
    ("stage", r"^(Scena 0[12]|Center Stage)$"),
    ("medical", r"^(Cort Medical|Medical)$"), ("police", r"^MAI$"), ("info", r"^(Help Desk|Receptie)$"),
    ("wc", r"^WC"), ("topup", r"^Top-up"), ("gate", r"^Poarta"), ("vending", r"^Vending"),
    ("tech", r"^(Tehnic|Depozitare|Backstage|Birou)"),
    ("bar", r"^(BAR \d+|B10|Ursus|Cocktail|Tuborg|Domeniile|Altos|Southside|Jagermeister|Red ?[Bb]ull|RedBull)"),
    ("coffee", r"^(KAF|Tanz|Pick Up Coffee|5 to Go|Daiana Dines|Book Zone)"),
    ("ride", r"^(Ferris Wheel|Parc de distrac|Enterprise|Fly Tower|Pendul|Rebound|Hook a Duck|Colours|Lobster|Ring Toss|Blockbuster|Basketball$|Alibaba)"),
    ("sport", r"^(Basketball Court|Padel Court|Energy Games)"),
    ("show", r"^(The Fool|Nibiru Space Theater|Art Area|Mina Square|Hype Play|Kent|House of Glo|Ultra VIP|Love Beach|BAR 16)"),
    ("shop", r"^(Made by Society|Signature|Noriel|Neovista|PORC|Bogas|YRW|ICE Concept|Eau Dubai|Flash Art|Secret Fashion|Modish|Party Shop|Lainer|FDA|Urban Braids|Maws|Codite|Waves|Girl Code|Hamza|Miniso|Florăria|Barner|GRM|Kamalion|Sound Waves|Aryo|Bump|Takis|Essence|Emag|Sprite|Oppo|Bumbu|Velo|Head&Shoulders|BT$|Lotto|StayFit|LIDL|ASAP|Kranz|Ruby|Buzz Over)"),
]
FOOD_KIND = [
    ("Pizza", r"Pizza|Domino"), ("Burgers", r"Burg"), ("Fried chicken", r"Chicken|KFC"), ("Tacos", r"Taco|Sombrero"),
    ("Gyros & shawarma", r"Gyros|Nikos|Doner|Shaorm|Pljeskavica"), ("Asian food", r"Noodle|Japanos|Bao"),
    ("Grill & BBQ", r"Mici|Rumenit|BBQ|Meat|Texas|Jambon|Transalpina"), ("Fries", r"Cartof"),
    ("Desserts", r"Waffle|Donut|Ice Cream|Cannol|Macaron|Baklava|Sweet|Popcorn|Vafe|Pokka|Panadrino|Krust|Bâlci"),
    ("Street food", r"."),
]
def category(f):
    p = f["properties"]; name = p.get("name") or ""; model = p.get("model")
    if model in ("stage", "wheel", "track", "skate", "perimeter", "vending", "dedicat") or (model or "").startswith("court"):
        return {"stage": "stage", "wheel": "ride", "track": "ride", "skate": "sport", "perimeter": "enclosure",
                "vending": "vending", "dedicat": "lot"}.get(model, "sport")
    if name == "Camping": return "camp"
    for cat, rx in CAT_RULES:
        if re.search(rx, name): return cat
    return "food"
for f in structs: f["cat"] = category(f)

def food_kind(name):
    return next(label for label, rx in FOOD_KIND if re.search(rx, name))

# ─────────────────────────────────────────────────────────────── the fenced site
rail = next(f for f in surfaces if f["properties"]["type"] == "sine")["m"]
rr = rail.minimum_rotated_rectangle
cs = list(rr.exterior.coords)
sides = sorted(((LineString([cs[i], cs[i + 1]]).length, i) for i in range(4)), reverse=True)
a_i = sides[0][1]
ra, rb = np.array(cs[a_i]), np.array(cs[a_i + 1])
rail_dir = (rb - ra) / np.linalg.norm(rb - ra)
def east_of_rail(p):
    v = np.array(p) - ra
    return (rail_dir[0] * v[1] - rail_dir[1] * v[0]) * (1 if rail_dir[1] > 0 else -1) < 0
camp = named("Camping")["m"]
inside_parts = [f["m"] for f in surfaces if f["properties"]["type"] != "sine" and east_of_rail(f["m"].centroid.coords[0])
                and f["m"].centroid.y < camp.bounds[1] - 5]
inside_parts += [f["m"] for f in structs if f["cat"] not in ("lot", "camp") and east_of_rail(f["m"].centroid.coords[0])]
site = unary_union([g.buffer(1.5) for g in inside_parts]).buffer(4).buffer(-5.5)
if site.geom_type == "MultiPolygon": site = max(site.geoms, key=lambda g: g.area)
site = Polygon(site.exterior).simplify(0.8)
print("site area m²:", round(site.area), "perimeter m:", round(site.length))

gates = {"Poarta Acces 1": named("Poarta Acces 1")["m"].centroid, "Poarta Acces 2": named("Poarta Acces 2")["m"].centroid}

# ─────────────────────────────────────────────────────────────── output builders
out = []
# The 3D scene for the three.js layers, in local metres (x east, y north, z up):
#   ground: [type, colour index or -1, ring, hole, ...]   flat surfaces, drawn in order
#   prisms: [colour index, base, top, emissive (0 lit, 1 glowing, 2 glass), ring, hole, ...]
#   inst:   typed instances (trees, planets, tents, cars, lamps, tables, ...), see SiteLayer
scene_pal = {}
ground, prisms = [], []
inst = {}
GROUND_TYPES = ["grass", "path", "plaza", "terrace", "concrete", "sand", "rail", "arena", "camp", "lot", "court"]
def pal(c): return scene_pal.setdefault(c, len(scene_pal))
def add(kind, *vals): inst.setdefault(kind, []).append([round(v, 2) if isinstance(v, float) else v for v in vals])
def polys(g):
    if g.is_empty: return []
    if g.geom_type == "Polygon": return [g]
    if hasattr(g, "geoms"): return [q for x in g.geoms for q in polys(x)]
    return []
def rings_of(poly):
    return [[round(v, 2) for xy in list(r.coords)[:-1] for v in xy] for r in [poly.exterior, *poly.interiors]]
def feat(geom_m, nd=7, **props):
    if geom_m.is_empty: return
    out.append({"type": "Feature", "properties": props, "geometry": r7(ll_of(geom_m), nd)})
    if props.get("k") == "s":
        for q in polys(geom_m):
            if q.area > 0.05: ground.append([GROUND_TYPES.index(props.get("t", "path")), pal(props["c"]) if props.get("c") else -1, *rings_of(q)])
def ext(geom_m, h, c, b=0.0, e=0):
    for q in polys(geom_m):
        if q.area > 0.01: prisms.append([pal(c), round(b, 2), round(h, 2), e, *rings_of(q)])

def octagon(x, y, r, n=8):
    return Polygon([(x + r * math.cos(2 * math.pi * i / n), y + r * math.sin(2 * math.pi * i / n)) for i in range(n)])
def rect(cx, cy, w, h, ang=0.0):
    p = box(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
    return affinity.rotate(p, ang, origin=(cx, cy), use_radians=True) if ang else p

def axes(poly):
    """Long-axis unit vector, short-axis unit vector, long and short side lengths of a footprint."""
    rr = poly.minimum_rotated_rectangle
    c = list(rr.exterior.coords)
    e1 = np.array(c[1]) - np.array(c[0]); e2 = np.array(c[2]) - np.array(c[1])
    if np.linalg.norm(e1) < np.linalg.norm(e2): e1, e2 = e2, e1
    L, Wd = np.linalg.norm(e1), np.linalg.norm(e2)
    return e1 / L, e2 / Wd, L, Wd

FACE = {"N": (0, 1), "S": (0, -1), "E": (1, 0), "W": (-1, 0)}

def sphere(x, y, r, z0, color, slices=9):
    for i in range(slices):
        z1 = -r + 2 * r * i / slices; z2 = -r + 2 * r * (i + 1) / slices
        zm = (z1 + z2) / 2
        rad = math.sqrt(max(0.0, r * r - zm * zm))
        if rad < 0.15: continue
        ext(octagon(x, y, rad, 14), z0 + r + z2, color, z0 + r + z1)

SURF = {"iarbă": "grass", "alee": "path", "piațetă": "plaza", "terasă": "terrace", "beton": "concrete", "nisip": "sand", "sine": "rail"}
for f in surfaces:
    feat(f["m"], k="s", t=SURF.get(f["properties"]["type"], "path"))

# Fence around the site with openings at the two gates.
fence = site.exterior.buffer(0.25)
for g in gates.values(): fence = fence.difference(g.buffer(9))
for part in getattr(fence, "geoms", [fence]):
    ext(part, 2.2, "#5b6070")

PALETTE = {
    "bar": "#c98a2b", "coffee": "#a8703f", "food": "#c4643a", "shop": "#b9508f", "show": "#7d5bd6", "sport": "#2f7f6f",
    "tech": "#4b505b", "wc": "#4f7896", "medical": "#d8455a", "police": "#3c64b4", "info": "#c6d93a", "topup": "#8fb03a",
    "gate": "#2fae7b", "vending": "#4e8fd0", "ride": "#d0577f",
}
ROOF = "#2b2f38"

def kiosk(f, cat):
    p = f["properties"]; g = f["m"]; h = float(p.get("height_m") or 3.6)
    col = PALETTE.get(cat, "#6b7080")
    ext(g, h - 0.3, col)
    rc = tuple(int(col[i:i + 2], 16) for i in (1, 3, 5)); dk = (0x22, 0x24, 0x2b)
    roof = "#%02x%02x%02x" % tuple(int(rc[i] * 0.55 + dk[i] * 0.45) for i in range(3))
    ext(g.buffer(0.35, join_style=2), h, roof, h - 0.3)
    ext(g.buffer(-0.5, join_style=2), h + 0.25, ROOF, h)                                         # roof units
    face = p.get("face")
    if face in FACE and g.area > 6:
        # Awning over the serving side.
        dx, dy = FACE[face]
        strip = affinity.translate(g, dx * 0.9, dy * 0.9).difference(g)
        ext(strip, 2.6, col, 2.2)
        ext(affinity.translate(g, dx * 0.3, dy * 0.3).difference(g), 1.05, "#d9d2c3")             # counter
        sign = affinity.translate(g, dx * 0.12, dy * 0.12).difference(g).intersection(g.buffer(0.2))
        ext(sign, h - 0.35, col, h - 0.95, e=1)                                                     # lit fascia
        q = np.array(g.centroid.coords[0]) + np.array(FACE[face]) * (math.sqrt(g.area) / 2 + 1.6)
        if rnd.random() < 0.55: add("bin", float(q[0] + rnd.uniform(-1.5, 1.5)), float(q[1] + rnd.uniform(-1.5, 1.5)))

def stage(f, height, toward, screen="#d6f33c"):
    g = f["m"]
    u, v, L, Wd = axes(g)
    c = np.array(g.centroid.coords[0])
    front = v if np.dot(np.array(toward) - c, v) > 0 else -v
    def at(a, b): return c + u * a + front * b
    def quad(a0, a1, b0, b1): return Polygon([tuple(at(a0, b0)), tuple(at(a1, b0)), tuple(at(a1, b1)), tuple(at(a0, b1))])
    hl, hw = L / 2, Wd / 2
    ext(quad(-hl, hl, -hw, hw), 1.8, "#22252d")                                    # deck
    ext(quad(-hl, hl, -hw, -hw + Wd * 0.18), height - 1.2, "#16181d", 1.8)          # back wall
    ext(quad(-hl * 0.72, hl * 0.72, -hw + Wd * 0.18, -hw + Wd * 0.18 + 0.35), height - 3, screen, 3.2, e=1)   # LED wall
    for sa in (-1, 1):
        for sb in (-1, 1):
            q = at(sa * (hl - 0.5), sb * (hw - 0.5))
            ext(rect(q[0], q[1], 0.8, 0.8), height - 1.2, "#a3a9b6")               # truss legs
    ext(quad(-hl - 0.6, hl + 0.6, -hw - 0.6, hw + 0.6), height, "#454b58", height - 1.2)  # roof
    trim = quad(-hl - 0.6, hl + 0.6, -hw - 0.6, hw + 0.6)
    ext(trim.exterior.buffer(0.18), height - 0.75, screen, height - 1.05, e=1)                 # LED trim around the roof
    for a_ in np.linspace(-hl + 2, hl - 2, max(3, int(L // 6))):                                # roof trusses
        ext(quad(a_ - 0.2, a_ + 0.2, -hw - 0.4, hw + 0.4), height + 0.35, "#a3a9b6", height)
    ext(quad(-hl, hl, -hw - 0.3, -hw), height - 1.3, "#2a2e37", 0.0)                            # scrim on the back
    for sa in (-1, 1):                                                              # side screens / PA towers
        q = at(sa * (hl + 2.2), hw * 0.4)
        ext(rect(q[0], q[1], 2.6, 2.6, math.atan2(u[1], u[0])), height * 0.78, "#14161b")
        ext(rect(q[0] + front[0] * 1.35, q[1] + front[1] * 1.35, 2.2, 0.25, math.atan2(u[1], u[0])), height * 0.74, screen, height * 0.3, e=1)
        # Hanging line arrays at the front corners.
        q = at(sa * (hl - 1.6), hw - 0.9)
        ext(rect(q[0], q[1], 1.1, 1.0, math.atan2(u[1], u[0])), height - 2.0, "#0f1014", height - 7.5)
    # Lighting truss along the front edge with fixtures, and moving beams for the show.
    ext(quad(-hl, hl, hw - 0.6, hw - 0.1), height - 1.3, "#a3a9b6", height - 1.8)
    for a in np.linspace(-hl * 0.85, hl * 0.85, 9):
        q = at(a, hw - 0.35)
        ext(rect(q[0], q[1], 0.45, 0.45), height - 1.8, "#fff6d8", height - 2.3, e=1)
    if height >= 13:
        cols = ["#d6f33c", "#ff5ad1", "#3d9bff", "#ffffff", "#ffb23d", "#9b7bff"]
        for i, a in enumerate(np.linspace(-hl * 0.8, hl * 0.8, 6)):
            q = at(a, hw - 0.35)
            add("beam", float(q[0]), float(q[1]), float(height - 2.2), float(front[0]), float(front[1]), pal(cols[i]), i)
    # Crowd barrier in front of the stage.
    ext(quad(-hl * 0.9, hl * 0.9, hw + 2.6, hw + 2.9), 1.1, "#c7ccd8")
    return front, c, L

def ferris(f):
    g = f["m"]; u, v, L, Wd = axes(g)
    c = np.array(g.centroid.coords[0])
    R = max(9.0, L / 2); hub = R + 2.2
    ext(rect(c[0], c[1], R * 1.3, 4.2, math.atan2(u[1], u[0])), 0.5, "#3a3e48")                 # base platform
    add("wheel", float(c[0]), float(c[1]), float(R), float(hub), float(u[0]), float(u[1]))

def tower(f, height, ring_r=0.0, color="#d0577f"):
    c = f["m"].centroid
    ext(octagon(c.x, c.y, 2.5), 1.2, "#3a3e48")
    ext(octagon(c.x, c.y, 0.7), height, "#c7ccd8")
    if ring_r:
        ext(octagon(c.x, c.y, ring_r, 16).difference(octagon(c.x, c.y, ring_r - 1.2, 16)), height * 0.55, color, height * 0.5)
    ext(octagon(c.x, c.y, 1.4), height + 1.2, color, height)

def court(f, kind):
    g = f["m"]
    color = {"court_b": "#24548a", "court_p": "#2a6fb8", "skate": "#3b3f8f", "track": "#5a3e6e"}[kind]
    feat(g, k="s", t="court", c=color)
    feat(LineString(g.exterior.coords), k="l", t="mark")
    if kind in ("court_b", "court_p"):
        u, v, L, Wd = axes(g); c = np.array(g.centroid.coords[0])
        line = LineString([tuple(c + v * Wd / 2), tuple(c - v * Wd / 2)])
        feat(line, k="l", t="mark")
        if kind == "court_p":
            ext(g.exterior.buffer(0.08), 3.0, "#9fd3ff", 0.0, e=2)
        else:
            for sg in (1, -1):
                q = c + u * sg * (L / 2 - 1.2)
                ext(rect(q[0], q[1], 0.3, 1.2), 3.3, "#d7dbe4")
    else:
        ext(g.exterior.buffer(0.2), 1.1, "#c7ccd8")

def enclosure(f, floor):
    g = f["m"]
    feat(g, k="s", t=floor)
    ring = g.exterior.buffer(0.3)
    for gate in gates.values(): ring = ring.difference(gate.buffer(6))
    # Leave crowd openings on the long sides.
    u, v, L, Wd = axes(g); c = np.array(g.centroid.coords[0])
    for sg in (1, -1):
        q = c + v * sg * Wd / 2
        ring = ring.difference(Point(q[0], q[1]).buffer(6))
        q = c + u * sg * L / 2
        ring = ring.difference(Point(q[0], q[1]).buffer(5))
    for part in getattr(ring, "geoms", [ring]):
        ext(part, 1.2, "#c7ccd8")

stage_fronts = {}
arena = named("Nibiru Arena")["m"]; beer = named("Beer Garden")["m"]
for f in structs:
    p = f["properties"]; name = p.get("name") or ""; cat = f["cat"]; model = p.get("model")
    if cat in ("lot", "camp"): continue
    if cat == "enclosure":
        enclosure(f, "arena" if name == "Nibiru Arena" else "terrace"); continue
    if cat == "stage":
        target = {"Scena 02": arena.centroid, "Scena 01": beer.centroid}.get(name, site.centroid)
        h = {"Scena 02": 17, "Center Stage": 13}.get(name, 9)
        stage_fronts[name] = stage(f, h, target.coords[0], "#d6f33c" if name != "Scena 01" else "#ffb23d"); continue
    if model == "wheel": ferris(f); continue
    if model in ("court_b", "court_p", "skate", "track"): court(f, model); continue
    if name == "Fly Tower": tower(f, 24, 5.5); continue
    if name == "Pendul": tower(f, 17, 0, "#ffb23d"); continue
    if name == "Enterprise":
        c = f["m"].centroid
        ext(octagon(c.x, c.y, 2), 4.5, "#c7ccd8")
        ext(octagon(c.x, c.y, 8, 20).difference(octagon(c.x, c.y, 6.6, 20)), 5.4, "#ff5ad1", 4.2); continue
    if name.startswith("LIDL Tower"):
        g = f["m"]; ext(g, 9.6, "#2c4fa3"); ext(g.buffer(-0.4), 10.4, "#ffd33d", 9.6); continue
    kiosk(f, cat)

# Planets, domes and trees.
biggest = max((f for f in props3d if f["properties"]["type"] == "sphere"), key=lambda f: float(f["properties"].get("height_m") or 0))
for f in props3d:
    p = f["properties"]; x, y = m_of(Point(f["geometry"]["coordinates"])).coords[0]
    t = p["type"]
    if t == "sphere":
        r = float(p.get("height_m") or 3) * 1.25
        add("planet", x, y, 0.5, r, pal(p.get("color") or "#c1440e"), 1 if f is biggest else 0)
    elif t == "dome":
        add("dome", x, y, float(p.get("height_m") or 6), pal(p.get("color") or "#f353e6"))
    elif t in ("tree", "tree2"):
        greens = ["#2f6b3a", "#2a5e34", "#376f3c", "#2d6440", "#3a7a42"] if t == "tree" else ["#23503a", "#1f4a35", "#295a3f"]
        add("tree", x, y, rnd.uniform(0.85, 1.25), 0 if t == "tree" else 1, pal(rnd.choice(greens)), rnd.randint(0, 359))

# Camping: rows of tents, a few big star tents, an aisle every six rows.
cg = camp
feat(cg, k="s", t="camp")
u, v, L, Wd = axes(cg); c = np.array(cg.centroid.coords[0]); ang = math.atan2(u[1], u[0])
TENTS = ["#e05a8a", "#3d9bff", "#ffb23d", "#2fae7b", "#d6f33c", "#b06ad8", "#f0f0f0", "#ff7a3d"]
row = 0
for b in np.arange(-Wd / 2 + 4, Wd / 2 - 3, 5.2):
    row += 1
    if row % 6 == 0: continue
    for a in np.arange(-L / 2 + 6, L / 2 - 5, 4.6):
        if abs(a) < 6 or abs(a - L / 4) < 4 or abs(a + L / 4) < 4: continue              # camping lanes
        q = c + u * (a + rnd.uniform(-0.5, 0.5)) + v * (b + rnd.uniform(-0.4, 0.4))
        if not cg.contains(Point(q[0], q[1]).buffer(2.2)) or rnd.random() < 0.18: continue
        w = rnd.choice([2.4, 2.8, 3.2]); col = rnd.choice(TENTS)
        add("tent", float(q[0]), float(q[1]), w, float(ang + rnd.uniform(-0.15, 0.15)), pal(col))
for a in (-L / 2 + 14, L / 2 - 14, 0):
    for b in (-Wd / 4, Wd / 4):
        q = c + u * a + v * b
        if cg.contains(Point(q[0], q[1]).buffer(6)):
            add("bigtent", float(q[0]), float(q[1]), 5.5, 4.6)

# Parking lots and the bus station: bays, parked cars, buses.
CARS = ["#d9dde5", "#22252c", "#7d8594", "#a33a3a", "#2f5aa8", "#e6e6e6", "#4a4f5a", "#8a6d3b"]
def lot(g, bus=False):
    feat(g, k="s", t="lot")
    u, v, L, Wd = axes(g); c = np.array(g.centroid.coords[0]); ang = math.atan2(u[1], u[0])
    pitch, depth = (4.2, 14) if bus else (2.6, 5.2)
    block = depth * 2 + 7
    for b0 in np.arange(-Wd / 2 + 6, Wd / 2 - block / 2, block):
        for side in (0, 1):
            b = b0 + side * (depth + 0.2)
            line_pts = []
            for a in np.arange(-L / 2 + 4, L / 2 - 4, pitch):
                q0 = c + u * a + v * b; q1 = q0 + v * depth
                seg = LineString([tuple(q0), tuple(q1)])
                if not g.contains(seg): continue
                line_pts.append(seg)
                if rnd.random() < (0.85 if bus else 0.34):
                    m = c + u * (a + pitch / 2) + v * (b + depth / 2)
                    if bus:
                        add("bus", float(m[0]), float(m[1]), float(ang), pal(rnd.choice(["#f2f2f2", "#ffd33d", "#3d9bff"])))
                    else:
                        add("car", float(m[0]), float(m[1]), float(ang + (math.pi if rnd.random() < 0.5 else 0)), pal(rnd.choice(CARS)))
            if line_pts:
                feat(unary_union(line_pts), nd=6, k="l", t="mark")
for name in ("Parking 1", "Parking 2"): lot(named(name)["m"])
lot(named("Bus Stop")["m"], bus=True)

# Street lamps along the paved paths (glow points at night).
paved = unary_union([f["m"] for f in surfaces if f["properties"]["type"] in ("alee", "piațetă", "terasă")])
lamps = []
for f in surfaces:
    if f["properties"]["type"] != "alee": continue
    ring_ = f["m"].exterior
    n = int(ring_.length // 24)
    for i in range(n):
        q = ring_.interpolate(i * 24)
        if site.contains(q) and all(q.distance(o) > 14 for o in lamps): lamps.append(q)
for q in lamps: feat(q, k="lamp"); add("lamp", q.x, q.y)
print("lamps:", len(lamps))

# ─────────────────────────────────────────────────────────────── small details
blocked = unary_union([f["m"].buffer(1.0) for f in structs if f["cat"] not in ("lot", "camp", "gate")])
grass_u = unary_union([f["m"] for f in surfaces if f["properties"]["type"] == "iarbă"]).intersection(site)
alleys = [f["m"] for f in surfaces if f["properties"]["type"] == "alee"]
theatre_c = named("Nibiru Space Theater")["m"].centroid
# Food court: picnic tables (half of them under parasols) on the terraces and plazas around the food stalls.
seat_ground = unary_union([f["m"] for f in surfaces if f["properties"]["type"] in ("terasă", "piațetă")]).intersection(site)
seat_ground = seat_ground.intersection(theatre_c.buffer(85)).difference(blocked.buffer(1.2)).buffer(-1.2)
UMB = ["#d6f33c", "#ff5ad1", "#f2f2f2", "#ffb23d", "#3d9bff"]
x0, y0, x1, y1 = seat_ground.bounds if not seat_ground.is_empty else (0, 0, 0, 0)
for gx in np.arange(x0, x1, 4.4):
    for gy in np.arange(y0, y1, 4.0):
        q = Point(gx + rnd.uniform(-0.4, 0.4), gy + rnd.uniform(-0.4, 0.4))
        if not seat_ground.contains(q) or rnd.random() < 0.35: continue
        add("table", q.x, q.y, rnd.choice([0.0, math.pi / 2]) + rnd.uniform(-0.12, 0.12), 0)
        if rnd.random() < 0.5: add("umbrella", q.x, q.y, pal(rnd.choice(UMB)))
# Beer garden: rows of long beer tables, keeping a strip clear in front of the stage.
bg = beer.buffer(-3).difference(Point(*stage_fronts["Scena 01"][1]).buffer(16))
bu, bv, bL, bW = axes(beer); bc = np.array(beer.centroid.coords[0]); bang = math.atan2(bu[1], bu[0])
for a in np.arange(-bL / 2, bL / 2, 3.4):
    for b in np.arange(-bW / 2, bW / 2, 2.6):
        q = bc + bu * a + bv * b
        if bg.contains(Point(q[0], q[1]).buffer(1.4)): add("table", float(q[0]), float(q[1]), float(bang), 1)
# String lights between nearby lamps over the food court and the beer garden.
glow_area = theatre_c.buffer(95).union(beer.buffer(10))
lit = [q for q in lamps if glow_area.contains(q)]
for i, a_ in enumerate(lit):
    near = sorted((a_.distance(b_), j) for j, b_ in enumerate(lit) if j > i and 10 < a_.distance(b_) < 30)
    for _, j in near[:2]: add("lights", a_.x, a_.y, lit[j].x, lit[j].y)
for k in range(5):                                          # festoons across the beer garden
    q0 = bc + bv * (-bW / 2 + 2) + bu * (-bL / 2 + bL * (k + 0.5) / 5); q1 = q0 + bv * (bW - 4)
    add("lights", float(q0[0]), float(q0[1]), float(q1[0]), float(q1[1]))
# Benches along the alleys and a bin every few benches.
benches = []
for poly in alleys:
    ring_ = poly.exterior
    for d in np.arange(10, ring_.length, 26):
        q = ring_.interpolate(d); q2 = ring_.interpolate(d + 1)
        tx, ty = q2.x - q.x, q2.y - q.y; n_ = math.hypot(tx, ty) or 1
        for sgn in (1, -1):
            o = Point(q.x - ty / n_ * 1.3 * sgn, q.y + tx / n_ * 1.3 * sgn)
            if grass_u.contains(o.buffer(0.9)) and not blocked.intersects(o) and all(o.distance(b) > 9 for b in benches):
                benches.append(o); add("bench", o.x, o.y, math.atan2(ty, tx) + (math.pi if sgn < 0 else 0))
                if len(benches) % 3 == 0: add("bin", o.x + tx / n_ * 1.3, o.y + ty / n_ * 1.3)
                break
# Shrubs and flower beds along the lawn edges.
FLOWERS = ["#d65a8a", "#e6c34a", "#b06ad8", "#f0f0f0"]
for poly in polys(grass_u):
    for r_ in [poly.exterior, *poly.interiors]:
        inner = r_
        for d in np.arange(0, inner.length, 5.5):
            q = inner.interpolate(d + rnd.uniform(-1, 1))
            c_ = poly.buffer(-1.4)
            if c_.is_empty: continue
            q = c_.exterior.interpolate(c_.exterior.project(q)) if c_.geom_type == "Polygon" else q
            if rnd.random() < 0.45 or blocked.intersects(q.buffer(0.8)): continue
            flower = rnd.random() < 0.18
            add("bush", q.x, q.y, rnd.uniform(0.7, 1.3) * (0.6 if flower else 1), pal(rnd.choice(FLOWERS) if flower else rnd.choice(["#2b5a33", "#24502e", "#336a3a", "#3d7341"])))
print("details:", {k: len(v) for k, v in inst.items()})

# ─────────────────────────────────────────────────────────────── walkway network (routing)
from skimage.morphology import skeletonize
from skimage.draw import polygon as draw_polygon
WALK_TYPES = ("alee", "piațetă", "terasă", "beton", "nisip")
walk = unary_union([f["m"] for f in surfaces if f["properties"]["type"] in WALK_TYPES])
# Access corridors the plan leaves out: Gate B → camping, and Gate A → Str. Henri Coandă → beach.
fest0 = json.load(open(DEMO / "festival-costinesti.json"))
beach_m = m_of(Polygon(next(z for z in fest0["zones"] if z["code"] == "BEACH_CLUB")["polygon"]))
g1, g2 = gates["Poarta Acces 1"], gates["Poarta Acces 2"]
from shapely.ops import nearest_points
camp_pt = nearest_points(camp, g1)[0]
beach_pt = nearest_points(beach_m, g2)[0]
corridors = [LineString([g1.coords[0], camp_pt.coords[0]]).buffer(2.4),
             LineString([g2.coords[0], beach_pt.coords[0]]).buffer(2.6)]
print("corridors: camping %.0f m, beach %.0f m" % (g1.distance(camp_pt), g2.distance(beach_pt)))
feat(corridors[0], k="s", t="path")   # the beach one follows town streets already on the basemap
walk = unary_union([walk] + corridors + [beach_m.buffer(-3)])
walk = unary_union([walk] + [named(n)["m"] for n in ("Parking 1", "Parking 2", "Bus Stop")] + [camp])
# Level crossing over the railway where the access paths meet it.
walk = unary_union([walk, rail.intersection(walk.buffer(4)).buffer(2)])
solid = unary_union([f["m"].buffer(0.5) for f in structs
                     if f["cat"] not in ("lot", "camp", "enclosure", "gate") and f["m"].area < 4000])
walk = walk.difference(solid).buffer(0.3).buffer(-0.3)
RES = 1.25
minx, miny, maxx, maxy = walk.bounds
nx_, ny_ = int((maxx - minx) / RES) + 3, int((maxy - miny) / RES) + 3
grid = np.zeros((ny_, nx_), dtype=bool)
def burn(poly, val=True):
    xs = [(x - minx) / RES + 1 for x, y in poly.exterior.coords]; ys = [(y - miny) / RES + 1 for x, y in poly.exterior.coords]
    rr_, cc_ = draw_polygon(ys, xs, grid.shape); grid[rr_, cc_] = val
    for hole in poly.interiors:
        xs = [(x - minx) / RES + 1 for x, y in hole.coords]; ys = [(y - miny) / RES + 1 for x, y in hole.coords]
        rr_, cc_ = draw_polygon(ys, xs, grid.shape); grid[rr_, cc_] = False
for part in getattr(walk, "geoms", [walk]): burn(part)
skel = skeletonize(grid)
def to_m(r, c_): return (minx + (c_ - 1) * RES, miny + (r - 1) * RES)
pix = set(zip(*np.nonzero(skel)))
NB = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
def nbrs(p): return [(p[0] + a, p[1] + b) for a, b in NB if (p[0] + a, p[1] + b) in pix]
deg = {p: len(nbrs(p)) for p in pix}
key = {p for p in pix if deg[p] != 2}
chains, seen = [], set()
for s in key:
    for n in nbrs(s):
        if (s, n) in seen: continue
        chain = [s, n]; prev, cur = s, n
        while cur not in key:
            nxt = [q for q in nbrs(cur) if q != prev]
            if not nxt: break
            prev, cur = cur, nxt[0]; chain.append(cur)
            if len(chain) > 20000: break
        seen.add((s, n)); seen.add((chain[-1], chain[-2]))
        chains.append(chain)
def clen(ch): return sum(math.dist(to_m(*ch[i]), to_m(*ch[i + 1])) for i in range(len(ch) - 1))
# Prune short dead-end spurs (skeleton noise in wide plazas).
for _ in range(3):
    ends = {}
    for ch in chains:
        for e in (ch[0], ch[-1]): ends[e] = ends.get(e, 0) + 1
    chains = [ch for ch in chains if not ((ends[ch[0]] == 1 or ends[ch[-1]] == 1) and clen(ch) < 9)]
nodes, index, edges = [], {}, set()
def node(pt):
    for k_ in (pt,):
        if k_ in index: return index[k_]
    index[pt] = len(nodes); nodes.append(pt); return index[pt]
for ch in chains:
    line = LineString([to_m(*p) for p in ch]).simplify(1.1)
    cs_ = list(line.coords)
    ids = [node((round(x, 1), round(y, 1))) for x, y in cs_]
    for a, b in zip(ids, ids[1:]):
        if a != b: edges.add((min(a, b), max(a, b)))
# Merge nodes closer than 2.2 m (junction clusters) with a union-find.
parent = list(range(len(nodes)))
def find(i):
    while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
    return i
from collections import defaultdict
cell = defaultdict(list)
for i, (x, y) in enumerate(nodes): cell[(int(x // 2.2), int(y // 2.2))].append(i)
for i, (x, y) in enumerate(nodes):
    cx_, cy_ = int(x // 2.2), int(y // 2.2)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for j in cell[(cx_ + dx, cy_ + dy)]:
                if j > i and math.dist(nodes[i], nodes[j]) < 2.2: parent[find(j)] = find(i)
roots = sorted({find(i) for i in range(len(nodes))})
remap = {r: k for k, r in enumerate(roots)}
nn = [nodes[r] for r in roots]
ee = {(min(remap[find(a)], remap[find(b)]), max(remap[find(a)], remap[find(b)])) for a, b in edges}
ee = {e for e in ee if e[0] != e[1]}
# Keep the largest connected component.
adj = defaultdict(set)
for a, b in ee: adj[a].add(b); adj[b].add(a)
best = set()
seen_n = set()
for s in range(len(nn)):
    if s in seen_n: continue
    comp, stack = set(), [s]
    while stack:
        q = stack.pop()
        if q in comp: continue
        comp.add(q); stack.extend(adj[q] - comp)
    seen_n |= comp
    if len(comp) > len(best): best = comp
order = sorted(best); rid = {o: i for i, o in enumerate(order)}
walk_nodes = [nn[o] for o in order]
walk_edges = sorted((rid[a], rid[b]) for a, b in ee if a in best and b in best)
# Shortcuts across the lawns: real visitors cut across the grass when the path goes the long way round.
import networkx as nx
# Split long straight edges so side paths and shortcuts can join them midway.
split = []
for a_, b_ in walk_edges:
    pa, pb = walk_nodes[a_], walk_nodes[b_]
    k = int(math.dist(pa, pb) // 15)
    prev = a_
    for t in range(1, k + 1):
        walk_nodes.append((pa[0] + (pb[0] - pa[0]) * t / (k + 1), pa[1] + (pb[1] - pa[1]) * t / (k + 1)))
        split.append((prev, len(walk_nodes) - 1)); prev = len(walk_nodes) - 1
    split.append((prev, b_))
walk_edges = split
G = nx.Graph()
for a_, b_ in walk_edges: G.add_edge(a_, b_, w=math.dist(walk_nodes[a_], walk_nodes[b_]))
grass = unary_union([f["m"] for f in surfaces if f["properties"]["type"] == "iarbă"]).intersection(site)
crossable = unary_union([walk, grass, site.buffer(-1.5)]).difference(solid)
shortcut = []
cellk = defaultdict(list)
for i, (x, y) in enumerate(walk_nodes): cellk[(int(x // 40), int(y // 40))].append(i)
for i, (x, y) in enumerate(walk_nodes):
    near = [j for dx in (-1, 0, 1) for dy in (-1, 0, 1) for j in cellk[(int(x // 40) + dx, int(y // 40) + dy)] if j > i]
    lens = None
    for j in near:
        d = math.dist(walk_nodes[i], walk_nodes[j])
        if d < 6 or d > 40: continue
        if lens is None: lens = nx.single_source_dijkstra_path_length(G, i, cutoff=150, weight="w")
        if lens.get(j, 1e9) < 1.7 * d: continue
        seg = LineString([walk_nodes[i], walk_nodes[j]])
        if crossable.contains(seg): shortcut.append((i, j))
for i, j in shortcut: G.add_edge(i, j, w=1.25 * math.dist(walk_nodes[i], walk_nodes[j]))
walk_edges = sorted(set(walk_edges)) + [[i, j, 1.25] for i, j in shortcut]
print("walk graph:", len(walk_nodes), "nodes", len(walk_edges), "edges, of which", len(shortcut), "lawn shortcuts (components dropped:", len(nn) - len(best), "nodes)")
walk_ll = [[round(LNG0 + x / KX, 7), round(LAT0 + y / KY, 7)] for x, y in walk_nodes]
graph = {"festival": "costinesti-summer-fest-2026", "nodes": walk_ll, "edges": walk_edges}
for target in (ASSETS / "costinesti-walkways.json", DEMO / "costinesti-walkways.json"):
    target.write_text(json.dumps(graph, separators=(",", ":")))

# ─────────────────────────────────────────────────────────────── zones
fest = json.load(open(DEMO / "festival-costinesti.json"))
old = {z["code"]: z for z in fest["zones"]}
def hull(*geoms, pad=0.0): return unary_union(list(geoms)).convex_hull.buffer(pad)
theatre = named("Nibiru Space Theater")["m"].centroid
food_core = [f["m"] for f in structs if f["cat"] in ("food", "coffee") and f["m"].centroid.distance(theatre) < 80]
food_area = hull(*food_core, pad=4).intersection(site)
amuse = hull(*[f["m"] for f in structs if f["cat"] == "ride" and f["m"].centroid.y > 120], pad=5)
planets = [m_of(Point(f["geometry"]["coordinates"])) for f in props3d if f["properties"]["type"] == "sphere"]
lawn = max((f["m"] for f in surfaces if f["properties"]["type"] == "iarbă"), key=lambda g: sum(g.contains(p) for p in planets) * 1e6 + g.area)
center_stage = named("Center Stage")["m"]
cs_front, cs_c, cs_L = stage_fronts["Center Stage"]
cs_zone = Point(*(np.array(cs_c) + cs_front * 32)).buffer(36).union(center_stage.buffer(4)).intersection(site)
ZDEF = [
    ("MAIN_STAGE", "Main Stage", "STAGE", arena.buffer(1),
     "The arena at the south of the park: the biggest stage, palm-tree plaza and VIP decks on both sides."),
    ("ARENA_STAGE", "Beer Garden Stage", "STAGE", beer.buffer(1),
     "Beer garden with its own stage in the north-west of the park: live bands, terraces and bars."),
    ("CENTRAL_STAGE", "Central Stage", "STAGE", cs_zone,
     "Open-air stage in the north-east corner, next to the zipline tower."),
    ("FOOD_CORNER", "Food Corner", "FOOD", food_area,
     "Food Corner: about 50 food stalls and coffee bars around the central gardens."),
    ("CHILL_ZONE", "Chill Garden", "CHILL", hull(*planets, pad=16).intersection(site),
     "Big lawn in the west of the park with the giant planets, hammocks and shade."),
    ("EXPERIENCE_ZONE", "Experience Zone", "CHILL", named("Hype Play")["m"].buffer(6),
     "Games hall, brand activations and the VIP terrace next to the arena."),
    ("AMUSEMENT", "Amusement Park", "CHILL", amuse,
     "Ferris wheel, drop tower, rides and fair games along the north fence."),
    ("NORTH_GATE", "Gate B · Parking & Camping", "ENTRANCE", gates["Poarta Acces 1"].buffer(22).intersection(site.buffer(14)),
     "Fast-lane entrance from the parking, bus station and camping, by the level crossing. Ticket and bag checks."),
    ("SOUTH_GATE", "Gate A · Town & Beach", "ENTRANCE", gates["Poarta Acces 2"].buffer(22).intersection(site.buffer(14)),
     "Fast-lane entrance from Costinești town and the beach (Str. Henri Coandă)."),
    ("SERVICES", "Medical Centre", "SERVICE", named("Cort Medical")["m"].buffer(6),
     "Field hospital with doctors and paramedics, next to the roller rink by the west fence."),
    ("CAMPING", "Festival Camping", "CAMPING", camp,
     "Official camping north of the park. Showers and 24/7 help desk."),
    ("PARKING", "Parking & Bus Station", "SERVICE",
     unary_union([named(n)["m"] for n in ("Parking 1", "Parking 2", "Bus Stop")]).convex_hull,
     "Car parks and the shuttle bus station across the railway. Arrivals peak before 21:00."),
]
# People each area holds comfortably (the crowd simulation's 100 %).
CAP = {"MAIN_STAGE": 22000, "ARENA_STAGE": 4000, "CENTRAL_STAGE": 8000, "FOOD_CORNER": 4500, "CHILL_ZONE": 3000,
       "EXPERIENCE_ZONE": 3500, "AMUSEMENT": 2500, "NORTH_GATE": 1800, "SOUTH_GATE": 2500, "SERVICES": 600, "CAMPING": 6000, "PARKING": 3000}
def ring_ll(g):
    if g.geom_type != "Polygon": g = max(g.geoms, key=lambda q: q.area)
    g = g.simplify(0.6)
    return [[round(LNG0 + x / KX, 6), round(LAT0 + y / KY, 6)] for x, y in g.exterior.coords]
zones = []
zone_geo = {}
for i, (code, name, kind, g, desc) in enumerate(ZDEF):
    c_ = g.centroid
    zones.append(dict(code=code, name=name, kind=kind, capacity=CAP[code], description=desc, polygon=ring_ll(g),
                      centerLat=round(LAT0 + c_.y / KY, 6), centerLng=round(LNG0 + c_.x / KX, 6), sortOrder=i))
    zone_geo[code] = g
beach = old["BEACH_CLUB"]; beach["sortOrder"] = len(zones); zones.append(beach)
zone_geo["BEACH_CLUB"] = m_of(Polygon(beach["polygon"]))
for z in zones: print(f"  {z['code']:16s} {z['name']:28s} cap {z['capacity']}")

def zone_for(pt):
    hits = [(g.area, code) for code, g in zone_geo.items() if g.contains(pt)]
    if hits: return min(hits)[1]
    near = min(((g.distance(pt), code) for code, g in zone_geo.items()), default=(1e9, None))
    return near[1] if near[0] < 45 else None

# ─────────────────────────────────────────────────────────────── venues
venues = []
def venue(kind, name, pt, desc=None, hours=None, footprint=None, height=0, zone=None):
    lng, lat = LNG0 + pt.x / KX, LAT0 + pt.y / KY
    v = dict(kind=kind, name=name, zone=zone or zone_for(pt), lat=round(lat, 6), lng=round(lng, 6), description=desc, openHours=hours, heightM=height)
    if footprint is not None: v["footprint"] = ring_ll(footprint)
    venues.append(v)
def front_point(name, d=4.0):
    f = named(name); g = f["m"]; face = f["properties"].get("face")
    c_ = g.centroid
    if face in FACE:
        dx, dy = FACE[face]; return Point(c_.x + dx * d, c_.y + dy * d)
    return c_
STAGE_NAMES = {"Scena 02": ("Main Stage", "Headliners from 22:00", "16:00 – 04:00", 17),
               "Center Stage": ("Central Stage", "Indie, electronic and live acts", "14:00 – 06:00", 13),
               "Scena 01": ("Beer Garden Stage", "Live bands and party sets", "18:00 – 04:00", 9)}
for sname, (vname, desc, hours, h) in STAGE_NAMES.items():
    venue("STAGE", vname, named(sname)["m"].centroid, desc, hours, None, h)
venue("STAGE", "Stand-up Comedy Tent", named("The Fool")["m"].centroid, "Stand-up comedy every hour", "17:00 – 01:00")
venue("MEDICAL", "Field Hospital", named("Cort Medical")["m"].centroid, "Doctors and paramedics, 24/7", "24/7")
venue("MEDICAL", "First Aid · Gate A", named("Medical")["m"].centroid, "Paramedic post by the south gate", "12:00 – 06:00")
for label, near in (("First Aid · Main Stage", Point(*(np.array(arena.centroid.coords[0]) + np.array([-25, 18])))),
                    ("Medical Caravan · Central", Point(*(np.array(cs_c) + cs_front * 18 + np.array([0, -14]))))):
    q = paved.boundary.interpolate(paved.boundary.project(near)) if not paved.contains(near) else near
    venue("MEDICAL", label, q, "Paramedic post", "16:00 – 05:00")
venue("INFO", "Help Desk", named("Help Desk")["m"].centroid, "Maps, lost & found, accessibility help", "12:00 – 06:00")
venue("INFO", "Tickets & Wristband Check-in", named("Receptie")["m"].centroid, "Swap your ticket for a wristband", "10:00 – 02:00")
venue("INFO", "Lost & Found · Gate B", Point(gates["Poarta Acces 1"].x + 8, gates["Poarta Acces 1"].y - 10), "Lost & found drop-off", "12:00 – 06:00")
for f in sorted((f for f in structs if f["cat"] == "topup"), key=lambda f: f["properties"]["name"]):
    n = f["properties"]["name"].split()[-1]
    venue("INFO", f"Cashless Top-up {n}", f["m"].centroid, "Top up your wristband", "12:00 – 05:00")
venue("INFO", "ATM", m_of(Point(points["atm"]["geometry"]["coordinates"])), "Cash machine")
for f in structs:
    if f["cat"] == "police":
        venue("SECURITY", "Police Post", f["m"].centroid, "Romanian Police on site")
for gname, label in (("Poarta Acces 1", "Gate B"), ("Poarta Acces 2", "Gate A")):
    venue("SECURITY", f"Security Control · {label}", Point(gates[gname].x + 3, gates[gname].y + 3), "Bag checks")
wcs = [f for f in structs if f["cat"] == "wc"]
for f in wcs: venue("TOILET", "Toilets", f["m"].centroid)
# Two more toilet blocks drawn on the printed 2026 plan (south of the Hype Play hall and by the arena VIP deck).
for near in (named("Hype Play")["m"].centroid, Point(arena.centroid.x - 40, arena.centroid.y + 6)):
    q = paved.boundary.interpolate(paved.boundary.project(Point(near.x, near.y + 20)))
    venue("TOILET", "Toilets", q)
water_spots = [arena.centroid, Point(*(np.array(cs_c) + cs_front * 24)), food_area.centroid, beer.centroid, hull(*planets).centroid]
for i, near in enumerate(water_spots):
    q = near if paved.contains(near) else paved.boundary.interpolate(paved.boundary.project(near))
    venue("WATER", "Water Refill", q, "Free drinking water")
bars = 0
for f in sorted(structs, key=lambda f: f["properties"].get("name") or ""):
    name = f["properties"].get("name") or ""; cat = f["cat"]; pt = front_point(name) if f["properties"].get("face") else f["m"].centroid
    if cat == "bar":
        m_ = re.match(r"BAR (\d+)", name)
        label = f"Bar {m_.group(1)}" if m_ else ("Wine Bar" if name.startswith("Domeniile") else "Cocktail Bar" if name.startswith(("Cocktail", "Altos", "Southside")) else "Beer Bar")
        venue("BAR", label, pt, None, "14:00 – 05:00")
    elif cat == "coffee":
        venue("FOOD", "Coffee & Snacks", pt, None, "10:00 – 04:00")
    elif cat == "food":
        venue("FOOD", food_kind(name), pt, None, "12:00 – 05:00")
# Number duplicate names ("Pizza 1", "Pizza 2") so each stall is distinct in lists and search.
from collections import Counter
cnt = Counter(v["name"] for v in venues if v["kind"] in ("FOOD", "BAR") and not v["name"].startswith("Bar "))
seq = Counter()
for v in venues:
    if v["kind"] in ("FOOD", "BAR") and cnt[v["name"]] > 1 and not v["name"].startswith("Bar "):
        seq[v["name"]] += 1; v["name"] = f"{v['name']} {seq[v['name']]}"
venue("CHARGING", "Phone Charging", Point(named("Help Desk")["m"].centroid.x - 4, named("Help Desk")["m"].centroid.y - 4), "Free phone charging")
for lid, label in (("locker1", "Lockers · Gate B"), ("locker2", "Lockers · Gate A")):
    venue("LOCKER", label, m_of(Point(points[lid]["geometry"]["coordinates"])), "Rent a locker with your wristband")
venue("ENTRANCE", "Gate B · Fast Lane", gates["Poarta Acces 1"], zone="NORTH_GATE")
venue("ENTRANCE", "Gate A · Fast Lane", gates["Poarta Acces 2"], zone="SOUTH_GATE")
# Emergency exits on the fence: north, east and south-west.
for label, toward in (("Emergency Exit North", (60, 400)), ("Emergency Exit East", (600, -20)), ("Emergency Exit South-West", (-200, -400))):
    q = site.exterior.interpolate(site.exterior.project(Point(*toward)))
    venue("EXIT", label, q, "Emergency exit")
venue("MEDICAL", "First Aid · Camping", camp.centroid, "Paramedic post", "24/7", zone="CAMPING")
venue("INFO", "Help Desk · Camping", Point(camp.centroid.x + 30, camp.centroid.y), "Camping help desk", "24/7", zone="CAMPING")
venue("TOILET", "Toilets", Point(camp.centroid.x - 60, camp.centroid.y), zone="CAMPING")
bc = zone_geo["BEACH_CLUB"].centroid
venue("MEDICAL", "First Aid · Beach", bc, "Lifeguards and first aid", "10:00 – 20:00", zone="BEACH_CLUB")
venue("BAR", "Beach Bar", Point(bc.x, bc.y + 60), None, "10:00 – 02:00", zone="BEACH_CLUB")
print("venues:", len(venues), Counter(v["kind"] for v in venues))

fest["zones"] = zones
fest["venues"] = venues
fest["festival"]["centerLat"] = round(LAT0 + site.centroid.y / KY, 6)
fest["festival"]["centerLng"] = round(LNG0 + site.centroid.x / KX, 6)
fest["festival"]["emergencyInfo"] = ("In a life-threatening emergency call 112 immediately. The Field Hospital by the west fence is staffed 24/7. "
                                     "Festival staff in orange vests can radio the control room from anywhere on site.")
(DEMO / "festival-costinesti.json").write_text(json.dumps(fest, ensure_ascii=False, indent=1))

# Walkways to the beach: from the south gate down Str. Henri Coandă to the sand.
# (kept in the site file as paths so the network and the drawing agree)

# ─────────────────────────────────────────────────────────────── site file + basemap cleanup
feat(site, k="site")
site_fc = {"type": "FeatureCollection", "attribution": "Site plan: Nibiru 2026 · © OpenStreetMap contributors", "features": out}
(ASSETS / "costinesti-site.geojson").write_text(json.dumps(site_fc, separators=(",", ":")))
scene_out = {"origin": [LNG0, LAT0], "groundTypes": GROUND_TYPES, "pal": list(scene_pal), "ground": ground, "prisms": prisms, "inst": inst}
(ASSETS / "costinesti-scene.json").write_text(json.dumps(scene_out, separators=(",", ":")))
print("scene: ground", len(ground), "prisms", len(prisms), "bytes", (ASSETS / "costinesti-scene.json").stat().st_size)
print("site features:", len(out), "bytes:", (ASSETS / "costinesti-site.geojson").stat().st_size)

bm = json.load(open(ASSETS / "costinesti-basemap.geojson"))
site_ll = ll_of(site.buffer(6))
keep = []
for f_ in bm["features"]:
    p = f_["properties"]; k = p.get("kind")
    if k in ("site", "plaza") or (k == "road" and p.get("tier") == "walk"): continue
    g = shape(f_["geometry"])
    if k in ("building", "green") and site_ll.intersection(g).area > 0.4 * g.area: continue
    if k == "road" and site_ll.contains(g): continue
    keep.append(f_)
bm["features"] = keep
(ASSETS / "costinesti-basemap.geojson").write_text(json.dumps(bm, separators=(",", ":")))
print("basemap features:", len(keep))
