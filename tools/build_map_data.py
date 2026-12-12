"""
Builds the demo map data for SafeWave from Overture Maps extracts (OpenStreetMap-derived).

Inputs : Overture GeoJSON-ish extracts (water, land, land_use, segment, building) for Costinești.
Outputs: - backend demo festival layout (zones + venues) on the real festival grounds
         - a stylized basemap GeoJSON rendered by the apps (works offline, no tile server)

Data © OpenStreetMap contributors, Overture Maps Foundation (ODbL).
Usage: python3 tools/build_map_data.py <extracts_dir>
"""
import json, math, sys
from pathlib import Path
from shapely.geometry import shape, mapping, box, Polygon, Point
from shapely.ops import unary_union
from shapely.affinity import rotate

SRC = Path(sys.argv[1])
ROOT = Path(__file__).resolve().parents[1]
CLIP = box(28.630, 43.952, 28.662, 43.974)

def load(name): return json.load(open(SRC / f"{name}.json"))
def r6(geom): return json.loads(json.dumps(mapping(geom)), parse_float=lambda x: round(float(x), 6))

# ---------- basemap ----------
features = []
def add(kind, geom, **props):
    geom = geom.intersection(CLIP)
    if geom.is_empty: return
    features.append({"type": "Feature", "properties": {"kind": kind, **props}, "geometry": r6(geom)})

water = load("water")
ocean = unary_union([shape(o["geometry"]) for o in water if o["subtype"] == "ocean"])
add("sea", ocean.buffer(0))
for o in water:
    if o["subtype"] == "water": add("lake", shape(o["geometry"]), name=o["name"])
for o in load("land"):
    if o["class"] == "beach": add("sand", shape(o["geometry"]))
    elif o["class"] == "forest": add("green", shape(o["geometry"]))
for o in load("land_use"):
    if o["class"] in ("park", "grass", "garden", "meadow", "pitch", "playground"): add("green", shape(o["geometry"]))
    elif o["class"] in ("camp_site",): add("green", shape(o["geometry"]))
for o in load("segment"):
    if o["subtype"] == "rail":
        add("rail", shape(o["geometry"])); continue
    if o["subtype"] != "road": continue
    cls = o["class"]
    tier = "major" if cls in ("trunk", "primary", "secondary", "tertiary") else ("path" if cls in ("footway", "path", "pedestrian", "steps", "cycleway", "track") else "minor")
    add("road", shape(o["geometry"]), tier=tier, name=o["name"])
for o in load("building"):
    g = shape(o["geometry"]).simplify(0.000004)
    h = o.get("height") or 7
    add("building", g, h=round(min(float(h), 40), 1))

basemap = {"type": "FeatureCollection",
           "attribution": "© OpenStreetMap contributors · Overture Maps Foundation",
           "features": features}
out_map = ROOT / "frontend/projects/shared/assets/maps/costinesti-basemap.geojson"
out_map.write_text(json.dumps(basemap, separators=(",", ":")))
print("basemap features:", len(features), "bytes:", out_map.stat().st_size)

# ---------- festival layout ----------
# The grounds are the park mapped in OSM as "Nibiru" (between the Costinești railway and
# Str. Emil Costinescu). The layout follows the public site plans the park's organisers publish
# for Nibiru and Beach, Please!: same entrances, stages, food corner, camping and parking, with
# generic names and our own drawing. Positions are taken in "plan pixels" on a 1920 px-wide
# plan that is rotated so the railway runs vertically, then georeferenced against OSM:
#   frame angle -21.5°, 0.5 m per plan pixel, plan (775, 200) = west/north fence corner.
import random
lu = load("land_use")
SITE = next(shape(o["geometry"]) for o in lu if o.get("name") == "Nibiru")
ANG = -21.5
M_LNG = 111320 * math.cos(math.radians(43.964)); M_LAT = 110540
CX, CY = SITE.centroid.x, SITE.centroid.y
SCALE = 0.5

def frame_to_lnglat(dx, dy):
    a = math.radians(ANG)
    ex, ny = dx * math.cos(a) - dy * math.sin(a), dx * math.sin(a) + dy * math.cos(a)
    return CX + ex / M_LNG, CY + ny / M_LAT

