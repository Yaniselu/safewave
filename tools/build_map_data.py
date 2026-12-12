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
lu = load("land_use")
grounds = next(shape(o["geometry"]) for o in lu if o["class"] == "pedestrian")
camp = next(shape(o["geometry"]) for o in lu if o["class"] == "camp_site")

def ring(poly):
    poly = poly.buffer(0)
    if poly.geom_type == "MultiPolygon": poly = max(poly.geoms, key=lambda p: p.area)
    poly = poly.simplify(0.000006)
    return [[round(x, 6), round(y, 6)] for x, y in poly.exterior.coords]

def rect(cx, cy, w_m, h_m, angle=0):
    dx = w_m / 2 / (111320 * math.cos(math.radians(cy))); dy = h_m / 2 / 110540
    p = Polygon([(cx-dx, cy-dy), (cx+dx, cy-dy), (cx+dx, cy+dy), (cx-dx, cy+dy)])
    return rotate(p, angle, origin=(cx, cy))

def ellipse(cx, cy, rx_m, ry_m, angle=0):
    return rotate(Point(0, 0).buffer(1, 32).__class__(
        [(cx + rx_m/(111320*math.cos(math.radians(cy)))*math.cos(t), cy + ry_m/110540*math.sin(t))
         for t in [i*2*math.pi/48 for i in range(48)]]), angle, origin=(cx, cy))


# The festival site: a ~640 x 500 m plot rotated -17.5°, mapped in OSM north of the town.
SITE = next(shape(o["geometry"]) for o in lu if o["class"] == "commercial" and shape(o["geometry"]).area > 2e-5)
ANG = -17.5
M_LNG = 111320 * math.cos(math.radians(43.964)); M_LAT = 110540

def offset(lng, lat, dx_m, dy_m, angle=ANG):
    """Move by (dx, dy) metres in the site's rotated frame."""
    a = math.radians(angle)
    ex, ny = dx_m * math.cos(a) - dy_m * math.sin(a), dx_m * math.sin(a) + dy_m * math.cos(a)
    return lng + ex / M_LNG, lat + ny / M_LAT

