// Lantern Runway HUD and screens: compass tape, speed and altitude tapes,
// artificial horizon, minimap, target arrow, title, help, pause and results.

import { COURSES, RUNWAY, islandList, headingName } from "./world.js";
import { clamp, headingDeg } from "./flight.js";

const W = 1280, H = 720;
const INK = "#fff3d8", AMBER = "#ffd76e", PANEL = "rgba(16,20,48,0.72)";

export const TITLE_LAYOUT = {
  cards: COURSES.map((c, i) => ({ x: 76, y: 252 + i * 96, w: 506, h: 84, course: c })),
  start: { x: 76, y: 552, w: 506, h: 62 },
};
export const END_LAYOUT = { again: { x: 440, y: 548, w: 400, h: 58 } };

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function panel(g, x, y, w, h, fill = PANEL) {
  roundRect(g, x, y, w, h, 14);
  g.fillStyle = fill; g.fill();
  g.strokeStyle = "rgba(255,214,140,0.55)"; g.lineWidth = 1.6; g.stroke();
}

function text(g, str, x, y, size, colour = INK, align = "left", weight = "bold", font = "Georgia, serif") {
  g.fillStyle = colour;
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillText(str, x, y);
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function drawCompass(g, state) {
  const heading = headingDeg(state.plane);
  const x = W / 2 - 270, y = 18, w = 540, h = 52;
  panel(g, x, y, w, h, "rgba(16,20,48,0.62)");
  g.save();
  roundRect(g, x + 4, y + 4, w - 8, h - 8, 10);
  g.clip();
  for (let d = -70; d <= 70; d += 5) {
    const deg = Math.round((heading + d) / 5) * 5;
    const offset = ((deg - heading + 540) % 360) - 180;
    const px = W / 2 + offset * 3.6;
    const major = ((deg % 45) + 360) % 45 === 0;
    g.strokeStyle = major ? AMBER : "rgba(255,243,216,0.65)";
    g.lineWidth = major ? 2.4 : 1.2;
    g.beginPath(); g.moveTo(px, y + h - 8); g.lineTo(px, y + h - (major ? 24 : 15)); g.stroke();
    if (major) text(g, headingName(deg), px, y + 17, 19, AMBER, "center");
    else if (((deg % 30) + 360) % 30 === 0) {
      text(g, String(((deg % 360) + 360) % 360 / 10).padStart(2, "0"), px, y + 16, 14, INK, "center", "bold", "Arial, sans-serif");
    }
  }
  g.restore();
  g.fillStyle = "#ff8a5c";
  g.beginPath();
  g.moveTo(W / 2 - 9, y + h + 2); g.lineTo(W / 2 + 9, y + h + 2); g.lineTo(W / 2, y + h + 15);
  g.closePath(); g.fill();
  text(g, `HDG ${String(Math.round(heading)).padStart(3, "0")}° ${headingName(heading)}`,
    W / 2, y + h + 32, 21, INK, "center", "bold", "Arial, sans-serif");
}

function tapeBox(g, x, y, label, value, unit, colour = AMBER) {
  panel(g, x, y, 158, 86, "rgba(16,20,48,0.66)");
  text(g, label, x + 79, y + 19, 16, "#ffc9a3", "center", "bold", "Arial, sans-serif");
  text(g, value, x + 79, y + 50, 36, colour, "center", "bold", "Arial, sans-serif");
  text(g, unit, x + 79, y + 74, 13, INK, "center", "normal", "Arial, sans-serif");
}

function drawHorizon(g, state, cx, cy, r) {
  const p = state.plane;
  g.save();
  g.beginPath(); g.arc(cx, cy, r, 0, 6.29); g.clip();
  g.translate(cx, cy);
  g.rotate(p.roll);
  const pitchPx = clamp(p.pitch, -0.7, 0.7) * r * 1.15;
  g.fillStyle = "#3f6ea8";
  g.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  g.fillStyle = "#8a5a3b";
  g.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  g.strokeStyle = "#fff3d8"; g.lineWidth = 2;
  g.beginPath(); g.moveTo(-r * 1.6, pitchPx); g.lineTo(r * 1.6, pitchPx); g.stroke();
  for (const off of [-0.4, -0.2, 0.2, 0.4]) {
    const yy = pitchPx + off * r * 1.15;
    g.beginPath(); g.moveTo(-r * 0.34, yy); g.lineTo(r * 0.34, yy); g.stroke();
  }
  g.restore();
  g.strokeStyle = "rgba(255,214,140,0.85)"; g.lineWidth = 2.4;
  g.beginPath(); g.arc(cx, cy, r, 0, 6.29); g.stroke();
  g.strokeStyle = AMBER; g.lineWidth = 3.4; g.lineCap = "round";
  g.beginPath();
  g.moveTo(cx - r * 0.62, cy); g.lineTo(cx - r * 0.2, cy); g.lineTo(cx, cy + r * 0.14);
  g.lineTo(cx + r * 0.2, cy); g.lineTo(cx + r * 0.62, cy);
  g.stroke();
}

function drawMinimap(g, state) {
  const cx = W - 118, cy = H - 118, r = 92;
  g.save();
  g.beginPath(); g.arc(cx, cy, r, 0, 6.29); g.clip();
  g.fillStyle = "rgba(24,38,78,0.88)";
  g.fillRect(cx - r, cy - r, r * 2, r * 2);
  const scale = r / 4300;
  for (const isle of islandList()) {
    const x = cx + isle.x * scale, y = cy + isle.z * scale;
    g.fillStyle = "rgba(104,164,92,0.9)";
    g.beginPath(); g.ellipse(x, y, isle.sigma * scale * 0.92, isle.sigma * scale * 0.92, 0, 0, 6.29); g.fill();
    g.strokeStyle = "rgba(244,214,150,0.65)"; g.lineWidth = 1.4; g.stroke();
  }
  g.strokeStyle = "#fff3d8"; g.lineWidth = 3;
  g.beginPath();
  g.moveTo(cx + RUNWAY.x * scale, cy + RUNWAY.zMin * scale);
  g.lineTo(cx + RUNWAY.x * scale, cy + RUNWAY.zMax * scale);
  g.stroke();
  state.rings.forEach((ring, i) => {
    const x = cx + ring.x * scale, y = cy + ring.z * scale;
    g.strokeStyle = ring.passed ? "#57ff9a" : i === state.nextRing ? AMBER : "rgba(150,220,255,0.8)";
    g.lineWidth = i === state.nextRing ? 3.4 : 2;
    g.beginPath(); g.arc(x, y, i === state.nextRing ? 8 : 5.5, 0, 6.29); g.stroke();
  });
  const px = cx + state.plane.x * scale, py = cy + state.plane.z * scale;
  g.save();
  g.translate(px, py);
  g.rotate(state.plane.yaw);
  g.fillStyle = "#ff8a5c";
  g.beginPath();
  g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8);
  g.closePath(); g.fill();
  g.restore();
  g.restore();
  g.strokeStyle = "rgba(255,214,140,0.8)"; g.lineWidth = 2.2;
  g.beginPath(); g.arc(cx, cy, r, 0, 6.29); g.stroke();
  text(g, "N", cx, cy - r + 13, 16, AMBER, "center", "bold", "Arial, sans-serif");
}