def P(px, py):
    """Plan pixel -> (lng, lat)."""
    return frame_to_lnglat(-245 + (px - 775) * SCALE, 215 - (py - 200) * SCALE)

def poly(pts): return Polygon([P(x, y) for x, y in pts])
def rectp(cx, cy, w, h, rot=0):
    """Rectangle centred on a plan pixel; w/h in plan pixels; rot in degrees (clockwise on the plan)."""
    r = math.radians(rot); out = []
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        x, y = sx * w / 2, sy * h / 2
        out.append((cx + x * math.cos(r) - y * math.sin(r), cy + x * math.sin(r) + y * math.cos(r)))
    return poly(out)
def ellp(cx, cy, rx, ry, n=56):
    return poly([(cx + rx * math.cos(t), cy + ry * math.sin(t)) for t in (i * 2 * math.pi / n for i in range(n))])

def ring(p):
    p = p.buffer(0)
    if p.geom_type == "MultiPolygon": p = max(p.geoms, key=lambda q: q.area)
    p = p.simplify(0.000003)
    return [[round(x, 6), round(y, 6)] for x, y in p.exterior.coords]

# ---- decorative site-plan layers (drawn by the map's "plan" theme) ----
rnd = random.Random(7)
LAWNS = [
    poly([(800, 540), (865, 522), (960, 470), (1172, 470), (1182, 620), (1178, 900), (800, 900)]),   # Main Stage lawn
    poly([(1245, 505), (1385, 498), (1392, 690), (1250, 692)]),                                    # central garden
    poly([(1480, 600), (1560, 560), (1600, 640), (1530, 690)]),                                    # east garden
    poly([(780, 205), (1185, 200), (1185, 240), (780, 250)]),                                      # north verge
]
for g in LAWNS: add("green", g)   # the 3D scene grows grass and trees on "green" areas
# Plazas / promenades inside the grounds (cream), stage aprons and the food-corner fan.
for g in [ellp(1290, 745, 125, 100), ellp(1545, 420, 115, 75), poly([(1260, 380), (1470, 300), (1600, 470), (1470, 560), (1300, 560)])]:
    add("plaza", g)

def tree(px, py, r=None):
    add("tree", Point(*P(px, py)), r=round(r or rnd.uniform(2.6, 4.6), 1))
def tree_line(pts, step=14, jitter=5, offset=0):
    line = [(x, y) for x, y in pts]
    for (x1, y1), (x2, y2) in zip(line, line[1:]):
        n = max(1, int(math.hypot(x2 - x1, y2 - y1) / step))
        for i in range(n):
            t = i / n
            tree(x1 + (x2 - x1) * t + rnd.uniform(-jitter, jitter) + offset, y1 + (y2 - y1) * t + rnd.uniform(-jitter, jitter))
tree_line([(790, 215), (1180, 210)], 11)            # north fence, west part
tree_line([(790, 228), (1180, 224)], 13)
tree_line([(1190, 262), (1770, 262)], 11)           # north fence, east part
tree_line([(1190, 276), (1770, 276)], 14)
tree_line([(785, 260), (785, 905)], 10)             # west fence (railway side)
tree_line([(798, 540), (798, 905)], 12)
tree_line([(1770, 300), (1770, 860)], 10)           # east fence
tree_line([(1756, 300), (1756, 860)], 13)
tree_line([(800, 915), (1640, 918)], 11)            # south fence
tree_line([(1180, 480), (1180, 900)], 12)            # path between the main lawn and the arena
tree_line([(735, 0), (735, 900)], 13, 4, 0)         # railway shelter belt
tree_line([(700, 0), (700, 260)], 13, 4, 0)
for cx, cy, n in [(1205, 690, 6), (1350, 720, 5), (1230, 760, 5), (1615, 600, 6), (1660, 360, 5), (1110, 470, 4),
                  (840, 760, 5), (1145, 860, 5), (1255, 250, 4), (1400, 610, 4), (950, 905, 4)]:
    for _ in range(n * 2): tree(cx + rnd.uniform(-30, 30), cy + rnd.uniform(-24, 24))
