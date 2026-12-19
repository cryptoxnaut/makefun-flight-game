// Lantern Runway world: a dusk archipelago, its runway, ring course and props.
// Coordinates are metres: x east, y up, z south (so north is -z, heading 0).

export const RUNWAY = { x: 0, zMin: -620, zMax: 620, halfWidth: 46, elev: 18, name: "Lantern Field 36" };

const ISLANDS = [
  { x: 0, z: 0, amp: 62, sigma: 1150, name: "Lantern Isle" },
  { x: 1550, z: -2500, amp: 210, sigma: 820, name: "Ember Peak" },
  { x: 2950, z: -1150, amp: 150, sigma: 760, name: "Coral Crown" },
  { x: 3100, z: 850, amp: 260, sigma: 900, name: "Violet Horn" },
  { x: 1650, z: 2350, amp: 135, sigma: 780, name: "Moth Island" },
  { x: -450, z: 2950, amp: 185, sigma: 850, name: "South Lantern" },
  { x: -2300, z: 1650, amp: 155, sigma: 800, name: "Palm Sisters" },
  { x: -2500, z: -650, amp: 235, sigma: 880, name: "West Watch" },
  { x: -1350, z: -2650, amp: 120, sigma: 700, name: "Gull Rock" },
  { x: 700, z: -3900, amp: 170, sigma: 900, name: "Far Beacon" },
];

export const COURSES = [
  {
    id: "patrol", name: "Dawn Patrol", rings: 6, par: 240, wind: 2, fuel: 100,
    blurb: "Six wide rings, calm air. Learn the islands, then land home.",
  },
  {
    id: "circuit", name: "Dusk Circuit", rings: 8, par: 300, wind: 6, fuel: 92,
    blurb: "The full eight-ring circuit as the lanterns come on.",
  },
  {
    id: "gale", name: "Gale Run", rings: 8, par: 270, wind: 14, fuel: 84,
    blurb: "Same circuit in a crosswind, with less fuel in the tanks.",
  },
];

// Ring centres loop clockwise around the archipelago and finish north of home,
// so the last leg lines up with a landing on runway 36.
const RING_POINTS = [
  [0, 285, -980],
  [1450, 390, -2380],
  [2880, 330, -1180],
  [3050, 470, 780],
  [1620, 360, 2280],
  [-420, 430, 2880],
  [-2260, 340, 1580],
  [-2380, 500, -620],
];

export function makeRings(count) {
  const pts = count === 6
    ? [RING_POINTS[0], RING_POINTS[1], RING_POINTS[3], RING_POINTS[4], RING_POINTS[6], RING_POINTS[7]]
    : RING_POINTS;
  return pts.map((p, i) => {
    const prev = i === 0 ? [0, 320, 2100] : pts[i - 1];
    const next = i === pts.length - 1 ? [0, 120, 900] : pts[i + 1];
    let dx = next[0] - prev[0], dy = next[1] - prev[1], dz = next[2] - prev[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    return {
      x: p[0], y: p[1], z: p[2], radius: 98, nx: dx, ny: dy, nz: dz,
      label: `Ring ${i + 1}`, passed: false, centreBonus: 0,
    };
  });
}

function ridgeNoise(x, z) {
  return Math.sin(x * 0.0016 + z * 0.0009) * 14
    + Math.sin(x * 0.0041 - z * 0.0027) * 7
    + Math.cos(z * 0.0053 + x * 0.0011) * 5;
}

export function terrainHeight(x, z) {
  let h = -26;
  for (const isle of ISLANDS) {
    const dx = x - isle.x, dz = z - isle.z;
    const d2 = dx * dx + dz * dz;
    h += isle.amp * Math.exp(-d2 / (2 * isle.sigma * isle.sigma));
  }
  if (h > 4) h += ridgeNoise(x, z) * Math.min(1, h / 90);
  // Flatten a generous apron around Lantern Field so the runway sits level.
  const rx = Math.max(0, Math.abs(x - RUNWAY.x) - 130);
  const rz = Math.max(0, Math.abs(z) - 760);
  const runwayDist = Math.hypot(rx, rz);
  const blend = Math.min(1, runwayDist / 520);
  const smooth = blend * blend * (3 - 2 * blend);
  return RUNWAY.elev * (1 - smooth) + h * smooth;
}

export function isOnRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth + margin
    && z >= RUNWAY.zMin - margin && z <= RUNWAY.zMax + margin;
}

// Small deterministic generator so trees, houses and clouds never move.
export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function makeProps() {
  const rand = seededRandom(20261219);
  const trees = [], houses = [], boats = [], clouds = [], lamps = [];
  for (let i = 0; i < 900 && trees.length < 340; i++) {
    const x = (rand() - 0.5) * 8200, z = (rand() - 0.5) * 8200;
    const h = terrainHeight(x, z);
    if (h > 26 && h < 175 && !isOnRunway(x, z, 90)) {
      trees.push({ x, z, y: h, size: 13 + rand() * 17, hue: rand() });
    }
  }
  const village = [[-260, 420], [-330, 250], [-240, 60], [300, 480], [360, 300], [275, 110], [-390, -180], [410, -60]];
  for (const [x, z] of village) {
    houses.push({ x, z, y: terrainHeight(x, z), w: 34 + rand() * 22, rot: rand() * 0.8 - 0.4, warm: rand() });
  }
  for (let i = 0; i < 26; i++) {
    const x = (rand() - 0.5) * 7600, z = (rand() - 0.5) * 7600;
    if (terrainHeight(x, z) < -8) boats.push({ x, z, rot: rand() * Math.PI * 2, sail: rand() > 0.35 });
  }
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: (rand() - 0.5) * 11000, y: 720 + rand() * 340, z: (rand() - 0.5) * 11000,
      size: 260 + rand() * 520, drift: 2 + rand() * 5,
    });
  }
  for (let z = RUNWAY.zMin; z <= RUNWAY.zMax; z += 124) {
    lamps.push({ x: -RUNWAY.halfWidth - 14, z }, { x: RUNWAY.halfWidth + 14, z });
  }
  return { trees, houses, boats, clouds, lamps, lighthouse: { x: -520, z: -760, y: terrainHeight(-520, -760) } };
}

export function islandList() { return ISLANDS; }

export function headingName(deg) {
  const names = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return names[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}