function drawTargetArrow(g, state) {
  const target = state.nextRing < state.rings.length
    ? state.rings[state.nextRing]
    : { x: RUNWAY.x, y: RUNWAY.elev, z: RUNWAY.zMax - 160 };
  const dx = target.x - state.plane.x, dz = target.z - state.plane.z;
  const dist = Math.hypot(dx, dz);
  const bearing = Math.atan2(dx, -dz);
  let rel = bearing - state.plane.yaw;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  const cx = W / 2, cy = H * 0.4, orbit = 128;
  const ax = cx + Math.sin(rel) * orbit;
  const ay = cy - Math.cos(rel) * orbit * 0.72;
  g.save();
  g.translate(ax, ay);
  g.rotate(rel);
  g.fillStyle = AMBER;
  g.strokeStyle = "rgba(80,40,10,0.8)"; g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(0, -17); g.lineTo(11, 10); g.lineTo(0, 4); g.lineTo(-11, 10);
  g.closePath(); g.fill(); g.stroke();
  g.restore();
  const label = state.nextRing < state.rings.length
    ? `${state.rings[state.nextRing].label} · ${Math.round(dist)} m`
    : `Land runway 36 · ${Math.round(dist)} m`;
  text(g, label, cx, cy - orbit * 0.72 - 34, 19, AMBER, "center", "bold", "Arial, sans-serif");
}