# Palms around the Arena plaza.
for i in range(14):
    a = math.radians(i * 360 / 14)
    tree(1290 + 112 * math.cos(a), 752 + 82 * math.sin(a), 2.4)
# Food stalls: concentric arcs on the radial plaza, a shopping row along the north promenade,
# and a block of colourful activation boxes in the Experience Zone.
for radius, n in ((112, 9), (142, 11), (172, 13)):
    for i in range(n):
        ang = math.radians(192 + i * (76 / (n - 1)))
        x, y = 1445 + radius * math.cos(ang), 560 + radius * math.sin(ang)
        add("stall", rectp(x, y, 11, 8, math.degrees(ang) + 90), tone=i % 3, h=3)
for i in range(16):
    add("stall", rectp(1180 + i * 15, 300, 12, 9), tone=(i + 1) % 3, h=3.2)
for i in range(6):
    add("stall", rectp(1000 + i * 15, 385, 11, 9), tone=i % 3, h=3)
for i, (x, y, w, h) in enumerate([(1450, 745, 40, 30), (1500, 730, 28, 22), (1545, 760, 34, 40), (1470, 800, 46, 24),
                                  (1540, 820, 30, 26), (1585, 790, 22, 30), (1440, 840, 26, 20)]):
    add("stall", rectp(x, y, w, h), tone=3 + i % 2, h=4 + (i % 3) * 2)
# Sports courts and the Ferris wheel.
add("court", rectp(1158, 410, 34, 22), tone=1); add("court", rectp(1205, 410, 34, 22), tone=0)
add("court", rectp(1120, 455, 30, 20), tone=1)
add("wheel", Point(*P(1035, 272)), r=9)
# Camping: rows of tents north of the grounds.
for row in range(7):
    for col in range(26):
        x, y = 840 + col * 15 + (row % 2) * 6, 40 + row * 18
        if 990 < x < 1020: continue                                  # central camping lane
        add("tent", rectp(x, y, 9, 8), tone=(row + col) % 3)
# Parking, bus station and heliport west of the railway.
for g in [poly([(85, 15), (640, 15), (640, 112), (85, 112)]), poly([(85, 140), (255, 140), (255, 245), (85, 245)]),
          poly([(275, 140), (450, 140), (520, 245), (275, 245)])]:
    add("lot", g)
for y0, x0, x1 in [(30, 95, 630), (64, 95, 630), (98, 95, 630), (158, 95, 245), (196, 95, 245), (232, 95, 245)]:
    x = x0
    while x < x1:
        add("bay", rectp(x, y0, 7, 14), car=rnd.random() < 0.62, tone=rnd.randrange(4)); x += 10
add("lot", poly([(470, 112), (640, 112), (690, 250), (560, 250)]), sub="bus")
for i in range(4): add("bus", rectp(565 + i * 26, 175 + i * 10, 10, 34, -28))
add("helipad", Point(*P(382, 182)), r=24)

basemap["features"] = [f for f in basemap["features"] if f["properties"]["kind"] != "site"]
# The OSM polygon also covers some town blocks to the south; draw only the fenced park.
PARK = poly([(778, 205), (1188, 200), (1188, 258), (1774, 258), (1774, 908), (1640, 916), (778, 914)])
basemap["features"].append({"type": "Feature", "properties": {"kind": "site"}, "geometry": r6(PARK)})

