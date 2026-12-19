// Lantern Runway renderer: a small software 3D projector on canvas 2D.
// Sky, sea, island terrain, runway, glowing rings, props and the aircraft
// (chase view and cockpit view) are all drawn procedurally, no image files.

import { RUNWAY, terrainHeight, seededRandom } from "./world.js";
import { clamp } from "./flight.js";

const W = 1280, H = 720;

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function css(c, alpha = 1) {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha})`;
}
function norm(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
function cross(a, b) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }

const FOG = [206, 138, 132];
const STARS = (() => {
  const rand = seededRandom(777);
  return Array.from({ length: 150 }, () => ({ x: rand() * W, y: rand() * 300, r: 0.6 + rand() * 1.5, tw: rand() * 6.28 }));
})();

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.camYaw = 0; this.camPitch = 0; this.camRoll = 0;
    this.heightCache = new Map();
    this.focal = 880;
    this.shiftX = 0;
  }

  heightAt(x, z) {
    const key = `${Math.round(x)},${Math.round(z)}`;
    let h = this.heightCache.get(key);
    if (h === undefined) {
      h = terrainHeight(x, z);
      if (this.heightCache.size > 24000) this.heightCache.clear();
      this.heightCache.set(key, h);
    }
    return h;
  }

  updateCamera(state, dt) {
    const p = state.plane;
    if (state.snapCamera) {
      this.camYaw = p.yaw; this.camPitch = p.pitch; this.camRoll = p.roll;
      state.snapCamera = false;
    } else {
      const k = Math.min(1, dt * 4.2);
      let dy = p.yaw - this.camYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.camYaw += dy * k;
      this.camPitch += (p.pitch - this.camPitch) * Math.min(1, dt * 3.4);
      this.camRoll += (p.roll - this.camRoll) * Math.min(1, dt * 3.8);
    }
    const cockpit = state.cameraMode === "cockpit";
    const yaw = this.camYaw, pitch = this.camPitch * (cockpit ? 0.92 : 0.55);
    const fwd = norm({ x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });
    const shake = p.shake * 5;
    const sx = Math.sin(state.time * 47) * shake, sy = Math.cos(state.time * 53) * shake;
    if (cockpit) {
      this.camPos = { x: p.x + fwd.x * 2, y: p.y + 2.4, z: p.z + fwd.z * 2 };
    } else {
      this.camPos = {
        x: p.x - fwd.x * 36, y: p.y - fwd.y * 36 + 11.5, z: p.z - fwd.z * 36,
      };
    }
    const target = { x: p.x + fwd.x * 120, y: p.y + fwd.y * 120 - (cockpit ? 2 : 4), z: p.z + fwd.z * 120 };
    this.camFwd = norm({ x: target.x - this.camPos.x, y: target.y - this.camPos.y, z: target.z - this.camPos.z });
    let right = norm(cross(this.camFwd, { x: 0, y: 1, z: 0 }));
    let up = cross(right, this.camFwd);
    const roll = this.camRoll * (cockpit ? 0.82 : 0.34);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    this.camRight = { x: right.x * cr + up.x * sr, y: right.y * cr + up.y * sr, z: right.z * cr + up.z * sr };
    this.camUp = { x: up.x * cr - right.x * sr, y: up.y * cr - right.y * sr, z: up.z * cr - right.z * sr };
    this.centreX = W / 2 + this.shiftX + sx;
    this.centreY = H * (cockpit ? 0.46 : 0.44) + sy;
  }

  project(x, y, z) {
    const d = { x: x - this.camPos.x, y: y - this.camPos.y, z: z - this.camPos.z };
    const cz = dot(d, this.camFwd);
    if (cz < 3) return null;
    const cx = dot(d, this.camRight), cy = dot(d, this.camUp);
    return {
      x: this.centreX + (cx / cz) * this.focal,
      y: this.centreY - (cy / cz) * this.focal,
      depth: cz, scale: this.focal / cz,
    };
  }

  // Project a 3D polygon clipped against the near plane, so the runway and
  // terrain under the camera never vanish when part of them is behind us.
  clippedPoly(points3d) {
    const cam = points3d.map(([x, y, z]) => {
      const d = { x: x - this.camPos.x, y: y - this.camPos.y, z: z - this.camPos.z };
      return { cx: dot(d, this.camRight), cy: dot(d, this.camUp), cz: dot(d, this.camFwd) };
    });
    const out = [];
    for (let i = 0; i < cam.length; i++) {
      const a = cam[i], b = cam[(i + 1) % cam.length];
      if (a.cz >= 4) out.push(a);
      if ((a.cz >= 4) !== (b.cz >= 4)) {
        const t = (4 - a.cz) / (b.cz - a.cz);
        out.push({ cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t, cz: 4 });
      }
    }
    return out.map((c) => ({
      x: this.centreX + (c.cx / c.cz) * this.focal,
      y: this.centreY - (c.cy / c.cz) * this.focal,
      depth: c.cz, scale: this.focal / c.cz,
    }));
  }

  drawSky(state) {
    const g = this.ctx;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#141a4a");
    sky.addColorStop(0.34, "#3d3578");
    sky.addColorStop(0.55, "#a04e7d");
    sky.addColorStop(0.72, "#f07f4f");
    sky.addColorStop(0.82, "#ffc46b");
    sky.addColorStop(1, "#7a4a63");
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    for (const star of STARS) {
      const a = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(state.time * 2 + star.tw));
      g.fillStyle = `rgba(255,244,214,${a})`;
      g.beginPath(); g.arc(star.x, star.y, star.r, 0, 6.29); g.fill();
    }
    // Setting sun to the west, and a small early moon opposite.
    const sunDir = { x: -0.86, y: 0.1, z: -0.42 };
    const sun = this.project(
      this.camPos.x + sunDir.x * 9000, this.camPos.y + sunDir.y * 9000, this.camPos.z + sunDir.z * 9000);
    if (sun) {
      const glow = g.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 260);
      glow.addColorStop(0, "rgba(255,236,170,0.95)");
      glow.addColorStop(0.16, "rgba(255,180,92,0.75)");
      glow.addColorStop(1, "rgba(255,140,80,0)");
      g.fillStyle = glow;
      g.beginPath(); g.arc(sun.x, sun.y, 260, 0, 6.29); g.fill();
      g.fillStyle = "#fff3c4";
      g.beginPath(); g.arc(sun.x, sun.y, 34, 0, 6.29); g.fill();
      this.sunScreen = sun;
    } else this.sunScreen = null;
    const moon = this.project(this.camPos.x + 5200, this.camPos.y + 3300, this.camPos.z - 6800);
    if (moon) {
      g.fillStyle = "rgba(245,240,220,0.92)";
      g.beginPath(); g.arc(moon.x, moon.y, 17, 0, 6.29); g.fill();
      g.fillStyle = "rgba(61,53,120,0.55)";
      g.beginPath(); g.arc(moon.x + 8, moon.y - 4, 14, 0, 6.29); g.fill();
    }
  }

  drawSea(state) {
    const g = this.ctx;
    const horizonPoint = this.project(
      this.camPos.x + this.camFwd.x * 9500, 0, this.camPos.z + this.camFwd.z * 9500);
    const horizonY = horizonPoint ? clamp(horizonPoint.y, 120, H) : H * 0.62;
    const sea = g.createLinearGradient(0, horizonY, 0, H);
    sea.addColorStop(0, "#e88a5e");
    sea.addColorStop(0.12, "#8e5570");
    sea.addColorStop(0.45, "#33406e");
    sea.addColorStop(1, "#18264e");
    g.fillStyle = sea;
    g.fillRect(0, horizonY, W, H - horizonY);
    // Sun glitter path and drifting wave flecks.
    const rand = seededRandom(4242);
    g.lineWidth = 2;
    for (let i = 0; i < 130; i++) {
      const t = rand();
      const y = horizonY + 6 + t * t * (H - horizonY - 10);
      const spread = 40 + t * 620;
      const cx = this.sunScreen ? this.sunScreen.x : W * 0.3;
      const x = cx + (rand() - 0.5) * spread * 2 + Math.sin(state.time * 1.6 + i) * 7;
      const len = 8 + t * 54 * rand();
      g.strokeStyle = `rgba(255,${190 + rand() * 50 | 0},120,${0.14 + t * 0.4})`;
      g.beginPath(); g.moveTo(x - len / 2, y); g.lineTo(x + len / 2, y); g.stroke();
    }
  }

  terrainColour(h, slope, depth, patch = 0) {
    let base;
    if (h < 3) base = [236, 196, 138];          // wet sand
    else if (h < 16) base = [244, 214, 150];    // beach
    else if (h < 58) base = [104, 164, 92];     // meadow
    else if (h < 128) base = [58, 122, 78];     // forest
    else if (h < 248) base = [128, 106, 112];   // rock
    else base = [238, 232, 240];                // snowy crown
    if (h >= 16 && h < 128 && patch > 0.84) base = [132, 162, 88]; // lit fields
    if (h >= 16 && h < 58 && patch < 0.09) base = [172, 156, 96];  // dry pasture
    const shade = clamp(1.06 - slope * 1.5, 0.55, 1.12) * (0.955 + patch * 0.09);
    base = [base[0] * shade, base[1] * shade, base[2] * shade];
    const fogT = clamp((depth - 900) / 5200, 0, 0.78);
    return css(mix(base, FOG, fogT));
  }

  // Terrain quads are cached per grid cell: geometry and colour are static,
  // only projection runs each frame, which keeps the frame rate healthy.
  terrainQuads(state) {
    const step = 235, range = 5200;
    const cx = Math.round(state.plane.x / step) * step;
    const cz = Math.round(state.plane.z / step) * step;
    const key = `${cx},${cz}`;
    if (this.terrainCache && this.terrainCache.key === key) return this.terrainCache.quads;
    const quads = [];
    for (let gx = cx - range; gx < cx + range; gx += step) {
      for (let gz = cz - range; gz < cz + range; gz += step) {
        const mx = gx + step / 2, mz = gz + step / 2;
        const dist = Math.hypot(mx - cx, mz - cz);
        if (dist > range) continue;
        const h00 = this.heightAt(gx, gz), h10 = this.heightAt(gx + step, gz);
        const h11 = this.heightAt(gx + step, gz + step), h01 = this.heightAt(gx, gz + step);
        const avg = (h00 + h10 + h11 + h01) / 4;
        if (avg < 0.5 && Math.max(h00, h10, h11, h01) < 3) continue;
        const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / step;
        const patch = ((Math.sin(gx * 12.9898 + gz * 78.233) * 43758.5453) % 1 + 1) % 1;
        quads.push({
          corners: [
            [gx, Math.max(0, h00), gz],
            [gx + step, Math.max(0, h10), gz],
            [gx + step, Math.max(0, h11), gz + step],
            [gx, Math.max(0, h01), gz + step],
          ],
          fill: this.terrainColour(avg, slope, dist, patch),
          dist,
        });
      }
    }
    quads.sort((a, b) => b.dist - a.dist);
    this.terrainCache = { key, quads };
    return quads;
  }

  drawTerrain(state) {
    const g = this.ctx;
    for (const q of this.terrainQuads(state)) {
      const pts = this.clippedPoly(q.corners);
      if (pts.length < 3) continue;
      if (pts.every((p) => p.x < -80 || p.x > W + 80 || p.y < -80 || p.y > H + 80)) continue;
      g.fillStyle = q.fill;
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.closePath(); g.fill();
      g.strokeStyle = q.fill; g.lineWidth = 1; g.stroke();
    }
  }

  poly(points, fill) {
    const g = this.ctx;
    if (points.length && Array.isArray(points[0])) points = this.clippedPoly(points);
    if (points.length < 3 || points.some((p) => !p)) return false;
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) g.lineTo(points[i].x, points[i].y);
    g.closePath(); g.fill();
    return true;
  }

  line3(a, b, style, width) {
    const g = this.ctx;
    const pa = this.project(a[0], a[1], a[2]), pb = this.project(b[0], b[1], b[2]);
    if (!pa || !pb) return;
    g.strokeStyle = style; g.lineWidth = width; g.lineCap = "round";
    g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke();
  }

  drawRunway(state) {
    const g = this.ctx;
    const y = RUNWAY.elev + 0.6, hw = RUNWAY.halfWidth;
    const corners = [
      [-hw, y, RUNWAY.zMin], [hw, y, RUNWAY.zMin],
      [hw, y, RUNWAY.zMax], [-hw, y, RUNWAY.zMax],
    ];
    if (!this.poly(corners, "#2e3049")) return;
    // Apron and threshold piano keys.
    this.poly([
      [-hw - 55, y - 0.2, 300], [hw + 55, y - 0.2, 300],
      [hw + 55, y - 0.2, 640], [-hw - 55, y - 0.2, 640],
    ], "#3a3d58");
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const x = i * 11;
      this.poly([
        [x - 3.4, y + 0.3, RUNWAY.zMax - 78], [x + 3.4, y + 0.3, RUNWAY.zMax - 78],
        [x + 3.4, y + 0.3, RUNWAY.zMax - 18], [x - 3.4, y + 0.3, RUNWAY.zMax - 18],
      ], "rgba(255,246,220,0.92)");
    }
    for (let z = RUNWAY.zMin + 70; z < RUNWAY.zMax - 60; z += 92) {
      this.line3([0, y + 0.4, z], [0, y + 0.4, z + 44], "rgba(255,214,120,0.95)", 3);
    }
    this.line3([-hw + 3, y + 0.4, RUNWAY.zMin], [-hw + 3, y + 0.4, RUNWAY.zMax], "rgba(255,255,255,0.8)", 2);
    this.line3([hw - 3, y + 0.4, RUNWAY.zMin], [hw - 3, y + 0.4, RUNWAY.zMax], "rgba(255,255,255,0.8)", 2);
    const num = this.project(0, y + 1, RUNWAY.zMax - 150);
    if (num && num.depth < 2600) {
      g.save();
      g.translate(num.x, num.y);
      g.scale(clamp(num.scale * 2.6, 0.4, 2.4), clamp(num.scale * 1.1, 0.2, 1));
      g.fillStyle = "rgba(255,246,220,0.95)";
      g.font = "bold 44px Georgia, serif";
      g.textAlign = "center";
      g.fillText("36", 0, 0);
      g.restore();
    }
    // Edge lanterns, brighter as you close in.
    for (const lamp of state.props.lamps) {
      const p = this.project(lamp.x, RUNWAY.elev + 5, lamp.z);
      if (!p || p.depth > 4200) continue;
      const r = clamp(p.scale * 3.2, 1.4, 7);
      const glow = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4);
      glow.addColorStop(0, "rgba(255,220,140,0.95)");
      glow.addColorStop(1, "rgba(255,170,80,0)");
      g.fillStyle = glow;
      g.beginPath(); g.arc(p.x, p.y, r * 4, 0, 6.29); g.fill();
      g.fillStyle = "#ffe9a8";
      g.beginPath(); g.arc(p.x, p.y, r * 0.55, 0, 6.29); g.fill();
    }
  }

  drawRing(ring, isNext, state) {
    const g = this.ctx;
    const pulse = 1 + Math.sin(state.time * 3.2) * 0.035;
    const radius = ring.radius * (isNext ? pulse : 1);
    // Two axes spanning the ring's disc.
    const n = { x: ring.nx, y: ring.ny, z: ring.nz };
    let u = cross(n, { x: 0, y: 1, z: 0 });
    if (Math.hypot(u.x, u.y, u.z) < 0.1) u = { x: 1, y: 0, z: 0 };
    u = norm(u);
    const v = cross(n, u);
    const pts = [];
    for (let i = 0; i <= 44; i++) {
      const a = (i / 44) * Math.PI * 2;
      pts.push(this.project(
        ring.x + (u.x * Math.cos(a) + v.x * Math.sin(a)) * radius,
        ring.y + (u.y * Math.cos(a) + v.y * Math.sin(a)) * radius,
        ring.z + (u.z * Math.cos(a) + v.z * Math.sin(a)) * radius));
    }
    const centre = this.project(ring.x, ring.y, ring.z);
    if (isNext && centre) {
      // Light pillar down to the sea so the gate reads from far away.
      const base = this.project(ring.x, Math.max(0, terrainHeight(ring.x, ring.z)), ring.z);
      if (base) {
        const grad = g.createLinearGradient(centre.x, centre.y, base.x, base.y);
        grad.addColorStop(0, "rgba(255,214,110,0.34)");
        grad.addColorStop(1, "rgba(255,170,80,0)");
        g.strokeStyle = grad;
        g.lineWidth = clamp(centre.scale * 9, 3, 26);
        g.beginPath(); g.moveTo(centre.x, centre.y); g.lineTo(base.x, base.y); g.stroke();
      }
    }
    const width = centre ? clamp(centre.scale * 5.2, 2, 17) : 3;
    const passes = isNext
      ? [["rgba(255,150,60,0.35)", width * 2.6], ["#ffd76e", width], ["#fff6d8", width * 0.42]]
      : ring.passed
        ? [["rgba(120,255,190,0.28)", width * 0.8]]
        : [["rgba(150,220,255,0.4)", width * 0.75]];
    for (const [style, w] of passes) {
      g.strokeStyle = style; g.lineWidth = w; g.lineJoin = "round";
      g.beginPath();
      let pen = false;
      for (const p of pts) {
        if (!p) { pen = false; continue; }
        if (!pen) { g.moveTo(p.x, p.y); pen = true; } else g.lineTo(p.x, p.y);
      }
      g.stroke();
    }
    // Lantern beads around the active ring.
    if (isNext) {
      for (let i = 0; i < 12; i++) {
        const p = pts[Math.floor(i * 44 / 12)];
        if (!p) continue;
        const r = clamp(p.scale * 3.4, 1.6, 8);
        g.fillStyle = i % 2 ? "#ff9d5c" : "#ffe9a8";
        g.beginPath(); g.arc(p.x, p.y, r, 0, 6.29); g.fill();
      }
    }
  }

  drawProps(state) {
    const g = this.ctx;
    const p = state.plane;
    const items = [];
    for (const t of state.props.trees) {
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < 3600) items.push({ kind: "tree", d, ...t });
    }
    for (const h of state.props.houses) items.push({ kind: "house", d: Math.hypot(h.x - p.x, h.z - p.z), ...h });
    for (const b of state.props.boats) {
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < 4200) items.push({ kind: "boat", d, ...b });
    }
    const lh = state.props.lighthouse;
    items.push({ kind: "lighthouse", d: Math.hypot(lh.x - p.x, lh.z - p.z), ...lh });
    items.sort((a, b) => b.d - a.d);

    for (const it of items) {
      if (it.kind === "tree") {
        const base = this.project(it.x, it.y, it.z);
        const top = this.project(it.x, it.y + it.size, it.z);
        if (!base || !top) continue;
        const w = clamp(base.scale * it.size * 0.42, 1, 26);
        g.fillStyle = it.hue > 0.72 ? "#7d9b4a" : "#2e6b4f";
        g.beginPath();
        g.moveTo(top.x, top.y); g.lineTo(base.x - w, base.y); g.lineTo(base.x + w, base.y);
        g.closePath(); g.fill();
      } else if (it.kind === "house") {
        const base = this.project(it.x, it.y, it.z);
        const roof = this.project(it.x, it.y + it.w * 0.62, it.z);
        if (!base || !roof) continue;
        const w = clamp(base.scale * it.w, 2, 90);
        const hgt = base.y - roof.y;
        g.fillStyle = "#e8d9bd";
        g.fillRect(base.x - w / 2, roof.y + hgt * 0.3, w, hgt * 0.7);
        g.fillStyle = "#a34a3e";
        g.beginPath();
        g.moveTo(base.x - w * 0.62, roof.y + hgt * 0.34);
        g.lineTo(base.x, roof.y);
        g.lineTo(base.x + w * 0.62, roof.y + hgt * 0.34);
        g.closePath(); g.fill();
        g.fillStyle = "rgba(255,205,110,0.95)";
        const ww = Math.max(1.5, w * 0.13);
        g.fillRect(base.x - w * 0.3, roof.y + hgt * 0.52, ww, ww * 1.25);
        g.fillRect(base.x + w * 0.16, roof.y + hgt * 0.52, ww, ww * 1.25);
      } else if (it.kind === "boat") {
        const base = this.project(it.x, 1, it.z);
        if (!base) continue;
        const w = clamp(base.scale * 26, 2, 46);
        g.fillStyle = "#4a3226";
        g.beginPath();
        g.moveTo(base.x - w, base.y); g.lineTo(base.x + w, base.y);
        g.lineTo(base.x + w * 0.62, base.y + w * 0.24); g.lineTo(base.x - w * 0.62, base.y + w * 0.24);
        g.closePath(); g.fill();
        if (it.sail) {
          g.fillStyle = "rgba(255,244,220,0.94)";
          g.beginPath();
          g.moveTo(base.x, base.y - w * 1.35);
          g.lineTo(base.x, base.y - 2);
          g.lineTo(base.x + w * 0.72, base.y - 2);
          g.closePath(); g.fill();
        }
      } else if (it.kind === "lighthouse") {
        const base = this.project(it.x, it.y, it.z);
        const top = this.project(it.x, it.y + 74, it.z);
        if (!base || !top) continue;
        const w = clamp(base.scale * 13, 3, 44);
        for (let i = 0; i < 5; i++) {
          const y0 = base.y - (base.y - top.y) * (i / 5);
          const y1 = base.y - (base.y - top.y) * ((i + 1) / 5);
          const ww = w * (1 - i * 0.09);
          g.fillStyle = i % 2 ? "#f3ead8" : "#c74b43";
          g.fillRect(base.x - ww / 2, y1, ww, y0 - y1);
        }
        const beamA = state.time * 0.55;
        const beamEnd = this.project(it.x + Math.cos(beamA) * 620, it.y + 66, it.z + Math.sin(beamA) * 620);
        if (beamEnd) {
          g.strokeStyle = "rgba(255,232,160,0.3)";
          g.lineWidth = clamp(base.scale * 16, 2, 30);
          g.beginPath(); g.moveTo(top.x, top.y); g.lineTo(beamEnd.x, beamEnd.y); g.stroke();
        }
        g.fillStyle = "#ffe9a8";
        g.beginPath(); g.arc(top.x, top.y, clamp(base.scale * 5, 2, 10), 0, 6.29); g.fill();
      }
    }
    // Clouds last among props: soft dusk-lit puffs.
    const clouds = state.props.clouds
      .map((c) => ({ ...c, d: Math.hypot(c.x - p.x, c.z - p.z) }))
      .filter((c) => c.d < 9000)
      .sort((a, b) => b.d - a.d);
    for (const c of clouds) {
      const driftX = c.x + ((state.time * c.drift) % 900);
      const pt = this.project(driftX, c.y, c.z);
      if (!pt) continue;
      const w = clamp(pt.scale * c.size, 24, 420);
      g.fillStyle = "rgba(255,196,168,0.2)";
      for (const [ox, oy, s] of [[-0.32, 0.08, 0.62], [0, -0.1, 0.85], [0.34, 0.06, 0.58]]) {
        g.beginPath();
        g.ellipse(pt.x + ox * w, pt.y + oy * w * 0.3, w * s * 0.5, w * s * 0.17, 0, 0, 6.29);
        g.fill();
      }
      g.fillStyle = "rgba(255,226,196,0.18)";
      g.beginPath();
      g.ellipse(pt.x, pt.y - w * 0.05, w * 0.34, w * 0.09, 0, 0, 6.29);
      g.fill();
    }
  }

  drawParticles(state) {
    const g = this.ctx;
    for (const pt of state.particles) {
      const s = this.project(pt.x, pt.y, pt.z);
      if (!s) continue;
      const r = clamp(s.scale * pt.size, 1, 12) * clamp(pt.life, 0, 1);
      g.fillStyle = pt.colour;
      g.globalAlpha = clamp(pt.life, 0, 1) * 0.9;
      g.beginPath(); g.arc(s.x, s.y, r, 0, 6.29); g.fill();
    }
    g.globalAlpha = 1;
  }

  // The aircraft from behind: built-up fuselage, lantern-lit wingtips,
  // spinning prop arc ahead of the nose, gear and control surfaces.
  drawAircraft(state) {
    const g = this.ctx;
    const p = state.plane;
    const cx = W / 2 + this.shiftX, cy = H * 0.635 - p.pitch * 150;
    g.save();
    g.translate(cx, cy);
    g.rotate(-p.roll * 0.62);
    const bob = Math.sin(state.time * 2.1) * 2.2;
    g.translate(0, bob);

    // Propeller blur disc, peeking above and beside the nose.
    g.save();
    g.translate(0, -64);
    g.fillStyle = "rgba(240,240,255,0.13)";
    g.beginPath(); g.ellipse(0, 0, 118, 104, 0, 0, 6.29); g.fill();
    g.strokeStyle = "rgba(255,240,210,0.34)"; g.lineWidth = 3;
    g.beginPath(); g.ellipse(0, 0, 118, 104, 0, 0, 6.29); g.stroke();
    for (let i = 0; i < 3; i++) {
      const a = p.propAngle + i * 2.094;
      g.strokeStyle = "rgba(70,52,44,0.5)"; g.lineWidth = 9; g.lineCap = "round";
      g.beginPath(); g.moveTo(0, 0);
      g.lineTo(Math.cos(a) * 112, Math.sin(a) * 98); g.stroke();
    }
    g.restore();

    const wing = (side) => {
      const grad = g.createLinearGradient(0, -30, side * 300, 46);
      grad.addColorStop(0, "#f2e3c2");
      grad.addColorStop(0.55, "#d94f43");
      grad.addColorStop(1, "#93353d");
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(side * 26, -26);
      g.lineTo(side * 292, 6);
      g.quadraticCurveTo(side * 306, 10, side * 300, 24);
      g.lineTo(side * 268, 34);
      g.lineTo(side * 34, 30);
      g.closePath(); g.fill();
      g.strokeStyle = "rgba(90,36,36,0.65)"; g.lineWidth = 2; g.stroke();
      // Aileron hinge and gold stripe.
      g.strokeStyle = "rgba(255,226,160,0.85)"; g.lineWidth = 5;
      g.beginPath(); g.moveTo(side * 70, -12); g.lineTo(side * 272, 14); g.stroke();
      g.strokeStyle = "rgba(70,30,34,0.55)"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(side * 150, 24); g.lineTo(side * 262, 29); g.stroke();
      // Registration roundel.
      g.fillStyle = "#ffe9a8";
      g.beginPath(); g.ellipse(side * 196, 8, 25, 10, side * 0.08, 0, 6.29); g.fill();
      g.fillStyle = "#31517d";
      g.beginPath(); g.ellipse(side * 196, 8, 15, 6, side * 0.08, 0, 6.29); g.fill();
      // Wingtip lantern.
      const lampColour = side < 0 ? "#ff5a4e" : "#57ff9a";
      const glow = g.createRadialGradient(side * 298, 16, 0, side * 298, 16, 34);
      glow.addColorStop(0, lampColour);
      glow.addColorStop(1, "rgba(255,255,255,0)");
      g.globalAlpha = 0.75; g.fillStyle = glow;
      g.beginPath(); g.arc(side * 298, 16, 34, 0, 6.29); g.fill();
      g.globalAlpha = 1; g.fillStyle = lampColour;
      g.beginPath(); g.arc(side * 298, 16, 5, 0, 6.29); g.fill();
    };
    wing(-1); wing(1);

    // Tailplane and fin with a paper-lantern emblem.
    g.fillStyle = "#c7433c";
    g.beginPath();
    g.moveTo(-104, 74); g.lineTo(104, 74); g.lineTo(82, 94); g.lineTo(-82, 94);
    g.closePath(); g.fill();
    g.strokeStyle = "rgba(255,226,160,0.8)"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(-96, 80); g.lineTo(96, 80); g.stroke();
    // Fuselage: tapered body, spine stripe, canopy and exhausts.
    const body = g.createLinearGradient(-46, 0, 46, 0);
    body.addColorStop(0, "#8e3a3d");
    body.addColorStop(0.28, "#e8d9bd");
    body.addColorStop(0.52, "#fff3d8");
    body.addColorStop(0.76, "#d9c49c");
    body.addColorStop(1, "#7e343c");
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(0, -92);
    g.quadraticCurveTo(34, -78, 42, -28);
    g.quadraticCurveTo(46, 34, 30, 88);
    g.quadraticCurveTo(14, 108, 0, 108);
    g.quadraticCurveTo(-14, 108, -30, 88);
    g.quadraticCurveTo(-46, 34, -42, -28);
    g.quadraticCurveTo(-34, -78, 0, -92);
    g.closePath(); g.fill();
    g.strokeStyle = "rgba(90,44,40,0.55)"; g.lineWidth = 2; g.stroke();
    g.fillStyle = "#d94f43";
    g.beginPath();
    g.moveTo(-9, -88); g.lineTo(9, -88); g.lineTo(13, 96); g.lineTo(-13, 96);
    g.closePath(); g.fill();
    const canopy = g.createLinearGradient(-24, -76, 24, -18);
    canopy.addColorStop(0, "#bfe6ff");
    canopy.addColorStop(0.5, "#3f6ea8");
    canopy.addColorStop(1, "#1d2c50");
    g.fillStyle = canopy;
    g.beginPath();
    g.moveTo(0, -80);
    g.quadraticCurveTo(25, -70, 24, -34);
    g.quadraticCurveTo(20, -8, 0, -4);
    g.quadraticCurveTo(-20, -8, -24, -34);
    g.quadraticCurveTo(-25, -70, 0, -80);
    g.closePath(); g.fill();
    g.fillStyle = "rgba(255,255,255,0.5)";
    g.beginPath(); g.ellipse(-9, -56, 6, 17, 0.24, 0, 6.29); g.fill();
    g.fillStyle = "#2c2c38";
    g.beginPath(); g.arc(0, -88, 10, 0, 6.29); g.fill();

    // Tail fin nearest the camera, carrying the paper-lantern emblem.
    const finGrad = g.createLinearGradient(0, 14, 0, 110);
    finGrad.addColorStop(0, "#31517d"); finGrad.addColorStop(1, "#1d2c50");
    g.fillStyle = finGrad;
    g.beginPath();
    g.moveTo(-6, 110); g.lineTo(-4, 34);
    g.quadraticCurveTo(0, 14, 15, 30);
    g.lineTo(27, 96); g.lineTo(16, 110);
    g.closePath(); g.fill();
    g.strokeStyle = "rgba(255,226,160,0.7)"; g.lineWidth = 1.8; g.stroke();
    g.fillStyle = "#ffd76e";
    g.beginPath(); g.ellipse(8, 62, 9.5, 14, 0, 0, 6.29); g.fill();
    g.strokeStyle = "#b4652f"; g.lineWidth = 1.5;
    for (const off of [-5.5, 0, 5.5]) {
      g.beginPath(); g.moveTo(8 + off, 50); g.lineTo(8 + off, 74); g.stroke();
    }

    if (p.gearDown) {
      g.strokeStyle = "#3a3d4a"; g.lineWidth = 6; g.lineCap = "round";
      for (const side of [-1, 1]) {
        g.beginPath(); g.moveTo(side * 30, 52); g.lineTo(side * 52, 96); g.stroke();
        g.fillStyle = "#22222c";
        g.beginPath(); g.ellipse(side * 54, 104, 11, 15, 0, 0, 6.29); g.fill();
        g.fillStyle = "#c9ccd6";
        g.beginPath(); g.arc(side * 54, 104, 5, 0, 6.29); g.fill();
      }
    }
    if (p.boost) {
      const flame = g.createRadialGradient(0, 112, 2, 0, 150, 62);
      flame.addColorStop(0, "rgba(255,240,190,0.95)");
      flame.addColorStop(0.4, "rgba(255,150,70,0.65)");
      flame.addColorStop(1, "rgba(255,90,50,0)");
      g.fillStyle = flame;
      g.beginPath(); g.ellipse(0, 138, 20, 44, 0, 0, 6.29); g.fill();
    }
    g.restore();
  }

  // Cockpit: canopy frame, nose and prop, lit instrument panel and yoke.
  drawCockpit(state, drawGauges) {
    const g = this.ctx;
    const p = state.plane;
    // Nose and spinning prop ahead.
    g.save();
    g.translate(W / 2, H * 0.52 - p.pitch * 90);
    g.fillStyle = "rgba(240,240,255,0.1)";
    g.beginPath(); g.ellipse(0, -42, 168, 150, 0, 0, 6.29); g.fill();
    g.strokeStyle = "rgba(255,240,210,0.3)"; g.lineWidth = 3;
    g.beginPath(); g.ellipse(0, -42, 168, 150, 0, 0, 6.29); g.stroke();
    for (let i = 0; i < 3; i++) {
      const a = p.propAngle + i * 2.094;
      g.strokeStyle = "rgba(70,52,44,0.42)"; g.lineWidth = 13; g.lineCap = "round";
      g.beginPath(); g.moveTo(0, -42);
      g.lineTo(Math.cos(a) * 162, -42 + Math.sin(a) * 144); g.stroke();
    }
    const nose = g.createLinearGradient(-120, 0, 120, 0);
    nose.addColorStop(0, "#8e3a3d"); nose.addColorStop(0.5, "#f2e3c2"); nose.addColorStop(1, "#7e343c");
    g.fillStyle = nose;
    g.beginPath();
    g.moveTo(-128, 190); g.quadraticCurveTo(-92, 10, 0, -34);
    g.quadraticCurveTo(92, 10, 128, 190);
    g.closePath(); g.fill();
    g.fillStyle = "#d94f43";
    g.beginPath(); g.moveTo(-17, 190); g.lineTo(-7, -26); g.lineTo(7, -26); g.lineTo(17, 190); g.closePath(); g.fill();
    g.restore();

    // Canopy pillars and glareshield.
    g.fillStyle = "#232740";
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(150, 0); g.lineTo(310, H * 0.62); g.lineTo(190, H); g.lineTo(0, H);
    g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(W, 0); g.lineTo(W - 150, 0); g.lineTo(W - 310, H * 0.62); g.lineTo(W - 190, H); g.lineTo(W, H);
    g.closePath(); g.fill();
    g.fillRect(0, 0, W, 34);

    // Instrument panel.
    const panelY = H * 0.665;
    const panel = g.createLinearGradient(0, panelY, 0, H);
    panel.addColorStop(0, "#343a5c"); panel.addColorStop(1, "#171b33");
    g.fillStyle = panel;
    g.beginPath();
    g.moveTo(150, H); g.lineTo(255, panelY);
    g.quadraticCurveTo(W / 2, panelY - 46, W - 255, panelY);
    g.lineTo(W - 150, H);
    g.closePath(); g.fill();
    g.strokeStyle = "rgba(255,214,140,0.5)"; g.lineWidth = 2; g.stroke();
    if (drawGauges) drawGauges(g, panelY);

    // Yoke, turning with roll input.
    g.save();
    g.translate(W / 2, H * 0.94);
    g.rotate(p.roll * 0.7);
    g.strokeStyle = "#101322"; g.lineWidth = 17; g.lineCap = "round";
    g.beginPath(); g.moveTo(-118, -34); g.quadraticCurveTo(0, 26, 118, -34); g.stroke();
    g.strokeStyle = "#4a5070"; g.lineWidth = 5;
    g.beginPath(); g.moveTo(-118, -38); g.quadraticCurveTo(0, 20, 118, -38); g.stroke();
    g.fillStyle = "#ffd76e";
    g.beginPath(); g.arc(0, 4, 13, 0, 6.29); g.fill();
    g.restore();
  }

  draw(state, dt, drawGauges) {
    this.shiftX = state.viewShiftX || 0;
    this.updateCamera(state, dt);
    this.drawSky(state);
    this.drawSea(state);
    this.drawTerrain(state);
    this.drawRunway(state);
    const far = [...state.rings].sort((a, b) =>
      Math.hypot(b.x - state.plane.x, b.z - state.plane.z)
      - Math.hypot(a.x - state.plane.x, a.z - state.plane.z));
    for (const ring of far) this.drawRing(ring, ring === state.rings[state.nextRing], state);
    this.drawProps(state);
    this.drawParticles(state);
    if (state.cameraMode === "cockpit") this.drawCockpit(state, drawGauges);
    else this.drawAircraft(state);
    // Dusk vignette to seat the scene.
    const g = this.ctx;
    const vig = g.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
    vig.addColorStop(0, "rgba(10,10,40,0)");
    vig.addColorStop(1, "rgba(10,10,40,0.34)");
    g.fillStyle = vig;
    g.fillRect(0, 0, W, H);
  }
}