export function drawHud(g, state) {
  const p = state.plane;
  const knots = Math.round(p.speed * 1.944);
  const feet = Math.max(0, Math.round(p.y * 3.281));
  drawCompass(g, state);
  tapeBox(g, 22, 112, "AIRSPEED", String(knots), "knots", p.stalled ? "#ff6a5c" : AMBER);
  tapeBox(g, W - 180, 112, "ALTITUDE", feet.toLocaleString("en-US"), "feet");
  text(g, `${p.verticalSpeed >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(p.verticalSpeed * 197))} ft/min`,
    W - 101, 220, 16, INK, "center", "bold", "Arial, sans-serif");

  panel(g, 22, 18, 330, 76, "rgba(16,20,48,0.62)");
  text(g, state.course.name.toUpperCase(), 40, 40, 19, AMBER);
  text(g, `Rings ${Math.min(state.nextRing, state.rings.length)}/${state.rings.length}   Score ${state.score.toLocaleString("en-US")}`,
    40, 68, 18, INK, "left", "bold", "Arial, sans-serif");

  panel(g, W - 252, 18, 230, 76, "rgba(16,20,48,0.62)");
  text(g, `TIME ${formatTime(state.elapsed)}`, W - 137, 40, 21, INK, "center", "bold", "Arial, sans-serif");
  text(g, `par ${formatTime(state.course.par)} · ${state.cameraMode === "cockpit" ? "cockpit" : "chase"}${state.muted ? " · muted" : ""}`,
    W - 137, 68, 15, "#ffc9a3", "center", "normal", "Arial, sans-serif");

  drawTargetArrow(g, state);
  if (state.cameraMode !== "cockpit") drawHorizon(g, state, 104, H - 196, 58);
  drawMinimap(g, state);

  // Throttle, fuel and gear along the bottom left.
  const bx = 22, by = H - 96;
  panel(g, bx, by, 300, 76, "rgba(16,20,48,0.66)");
  text(g, "THR", bx + 34, by + 22, 15, "#ffc9a3", "center", "bold", "Arial, sans-serif");
  g.fillStyle = "rgba(255,255,255,0.16)";
  g.fillRect(bx + 66, by + 14, 196, 15);
  g.fillStyle = p.boost ? "#ff8a5c" : AMBER;
  g.fillRect(bx + 66, by + 14, 196 * p.throttle, 15);
  text(g, "FUEL", bx + 34, by + 52, 15, "#ffc9a3", "center", "bold", "Arial, sans-serif");
  g.fillStyle = "rgba(255,255,255,0.16)";
  g.fillRect(bx + 66, by + 44, 196, 15);
  g.fillStyle = p.fuel < 18 ? "#ff6a5c" : "#57c98a";
  g.fillRect(bx + 66, by + 44, 196 * clamp(p.fuel / 100, 0, 1), 15);
  text(g, p.gearDown ? "GEAR ▼" : "GEAR ▲", bx + 268, by + 38, 14,
    p.gearDown ? "#57ff9a" : "#ffc9a3", "center", "bold", "Arial, sans-serif");

  if (p.stalled && Math.sin(state.time * 9) > -0.2) {
    panel(g, W / 2 - 150, 128, 300, 48, "rgba(120,24,24,0.82)");
    text(g, "⚠ STALL — nose down, add power", W / 2, 152, 20, "#ffe2d8", "center", "bold", "Arial, sans-serif");
  } else if (p.fuel < 15 && state.mode === "playing") {
    panel(g, W / 2 - 130, 128, 260, 44, "rgba(120,70,16,0.82)");
    text(g, "LOW FUEL — head home", W / 2, 150, 19, "#ffe9bd", "center", "bold", "Arial, sans-serif");
  }
  if (state.message && state.time < state.messageUntil) {
    const fade = clamp((state.messageUntil - state.time) / 0.5, 0, 1);
    g.globalAlpha = fade;
    panel(g, W / 2 - 330, 104, 660, 44, "rgba(16,20,48,0.78)");
    text(g, state.message, W / 2, 126, 23, AMBER, "center");
    g.globalAlpha = 1;
  }
  text(g, "W/S pitch · A/D roll · Q/E rudder · Shift/Ctrl throttle · Space boost · G gear · C camera · H help · M mute · Esc pause",
    W / 2, H - 14, 14.5, "rgba(255,243,216,0.82)", "center", "normal", "Arial, sans-serif");
}