# ---- crowd zones ----
camp = rectp(1035, 95, 460, 160)
park = poly([(85, 15), (690, 15), (690, 255), (85, 255)])
zones = [
    dict(code="MAIN_STAGE", name="Main Stage", kind="STAGE", capacity=24000, poly=ellp(1000, 705, 175, 180),
         description="Headliner lawn on the west side of the park. Peak density during evening sets."),
    dict(code="ARENA_STAGE", name="Arena Stage", kind="STAGE", capacity=9000, poly=ellp(1290, 760, 115, 85),
         description="Covered arena stage at the south of the park, palm-tree plaza in front."),
    dict(code="CENTRAL_STAGE", name="Central Stage", kind="STAGE", capacity=7000, poly=ellp(1555, 425, 110, 72),
         description="Third stage in the north-east corner, near the zipline."),
    dict(code="FOOD_CORNER", name="Food Corner", kind="FOOD", capacity=4500,
         poly=poly([(1300, 395), (1435, 335), (1445, 470), (1435, 560), (1305, 560)]),
         description="Around 50 food stalls and coffee bars on the radial plaza. Central water refill."),
    dict(code="CHILL_ZONE", name="Chill Garden", kind="CHILL", capacity=2000, poly=poly([(1248, 572), (1388, 572), (1390, 655), (1250, 658)]),
         description="Shaded garden with hammocks and seating between the stages."),
    dict(code="EXPERIENCE_ZONE", name="Experience Zone", kind="CHILL", capacity=3500, poly=rectp(1500, 785, 170, 150),
         description="Brand activations, games and the VIP terrace next to the Arena."),
    dict(code="BEER_GARDEN", name="Beer Garden", kind="FOOD", capacity=2500, poly=rectp(885, 385, 120, 115),
         description="Beer hall and terrace near the north-west gate."),
    dict(code="AMUSEMENT", name="Amusement Park", kind="CHILL", capacity=2500, poly=poly([(925, 225), (1180, 222), (1185, 330), (930, 335)]),
         description="Ferris wheel, rides and the roller rink."),
    dict(code="NORTH_GATE", name="Gate B · Parking & Camping", kind="ENTRANCE", capacity=1800, poly=rectp(815, 250, 95, 75),
         description="Fast-lane entrance from the parking, bus station and camping. Ticket and bag checks."),
    dict(code="SOUTH_GATE", name="Gate A · Town & Beach", kind="ENTRANCE", capacity=2500, poly=rectp(1690, 870, 110, 80),
         description="Fast-lane entrance from Costinești town and the beach (Str. Henri Coandă)."),
    dict(code="SERVICES", name="Medical Centre", kind="SERVICE", capacity=600, poly=rectp(812, 478, 70, 85),
         description="Field hospital with doctors and paramedics, lost & found, lockers and charging."),
    dict(code="CAMPING", name="Festival Camping", kind="CAMPING", capacity=6000, poly=camp,
         description="Official camping north of the park. Showers and 24/7 help desk."),
    dict(code="PARKING", name="Parking & Bus Station", kind="SERVICE", capacity=3000, poly=park,
         description="Car park, shuttle bus station and heliport across the railway. Arrivals peak before 21:00."),
]
# Beach: the real shoreline east of the grounds.
water = load("water")
ocean = unary_union([shape(o["geometry"]) for o in water if o["subtype"] == "ocean"])
beach_area = SITE.centroid.buffer(0.0062).difference(ocean).intersection(ocean.buffer(0.00055)).intersection(box(28.6455, 43.9605, 28.6525, 43.9675))
zones.append(dict(code="BEACH_CLUB", name="Beach", kind="BEACH", capacity=4000, poly=beach_area,
                  description="Beach in front of the park. Lifeguards on duty until 19:00."))
for i, z in enumerate(zones):
    c = z["poly"].centroid
    z["polygon"] = ring(z.pop("poly")); z["centerLat"] = round(c.y, 6); z["centerLng"] = round(c.x, 6); z["sortOrder"] = i
beach_c = (zones[-1]["centerLng"], zones[-1]["centerLat"])

def venue(kind, name, zone, at, desc=None, hours=None, size=None, height=0, rot=0):
    lng, lat = P(*at) if isinstance(at[0], (int, float)) and at[0] > 100 else at
    v = dict(kind=kind, name=name, zone=zone, lat=round(lat, 6), lng=round(lng, 6), description=desc, openHours=hours, heightM=height)
    if size: v["footprint"] = ring(rectp(at[0], at[1], size[0] / SCALE, size[1] / SCALE, rot))
    return v