def rect(cx, cy, w_m, h_m, angle=ANG):
    pts = [offset(cx, cy, sx * w_m / 2, sy * h_m / 2, angle) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return Polygon(pts)

def ellipse(cx, cy, rx_m, ry_m, angle=ANG, n=56):
    return Polygon([offset(cx, cy, rx_m * math.cos(t), ry_m * math.sin(t), angle) for t in (i * 2 * math.pi / n for i in range(n))])

MAIN = (28.64250, 43.96478)
SUNSET = (28.64520, 43.96440)
FOOD = (28.64430, 43.96305)
SGATE = (28.64515, 43.96215)
NGATE = (28.64290, 43.96640)
SERV = (28.64660, 43.96380)
CHILL = (28.64650, 43.96515)

beach_shore = [(28.64781, 43.96150), (28.64815, 43.96200), (28.64861, 43.96250), (28.64906, 43.96300), (28.64941, 43.96350), (28.64950, 43.96400)]
beach_poly = Polygon([(x - 0.00006, y) for x, y in beach_shore] + [(x - 0.00078, y) for x, y in reversed(beach_shore)])

zones = [
    dict(code="MAIN_STAGE", name="Main Stage", kind="STAGE", capacity=14000, poly=ellipse(*MAIN, 104, 92),
         description="Headliner arena. Peak density during evening sets."),
    dict(code="SUNSET_STAGE", name="Sunset Stage", kind="STAGE", capacity=9000, poly=ellipse(*SUNSET, 100, 86),
         description="Second stage, facing the sea. House and electronic line-up."),
    dict(code="FOOD_COURT", name="Food Court", kind="FOOD", capacity=3500, poly=rect(*FOOD, 190, 56),
         description="Food trucks, seating and the central water refill."),
    dict(code="SOUTH_GATE", name="South Gate · Entry A", kind="ENTRANCE", capacity=2500, poly=rect(*SGATE, 120, 48),
         description="Main entrance from Costinești centre. Ticket and bag checks."),
    dict(code="NORTH_GATE", name="North Gate · Entry B", kind="ENTRANCE", capacity=1500, poly=rect(*NGATE, 130, 40),
         description="Entrance from the camping area. Usually the faster gate."),
    dict(code="BEACH_CLUB", name="Beach Club", kind="BEACH", capacity=4000, poly=beach_poly,
         description="Daytime beach area with lifeguards on duty until 19:00."),
    dict(code="SERVICES", name="Medical & Services Hub", kind="SERVICE", capacity=800, poly=rect(*SERV, 64, 70),
         description="Main medical tent, lost & found, lockers and charging."),
    dict(code="CHILL_ZONE", name="Chill Zone", kind="CHILL", capacity=1800, poly=rect(*CHILL, 70, 60),
         description="Hammocks, shade and quiet space between the stages."),
    dict(code="CAMPING", name="Festival Camping", kind="CAMPING", capacity=6000, poly=camp,
         description="Official camping. Showers and 24/7 info desk."),
]
for i, z in enumerate(zones):
    c = z["poly"].centroid
    z["polygon"] = ring(z.pop("poly")); z["centerLat"] = round(c.y, 6); z["centerLng"] = round(c.x, 6); z["sortOrder"] = i

def venue(kind, name, zone, at, dx=0, dy=0, desc=None, hours=None, size=None, height=0, angle=ANG):
    lng, lat = offset(*at, dx, dy)
    v = dict(kind=kind, name=name, zone=zone, lat=round(lat, 6), lng=round(lng, 6), description=desc, openHours=hours, heightM=height)
    if size: v["footprint"] = ring(rect(lng, lat, size[0], size[1], angle))
    return v

venues = [
    venue("STAGE", "Main Stage", "MAIN_STAGE", MAIN, -84, 0, "Headliners from 22:00", "16:00 – 04:00", (18, 48), 18),
    venue("STAGE", "Sunset Stage", "SUNSET_STAGE", SUNSET, 80, 0, "Sunset sessions from 18:00", "14:00 – 06:00", (15, 36), 13),
    venue("MEDICAL", "Medical Tent", "SERVICES", SERV, 0, 10, "Doctors and paramedics, 24/7", "24/7", (24, 16), 4),
    venue("MEDICAL", "First Aid · Main Stage", "MAIN_STAGE", MAIN, 30, -80, "Paramedic post", "16:00 – 05:00"),
    venue("MEDICAL", "First Aid · Beach", "BEACH_CLUB", (28.64860, 43.96270), 0, 0, "Lifeguards and first aid", "10:00 – 20:00"),
    venue("INFO", "Info Point · South Gate", "SOUTH_GATE", SGATE, -40, 0, "Maps, lost & found drop-off", "12:00 – 06:00"),
    venue("INFO", "Info Point · North Gate", "NORTH_GATE", NGATE, 45, 0, "Camping help desk", "24/7"),
    venue("WATER", "Water Refill", "FOOD_COURT", FOOD, 0, 0, "Free drinking water"),
    venue("WATER", "Water Refill", "MAIN_STAGE", MAIN, 40, 70, "Free drinking water"),
    venue("WATER", "Water Refill", "SUNSET_STAGE", SUNSET, -30, 70, "Free drinking water"),
    venue("TOILET", "Toilets", "MAIN_STAGE", MAIN, -40, 78),
    venue("TOILET", "Toilets", "FOOD_COURT", FOOD, 80, 0),
    venue("TOILET", "Toilets", "SUNSET_STAGE", SUNSET, 30, -76),
    venue("BAR", "Main Bar", "MAIN_STAGE", MAIN, 70, 30, None, "16:00 – 04:00"),
    venue("BAR", "Sea Breeze Bar", "BEACH_CLUB", (28.64900, 43.96345), 0, 0, None, "10:00 – 02:00"),
    venue("FOOD", "Street Food Trucks", "FOOD_COURT", FOOD, 45, 8, None, "12:00 – 05:00"),
    venue("FOOD", "Vegan Corner", "FOOD_COURT", FOOD, -55, -6, None, "12:00 – 03:00"),
    venue("CHARGING", "Charging Station", "SERVICES", SERV, -18, -22, "Free phone charging"),
    venue("LOCKER", "Lockers", "SERVICES", SERV, 18, -22),
    venue("SECURITY", "Security Post", "SOUTH_GATE", SGATE, 40, -10),
    venue("ENTRANCE", "Entry A", "SOUTH_GATE", SGATE, 0, -20),
    venue("ENTRANCE", "Entry B", "NORTH_GATE", NGATE, -20, 12),
    venue("EXIT", "Emergency Exit W", "MAIN_STAGE", MAIN, -112, -40, "Emergency exit to the west access road"),
    venue("EXIT", "Emergency Exit E", "SUNSET_STAGE", SUNSET, 112, 30, "Emergency exit to the coast road"),
]

# Site outline for the basemap (drawn as the festival fence).
basemap["features"].append({"type": "Feature", "properties": {"kind": "site"}, "geometry": r6(SITE)})
out_map.write_text(json.dumps(basemap, separators=(",", ":")))

layout = {
    "festival": {
        "slug": "costinesti-summer-fest-2026",
        "name": "Costinești Summer Fest 2026",
        "tagline": "Demo scenario on the real Costinești festival grounds",
        "locationName": "Costinești, Constanța",
        "centerLat": 43.96410, "centerLng": 28.64470, "defaultZoom": 16.3, "bearing": -17.5,
        "emergencyInfo": "In a life-threatening emergency call 112 immediately. Medical Tent (Services Hub) is staffed 24/7. "
                         "Festival staff in orange vests can radio the control room from anywhere on site."
    },
    "zones": zones,
    "venues": venues,
}
out_layout = ROOT / "backend/src/main/resources/demo/festival-costinesti.json"
out_layout.write_text(json.dumps(layout, indent=1))
print("zones:", len(zones), "venues:", len(venues))