function gauge(g, cx, cy, r, label, fraction, valueText, colour = AMBER) {
  g.fillStyle = "#10142e";
  g.beginPath(); g.arc(cx, cy, r, 0, 6.29); g.fill();
  g.strokeStyle = "rgba(255,214,140,0.9)"; g.lineWidth = 2.4;
  g.beginPath(); g.arc(cx, cy, r, 0, 6.29); g.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    g.strokeStyle = "rgba(255,243,216,0.75)"; g.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8);
    g.lineTo(cx + Math.cos(a) * r * 0.93, cy + Math.sin(a) * r * 0.93);
    g.stroke();
  }
  const a = Math.PI * 0.75 + clamp(fraction, 0, 1) * Math.PI * 1.5;
  g.strokeStyle = colour; g.lineWidth = 3.4; g.lineCap = "round";
  g.beginPath(); g.moveTo(cx, cy);
  g.lineTo(cx + Math.cos(a) * r * 0.76, cy + Math.sin(a) * r * 0.76);
  g.stroke();
  g.fillStyle = AMBER;
  g.beginPath(); g.arc(cx, cy, 4.5, 0, 6.29); g.fill();
  text(g, label, cx, cy + r * 0.52, 13, "#ffc9a3", "center", "bold", "Arial, sans-serif");
  text(g, valueText, cx, cy - r * 0.42, 16, INK, "center", "bold", "Arial, sans-serif");
}

export function drawCockpitGauges(g, state, panelY) {
  const p = state.plane;
  const cy = panelY + 92, r = 54;
  const xs = [392, 512, 640, 768, 888];
  gauge(g, xs[0], cy, r, "KNOTS", p.speed * 1.944 / 230, String(Math.round(p.speed * 1.944)));
  drawHorizon(g, state, xs[1], cy, r);
  text(g, "HORIZON", xs[1], cy + r * 0.74, 12, "#ffe9bd", "center", "bold", "Arial, sans-serif");
  gauge(g, xs[2], cy, r, "FEET", (p.y * 3.281) / 4000, String(Math.round(p.y * 3.281)));
  gauge(g, xs[3], cy, r, "HEADING", headingDeg(p) / 360, `${String(Math.round(headingDeg(p))).padStart(3, "0")}°`);
  gauge(g, xs[4], cy, r, "FUEL", p.fuel / 100, `${Math.round(p.fuel)}%`, p.fuel < 18 ? "#ff6a5c" : "#57c98a");
  text(g, p.gearDown ? "● GEAR DOWN" : "○ GEAR UP", 640, panelY + 8, 16,
    p.gearDown ? "#57ff9a" : "#ffc9a3", "center", "bold", "Arial, sans-serif");
}