venues = [
    # stages (BP-style main stage on the west lawn, facing north-east)
    venue("STAGE", "Main Stage", "MAIN_STAGE", (905, 845), "Headliners from 22:00", "16:00 – 04:00", (64, 16), 20, 42),
    venue("STAGE", "Arena Stage", "ARENA_STAGE", (1290, 858), "Covered arena · hip-hop and urban", "18:00 – 05:00", (46, 14), 15),
    venue("STAGE", "Central Stage", "CENTRAL_STAGE", (1640, 322), "Electronic and live acts", "14:00 – 06:00", (36, 12), 13, 33),
    venue("STAGE", "Stand-up Comedy Tent", "EXPERIENCE_ZONE", (1470, 650), "Comedy shows every hour", "17:00 – 01:00", (16, 16), 6),
    # medical
    venue("MEDICAL", "Field Hospital", "SERVICES", (802, 478), "Doctors and paramedics, 24/7", "24/7", (26, 26), 5),
    venue("MEDICAL", "First Aid · Main Stage", "MAIN_STAGE", (1135, 800), "Paramedic post by the sound desk", "16:00 – 05:00"),
    venue("MEDICAL", "First Aid · Arena", "ARENA_STAGE", (1395, 840), "Paramedic post", "18:00 – 05:00"),
    venue("MEDICAL", "Medical Caravan · Central", "CENTRAL_STAGE", (1700, 500), "Mobile medical unit", "14:00 – 06:00"),
    venue("MEDICAL", "First Aid · Camping", "CAMPING", (1010, 95), "Paramedic post", "24/7"),
    venue("MEDICAL", "First Aid · Beach", "BEACH_CLUB", beach_c, "Lifeguards and first aid", "10:00 – 20:00"),
    # info / tickets / cashless
    venue("INFO", "Help Desk · Gate B", "NORTH_GATE", (840, 262), "Maps, lost & found drop-off", "12:00 – 06:00"),
    venue("INFO", "Help Desk · Gate A", "SOUTH_GATE", (1655, 850), "Accessibility help, lost & found", "12:00 – 06:00"),
    venue("INFO", "Tickets & Wristband Check-in", "PARKING", (655, 238), "Swap your ticket for a wristband", "10:00 – 02:00"),
    venue("INFO", "Cashless Top-up", "FOOD_CORNER", (1300, 375), "Top up your wristband", "12:00 – 05:00"),
    venue("INFO", "Help Desk · Camping", "CAMPING", (1240, 150), "Camping help desk", "24/7"),
    # security (police and stewards)
    venue("SECURITY", "Police Post", "BEER_GARDEN", (905, 302), "Romanian Police on site"),
    venue("SECURITY", "Police Post · Gate A", "SOUTH_GATE", (1625, 818), "Romanian Police on site"),
    venue("SECURITY", "Security Control · Gate B", "NORTH_GATE", (790, 240), "Bag checks"),
    # water
    venue("WATER", "Water Refill", "FOOD_CORNER", (1405, 470), "Free drinking water"),
    venue("WATER", "Water Refill", "MAIN_STAGE", (1170, 640), "Free drinking water"),
    venue("WATER", "Water Refill", "ARENA_STAGE", (1200, 790), "Free drinking water"),
    venue("WATER", "Water Refill", "CENTRAL_STAGE", (1460, 420), "Free drinking water"),
    # toilets
    venue("TOILET", "Toilets", "SERVICES", (808, 357)),
    venue("TOILET", "Toilets", "FOOD_CORNER", (1465, 305)),
    venue("TOILET", "Toilets", "ARENA_STAGE", (1393, 745)),
    venue("TOILET", "Toilets", "MAIN_STAGE", (1100, 885)),
    venue("TOILET", "Toilets", "EXPERIENCE_ZONE", (1612, 690)),
    venue("TOILET", "Toilets", "CAMPING", (880, 160)),
    # bars
    venue("BAR", "Main Stage Bar", "MAIN_STAGE", (1150, 520), None, "16:00 – 04:00"),
    venue("BAR", "Beer Hall", "BEER_GARDEN", (885, 380), None, "12:00 – 04:00", (24, 18), 6),
    venue("BAR", "Arena Bar", "ARENA_STAGE", (1213, 712), None, "18:00 – 05:00"),
    venue("BAR", "Central Bar", "CENTRAL_STAGE", (1507, 348), None, "14:00 – 06:00"),
    venue("BAR", "Cocktail Bar", "EXPERIENCE_ZONE", (1375, 795), None, "18:00 – 04:00"),
    venue("BAR", "Garden Bar", "CHILL_ZONE", (1197, 540), None, "12:00 – 03:00"),
    venue("BAR", "Ferris Wheel Bar", "AMUSEMENT", (1105, 296), None, "14:00 – 02:00"),
    venue("BAR", "Bus Station Bar", "PARKING", (663, 205), None, "16:00 – 06:00"),
    venue("BAR", "Beach Bar", "BEACH_CLUB", (beach_c[0], beach_c[1] + 0.0006), None, "10:00 – 02:00"),
    # food
    venue("FOOD", "Burgers & Grill", "FOOD_CORNER", (1340, 430), None, "12:00 – 05:00"),
    venue("FOOD", "Pizza Street", "FOOD_CORNER", (1395, 395), None, "12:00 – 05:00"),
    venue("FOOD", "Asian Kitchen", "FOOD_CORNER", (1450, 520), None, "12:00 – 04:00"),
    venue("FOOD", "Vegan Corner", "FOOD_CORNER", (1330, 525), None, "12:00 – 03:00"),
    venue("FOOD", "Coffee & Desserts", "CHILL_ZONE", (1320, 610), None, "10:00 – 02:00"),
    venue("FOOD", "Street Food Row", "AMUSEMENT", (1340, 305), None, "12:00 – 05:00"),
    # comfort
    venue("CHARGING", "Charging Station", "CHILL_ZONE", (1270, 650), "Free phone charging"),
    venue("LOCKER", "Lockers", "SERVICES", (840, 520), "Rent a locker with your wristband"),
    venue("LOCKER", "Lockers · Gate A", "SOUTH_GATE", (1725, 845), "Rent a locker with your wristband"),
    # entrances / exits
    venue("ENTRANCE", "Gate B · Fast Lane", "NORTH_GATE", (778, 215)),
    venue("ENTRANCE", "Gate A · Fast Lane", "SOUTH_GATE", (1690, 892)),
    venue("EXIT", "Emergency Exit North", "AMUSEMENT", (1190, 215), "Emergency exit to the camping road"),
    venue("EXIT", "Emergency Exit East", "CENTRAL_STAGE", (1772, 560), "Emergency exit to Str. Emil Costinescu"),
    venue("EXIT", "Emergency Exit South-West", "MAIN_STAGE", (990, 908), "Emergency exit to Costinești town"),
]