export function drawTitle(g, state) {
  panel(g, 44, 30, 570, 660, "rgba(13,16,42,0.82)");
  text(g, "🏮 LANTERN RUNWAY", 76, 82, 47, AMBER);
  text(g, "Dusk archipelago flight — thread every glowing ring,", 78, 126, 20, INK, "left", "normal");
  text(g, "then bring her home to Lantern Field before dark.", 78, 152, 20, INK, "left", "normal");
  text(g, "CHOOSE YOUR COURSE", 78, 222, 17, "#ffc9a3", "left", "bold", "Arial, sans-serif");
  TITLE_LAYOUT.cards.forEach((card, i) => {
    const selected = i === state.selectedCourse;
    roundRect(g, card.x, card.y, card.w, card.h, 12);
    g.fillStyle = selected ? "rgba(217,79,67,0.88)" : "rgba(49,65,110,0.72)";
    g.fill();
    g.strokeStyle = selected ? AMBER : "rgba(255,214,140,0.4)";
    g.lineWidth = selected ? 3 : 1.4; g.stroke();
    text(g, `${i + 1}. ${card.course.name}`, card.x + 22, card.y + 25, 24, INK);
    text(g, `${card.course.rings} rings · par ${formatTime(card.course.par)} · wind ${card.course.wind} m/s`,
      card.x + 384, card.y + 25, 16, AMBER, "center", "bold", "Arial, sans-serif");
    text(g, card.course.blurb, card.x + 22, card.y + 58, 16.5, "#ffe9bd", "left", "normal");
  });
  const s = TITLE_LAYOUT.start;
  roundRect(g, s.x, s.y, s.w, s.h, 14);
  const grad = g.createLinearGradient(s.x, s.y, s.x, s.y + s.h);
  grad.addColorStop(0, "#ffb35c"); grad.addColorStop(1, "#e05a3c");
  g.fillStyle = grad; g.fill();
  g.strokeStyle = "#ffe9a8"; g.lineWidth = 2.4; g.stroke();
  text(g, "▶  TAKE OFF  (Enter)", s.x + s.w / 2, s.y + s.h / 2 + 1, 27, "#2c1608", "center");
  text(g, "W/S pitch · A/D roll · mouse steers · Shift/Ctrl throttle", 329, 642, 16, INK, "center", "normal", "Arial, sans-serif");
  text(g, "Space boost · G gear · C cockpit · H help · M mute", 329, 666, 16, INK, "center", "normal", "Arial, sans-serif");
}

export function drawHelp(g) {
  g.fillStyle = "rgba(8,10,32,0.55)";
  g.fillRect(0, 0, W, H);
  panel(g, 300, 92, 680, 536, "rgba(13,16,42,0.94)");
  text(g, "HOW TO FLY", W / 2, 140, 36, AMBER, "center");
  const rows = [
    ["Pitch / roll", "W S A D or arrow keys (mouse steers too)"],
    ["Rudder", "Q / E — tidy the nose in a turn"],
    ["Throttle", "Shift up · Ctrl down · + / − also work"],
    ["Boost / brake", "Space burns fuel fast · B air-brake"],
    ["Landing gear", "G — gear must be down to land"],
    ["Camera / sound", "C chase ↔ cockpit · M mute"],
    ["Pause / restart", "Esc or P · R flies the course again"],
    ["The sortie", "Fly through each gold ring in order,"],
    ["", "then land gently along runway 36."],
    ["Watch out", "Stall below ~55 kt, fuel, hillsides, sea."],
  ];
  rows.forEach(([a, b], i) => {
    text(g, a, 356, 196 + i * 40, 19, AMBER);
    text(g, b, 548, 196 + i * 40, 19, INK, "left", "normal", "Arial, sans-serif");
  });
  text(g, "Press H or Esc to return to the sky", W / 2, 592, 18, "#ffc9a3", "center", "normal", "Arial, sans-serif");
}

export function drawPause(g, state) {
  g.fillStyle = "rgba(8,10,32,0.5)";
  g.fillRect(0, 0, W, H);
  panel(g, 390, 196, 500, 300, "rgba(13,16,42,0.94)");
  text(g, "⏸ PAUSED", W / 2, 262, 40, AMBER, "center");
  text(g, `${state.course.name} · rings ${Math.min(state.nextRing, state.rings.length)}/${state.rings.length} · ${formatTime(state.elapsed)}`,
    W / 2, 316, 20, INK, "center", "normal", "Arial, sans-serif");
  text(g, "Esc resume · R restart · H help · M mute", W / 2, 368, 19, INK, "center", "normal", "Arial, sans-serif");
  text(g, "The lanterns will wait for you.", W / 2, 424, 18, "#ffc9a3", "center", "normal");
}

export function drawEnd(g, state) {
  const won = state.mode === "win";
  if (!won) {
    const grad = g.createRadialGradient(W / 2, H / 2, 180, W / 2, H / 2, 640);
    grad.addColorStop(0, "rgba(80,10,10,0)");
    grad.addColorStop(1, "rgba(80,10,10,0.55)");
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
  }
  panel(g, 330, 86, 620, 520, "rgba(13,16,42,0.9)");
  if (won) {
    const s = state.finalScore;
    text(g, "🏮 COURSE COMPLETE!", W / 2, 140, 42, AMBER, "center");
    text(g, `Home before dark — grade ${state.grade}`, W / 2, 186, 22, INK, "center", "normal");
    const rows = [
      ["Rings threaded", s.ringPoints],
      ["Centre-of-ring bonuses", s.centreBonuses],
      ["Time bonus", s.timeBonus],
      ["Fuel remaining", s.fuelBonus],
      ["Landing", s.landingBonus],
      ["Damage", s.damagePenalty ? -s.damagePenalty : 0],
    ];
    rows.forEach(([label, value], i) => {
      text(g, label, 420, 238 + i * 38, 20, INK, "left", "normal", "Arial, sans-serif");
      text(g, value.toLocaleString("en-US"), 862, 238 + i * 38, 20, value < 0 ? "#ff8a7a" : AMBER,
        "right", "bold", "Arial, sans-serif");
    });
    g.strokeStyle = "rgba(255,214,140,0.6)"; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(410, 470); g.lineTo(870, 470); g.stroke();
    text(g, `TOTAL  ${s.total.toLocaleString("en-US")}   ·   ${formatTime(state.elapsed)}`,
      W / 2, 502, 29, AMBER, "center", "bold", "Arial, sans-serif");
  } else {
    text(g, "💥 DOWN IN THE DUSK", W / 2, 150, 40, "#ff9a7a", "center");
    text(g, state.crashReason || "The sortie ended early.", W / 2, 206, 21, INK, "center", "normal");
    text(g, `${state.course.name}: ${Math.min(state.nextRing, state.rings.length)} of ${state.rings.length} rings · ${formatTime(state.elapsed)} flown`,
      W / 2, 258, 20, "#ffc9a3", "center", "normal", "Arial, sans-serif");
    text(g, "The islanders fish you out, dry the logbook,", W / 2, 330, 20, INK, "center", "normal");
    text(g, "and light the runway lanterns again.", W / 2, 362, 20, INK, "center", "normal");
    text(g, `Score ${state.score.toLocaleString("en-US")}`, W / 2, 440, 26, AMBER, "center", "bold", "Arial, sans-serif");
  }
  const b = END_LAYOUT.again;
  roundRect(g, b.x, b.y, b.w, b.h, 14);
  const grad = g.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
  grad.addColorStop(0, "#ffb35c"); grad.addColorStop(1, "#e05a3c");
  g.fillStyle = grad; g.fill();
  g.strokeStyle = "#ffe9a8"; g.lineWidth = 2.4; g.stroke();
  text(g, won ? "▶  FLY IT AGAIN  (Enter)" : "▶  TRY AGAIN  (Enter)", b.x + b.w / 2, b.y + b.h / 2 + 1, 24, "#2c1608", "center");
}