# ---- walkways: the routing network (shortest-path navigation) ----
# Traced from the published site plan: the north promenade, the central column, the food-corner
# fan, the east path along Str. Emil Costinescu, both fast-lane gates and the paths out to the
# parking, camping and beach. The apps run Dijkstra on this graph (crowd-aware weights) and draw
# the same lines as paved festival paths, so a route always follows a path you can see.
from shapely.geometry import LineString, MultiLineString
from shapely.ops import linemerge
WALKS_PX = [
    [(778, 215), (830, 240), (870, 262), (930, 318)],                                  # Gate B into the park
    [(930, 318), (1000, 332), (1100, 338), (1180, 340), (1235, 338), (1350, 330), (1490, 325), (1560, 300), (1600, 290)],  # north promenade
    [(1490, 325), (1530, 370), (1555, 425)],                                            # to the Central Stage lawn
    [(930, 318), (945, 390), (950, 455), (965, 545), (980, 635)],                       # west spine
    [(950, 455), (880, 465), (830, 478)],                                               # Field Hospital
    [(945, 390), (885, 385)],                                                           # Beer Garden
    [(950, 455), (1060, 468), (1195, 480), (1235, 480)],                                # middle cross path
    [(1235, 338), (1235, 480), (1235, 565), (1235, 610), (1235, 690)],                               # central column
    [(980, 635), (1060, 670), (1170, 690), (1235, 690), (1290, 690), (1445, 690), (1610, 690)],  # south cross path
    [(1290, 690), (1290, 765)],                                                         # Arena plaza
    [(1235, 480), (1300, 470), (1370, 480), (1445, 560)],                               # Food Corner spine
    [(1300, 470), (1330, 400), (1350, 330)],                                            # Food Corner, north entry
    [(1445, 560), (1530, 560), (1610, 560), (1772, 560)],                               # to the east path / east exit
    [(1445, 560), (1445, 690)],
    [(1235, 610), (1320, 612)],                                                         # Chill Garden
    [(1600, 290), (1612, 380), (1612, 470), (1610, 560), (1610, 690), (1620, 800), (1640, 850)],  # east path
    [(1555, 425), (1612, 470)],
    [(1690, 892), (1660, 870), (1640, 850)],                                            # Gate A into the park
    [(1445, 690), (1500, 760)],                                                         # Experience Zone
    [(980, 635), (1000, 705), (960, 790)],                                              # Main Stage front
    [(1060, 670), (1040, 800), (990, 908)],                                             # south-west exit
    [(1180, 340), (1190, 215)],                                                         # north exit
    [(778, 215), (740, 222), (700, 232), (655, 238), (520, 200), (390, 130)],           # across the railway to the parking
    [(778, 215), (790, 185), (900, 182), (1035, 180), (1260, 182)],                     # camping road
    [(1035, 180), (1035, 95)],
]
walk_lines = [LineString([P(x, y) for x, y in w]) for w in WALKS_PX]
walk_lines.append(LineString([P(1690, 892), P(1760, 902), beach_c]))                   # Gate A to the beach
noded = unary_union(walk_lines)                                                         # split at every crossing
segs = list(noded.geoms) if hasattr(noded, "geoms") else [noded]
key = lambda c: (round(c[0], 7), round(c[1], 7))
node_ix, nodes, edges = {}, [], set()
def nid(c):
    k = key(c)
    if k not in node_ix: node_ix[k] = len(nodes); nodes.append([round(c[0], 7), round(c[1], 7)])
    return node_ix[k]
for sg in segs:
    cs = list(sg.coords)
    for a, b in zip(cs, cs[1:]):
        i, j = nid(a), nid(b)
        if i != j: edges.add((min(i, j), max(i, j)))
walkways = {"festival": "costinesti-summer-fest-2026", "nodes": nodes, "edges": sorted(edges)}
out_walk = ROOT / "frontend/projects/shared/assets/maps/costinesti-walkways.json"
out_walk.write_text(json.dumps(walkways, separators=(",", ":")))
print("walkway nodes:", len(nodes), "edges:", len(edges))
for sg in segs:
    basemap["features"].append({"type": "Feature", "properties": {"kind": "road", "tier": "walk"}, "geometry": r6(sg)})

# The 3D renderer reads only these kinds (it adds its own trees, tents and people), so the
# decorative plan features above are kept out of the shipped file.
SCENE_KINDS = {"sea", "lake", "sand", "green", "site", "plaza", "road", "building"}
basemap["features"] = [f for f in basemap["features"] if f["properties"]["kind"] in SCENE_KINDS]
out_map.write_text(json.dumps(basemap, separators=(",", ":")))
print("basemap features:", len(basemap["features"]), "bytes:", out_map.stat().st_size)

center = P(1225, 560)
layout = {
    "festival": {
        "slug": "costinesti-summer-fest-2026",
        "name": "Costinești Summer Fest 2026",
        "tagline": "Demo scenario on the real Costinești festival park",
        "locationName": "Costinești, Constanța",
        "centerLat": round(center[1], 6), "centerLng": round(center[0], 6), "defaultZoom": 16.25, "bearing": 21.5,
        "emergencyInfo": "In a life-threatening emergency call 112 immediately. The Field Hospital next to Gate B is staffed 24/7. "
                         "Festival staff in orange vests can radio the control room from anywhere on site."
    },
    "zones": zones,
    "venues": venues,
}
out_layout = ROOT / "backend/src/main/resources/demo/festival-costinesti.json"
out_layout.write_text(json.dumps(layout, indent=1))
print("zones:", len(zones), "venues:", len(venues))
