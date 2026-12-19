// Lantern Runway: game state, keyboard and mouse input, the main loop,
// ring scoring, landing verdicts, particles and screenshot scene presets.

import { COURSES, makeRings, makeProps, RUNWAY } from "./world.js";
import { newPlane, stepFlight, ringCrossing, groundContact, scoreFor, gradeFor, clamp } from "./flight.js";
import { Renderer } from "./render.js";
import { drawHud, drawCockpitGauges, drawTitle, drawHelp, drawPause, drawEnd, TITLE_LAYOUT, END_LAYOUT } from "./hud.js";
import { FlightAudio } from "./audio.js";

const canvas = document.getElementById("game");
if (!canvas || !canvas.getContext) document.body.classList.add("no-canvas");
const renderer = new Renderer(canvas);
const ctx = renderer.ctx;
const audio = new FlightAudio();
const props = makeProps();

const state = {
  mode: "title",            // title | playing | paused | help | win | crash
  returnMode: "title",
  selectedCourse: 1,
  course: COURSES[1],
  plane: newPlane(),
  rings: makeRings(COURSES[1].rings),
  nextRing: 0,
  props,
  particles: [],
  elapsed: 0, time: 0, score: 0, centreBonuses: 0,
  message: "", messageUntil: 0,
  cameraMode: "chase", muted: false,
  viewShiftX: 215, snapCamera: true,
  finalScore: null, grade: "", crashReason: "",
  warnedStallAt: -9,
};

const keys = new Set();
const mouse = { x: 640, y: 360, active: false, down: false };

function banner(message, seconds = 2.6) {
  state.message = message;
  state.messageUntil = state.time + seconds;
}

function startCourse(index) {
  state.selectedCourse = index;
  state.course = COURSES[index];
  state.plane = newPlane();
  state.plane.fuel = state.course.fuel;
  state.rings = makeRings(state.course.rings);
  state.nextRing = 0;
  state.elapsed = 0;
  state.score = 0;
  state.centreBonuses = 0;
  state.particles = [];
  state.finalScore = null;
  state.crashReason = "";
  state.mode = "playing";
  state.viewShiftX = 0;
  state.snapCamera = true;
  audio.ensureStarted();
  banner(`${state.course.name}: thread Ring 1 over the north shore!`, 3.4);
}

function toTitle() {
  state.mode = "title";
  state.course = COURSES[state.selectedCourse];
  state.plane = newPlane();
  state.plane.x = 240; state.plane.y = 345; state.plane.z = 1250;
  state.plane.yaw = -0.14; state.plane.pitch = 0.03; state.plane.roll = -0.12;
  state.rings = makeRings(state.course.rings);
  state.nextRing = 0;
  state.viewShiftX = 215;
  state.snapCamera = true;
}

function burst(x, y, z, colour, count = 42, speed = 26) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1);
    state.particles.push({
      x, y, z,
      vx: Math.sin(b) * Math.cos(a) * speed * (0.4 + Math.random()),
      vy: Math.cos(b) * speed * 0.7 + 4,
      vz: Math.sin(b) * Math.sin(a) * speed * (0.4 + Math.random()),
      life: 1, decay: 0.55 + Math.random() * 0.5,
      size: 2.4 + Math.random() * 3.4, colour,
    });
  }
}

function readInput() {
  const down = (...codes) => codes.some((c) => keys.has(c));
  let pitch = (down("KeyW", "ArrowUp") ? 1 : 0) - (down("KeyS", "ArrowDown") ? 1 : 0);
  let roll = (down("KeyD", "ArrowRight") ? 1 : 0) - (down("KeyA", "ArrowLeft") ? 1 : 0);
  const rudder = (down("KeyE") ? 1 : 0) - (down("KeyQ") ? 1 : 0);
  if (mouse.active && pitch === 0 && roll === 0) {
    roll = clamp((mouse.x - 640) / 330, -1, 1);
    pitch = clamp((360 - mouse.y) / 300, -1, 1);
    if (Math.abs(roll) < 0.09) roll = 0;
    if (Math.abs(pitch) < 0.09) pitch = 0;
  }
  return {
    pitch, roll, rudder,
    throttleDelta: (down("ShiftLeft", "ShiftRight", "Equal") ? 1 : 0)
      - (down("ControlLeft", "ControlRight", "Minus") ? 1 : 0),
    boost: down("Space"),
    brake: down("KeyB"),
  };
}

function handleEvents(events) {
  for (const event of events) {
    if (event === "fuel-empty") banner("Tanks dry — glide her home!", 3.4);
    if (event === "takeoff") banner("Airborne again. The rings are waiting.", 2.6);
    if (event === "edge-of-chart") banner("Edge of the chart — turn back to the lanterns.", 2.6);
    if (event === "runway-excursion") {
      state.plane.damage += 18;
      banner("Off the runway edge! Mind the lanterns.", 2.4);
    }
  }
}

function updatePlaying(dt) {
  state.elapsed += dt;
  const { events, prev } = stepFlight(state.plane, readInput(), dt, state.course, state.elapsed);
  handleEvents(events);
  const p = state.plane;

  if (p.stalled && state.time - state.warnedStallAt > 1.4) {
    state.warnedStallAt = state.time;
    audio.warning();
  }

  // Ring gate: crossing the disc in either direction counts, centre pays more.
  if (state.nextRing < state.rings.length) {
    const ring = state.rings[state.nextRing];
    const crossing = ringCrossing(ring, prev, p);
    if (crossing && crossing.inside) {
      const bonus = Math.round(420 * (1 - crossing.radial / ring.radius));
      ring.passed = true;
      ring.centreBonus = bonus;
      state.centreBonuses += bonus;
      state.score += 1000 + bonus;
      state.nextRing += 1;
      burst(ring.x, ring.y, ring.z, "#ffd76e", 52, 30);
      burst(ring.x, ring.y, ring.z, "#ff9d5c", 26, 18);
      audio.ringChime(bonus);
      if (state.nextRing >= state.rings.length) {
        banner("All rings threaded! Land gently on runway 36.", 4);
      } else {
        banner(`${ring.label} threaded! +${1000 + bonus} — on to Ring ${state.nextRing + 1}.`, 2.8);
      }
    } else if (crossing && !crossing.inside && crossing.radial < ring.radius * 1.7) {
      banner(`So close — you slipped past ${ring.label}. Loop back!`, 2.4);
    }
  }

  const contact = groundContact(p, state.nextRing >= state.rings.length);
  if (contact) {
    if (contact.kind === "crash") {
      state.mode = "crash";
      state.crashReason = contact.reason;
      burst(p.x, p.y + 4, p.z, "#ff8a5c", 70, 34);
      burst(p.x, p.y + 4, p.z, "#5a5a72", 40, 16);
      audio.crashThud();
    } else if (contact.kind === "landed-final") {
      const landingBonus = p.verticalSpeed > -2.4 ? 900 : 550;
      state.finalScore = scoreFor(state.course, state.elapsed, p, state.centreBonuses, landingBonus);
      state.score = state.finalScore.total;
      state.grade = gradeFor(state.finalScore.total, state.course);
      state.mode = "win";
      state.message = "";
      burst(p.x, p.y + 16, p.z, "#ffd76e", 80, 30);
      audio.fanfare();
    } else {
      banner("Touchdown! Roll out, then throttle up and climb away.", 3.2);
      audio.gearClunk();
    }
  }

  // Wingtip vapour when banking hard, boost trail otherwise.
  if (Math.abs(p.roll) > 0.72 && Math.random() < 0.65) {
    state.particles.push({
      x: p.x, y: p.y, z: p.z, vx: 0, vy: -1, vz: 0,
      life: 0.55, decay: 1.5, size: 3.2, colour: "#eaf4ff",
    });
  }
  audio.update(p.throttle, p.speed * 1.944, true);
}

function updateParticles(dt) {
  for (const pt of state.particles) {
    pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
    pt.vy -= 5.5 * dt;
    pt.life -= pt.decay * dt;
  }
  state.particles = state.particles.filter((pt) => pt.life > 0);
}

let lastStamp = performance.now();
function frame(now) {
  const dt = clamp((now - lastStamp) / 1000, 0.001, 0.12);
  lastStamp = now;
  state.time += dt;
  if (state.mode === "playing") {
    // Sub-step physics so a slow frame never tunnels through a ring or hill.
    let remaining = dt;
    while (remaining > 0 && state.mode === "playing") {
      const step = Math.min(remaining, 1 / 30);
      updatePlaying(step);
      remaining -= step;
    }
  }
  else if (state.mode === "title") {
    // Gentle title drift so the scene behind the panel feels alive.
    state.plane.propAngle += dt * 24;
    state.plane.roll = -0.12 + Math.sin(state.time * 0.5) * 0.05;
    state.plane.y = 345 + Math.sin(state.time * 0.7) * 5;
    audio.update(0, 0, false);
  } else if (state.mode === "win" || state.mode === "crash") {
    state.plane.propAngle += dt * 3;
    if (state.mode === "win" && state.plane.speed > 0) {
      state.plane.speed = Math.max(0, state.plane.speed - dt * 9);
      state.plane.z += -Math.cos(state.plane.yaw) * state.plane.speed * dt;
      state.plane.x += Math.sin(state.plane.yaw) * state.plane.speed * dt;
    }
    audio.update(0, 0, false);
  }
  updateParticles(dt);
  renderer.draw(state, dt, (g, panelY) => drawCockpitGauges(g, state, panelY));
  if (state.mode === "playing" || state.mode === "paused") drawHud(ctx, state);
  if (state.mode === "title") drawTitle(ctx, state);
  if (state.mode === "help") { drawHud(ctx, state); drawHelp(ctx); }
  if (state.mode === "paused") drawPause(ctx, state);
  if (state.mode === "win" || state.mode === "crash") { drawHud(ctx, state); drawEnd(ctx, state); }
  requestAnimationFrame(frame);
}

function toggleHelp() {
  if (state.mode === "help") state.mode = state.returnMode;
  else if (state.mode === "playing" || state.mode === "paused" || state.mode === "title") {
    state.returnMode = state.mode === "title" ? "title" : "paused";
    state.mode = "help";
  }
}

window.addEventListener("keydown", (event) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
  if (event.repeat) { keys.add(event.code); return; }
  keys.add(event.code);
  audio.ensureStarted();
  if (event.code === "KeyM") {
    state.muted = !state.muted;
    audio.setMuted(state.muted);
    banner(state.muted ? "Sound muted." : "Sound on.", 1.4);
  }
  if (event.code === "KeyH") toggleHelp();
  if (event.code === "Escape" || event.code === "KeyP") {
    if (state.mode === "playing") state.mode = "paused";
    else if (state.mode === "paused") state.mode = "playing";
    else if (state.mode === "help") state.mode = state.returnMode;
  }
  if (state.mode === "title") {
    if (event.code === "Digit1") state.selectedCourse = 0;
    if (event.code === "Digit2") state.selectedCourse = 1;
    if (event.code === "Digit3") state.selectedCourse = 2;
    if (event.code === "Enter" || event.code === "Space") startCourse(state.selectedCourse);
  } else if (state.mode === "win" || state.mode === "crash") {
    if (event.code === "Enter" || event.code === "Space" || event.code === "KeyR") startCourse(state.selectedCourse);
    if (event.code === "KeyT") toTitle();
  } else if (state.mode === "playing" || state.mode === "paused") {
    if (event.code === "KeyC") {
      state.cameraMode = state.cameraMode === "cockpit" ? "chase" : "cockpit";
      state.snapCamera = true;
      banner(state.cameraMode === "cockpit" ? "Cockpit view — instruments lit." : "Chase view.", 1.6);
    }
    if (event.code === "KeyG" && state.mode === "playing") {
      state.plane.gearDown = !state.plane.gearDown;
      audio.gearClunk();
      banner(state.plane.gearDown ? "Gear down and locked." : "Gear up — cleaner, faster.", 1.6);
    }
    if (event.code === "KeyR") startCourse(state.selectedCourse);
    if (event.code === "KeyT") toTitle();
  }
});
window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("blur", () => keys.clear());

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width * 1280,
    y: (event.clientY - rect.top) / rect.height * 720,
  };
}
canvas.addEventListener("mousemove", (event) => {
  const pt = canvasPoint(event);
  mouse.x = pt.x; mouse.y = pt.y; mouse.active = true;
});
canvas.addEventListener("mouseleave", () => { mouse.active = false; });
canvas.addEventListener("mousedown", (event) => {
  audio.ensureStarted();
  const pt = canvasPoint(event);
  mouse.down = true;
  const inside = (r) => pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h;
  if (state.mode === "title") {
    TITLE_LAYOUT.cards.forEach((card, i) => { if (inside(card)) state.selectedCourse = i; });
    if (inside(TITLE_LAYOUT.start)) startCourse(state.selectedCourse);
  } else if (state.mode === "win" || state.mode === "crash") {
    if (inside(END_LAYOUT.again)) startCourse(state.selectedCourse);
  } else if (state.mode === "paused") {
    state.mode = "playing";
  }
});
window.addEventListener("mouseup", () => { mouse.down = false; });

// Deterministic scene presets for the maker's screenshots (?shot=cover etc).
// They only pose the real game; every pixel is still rendered by the code above.
function applyShotPreset(name) {
  if (name === "title") { toTitle(); return; }
  startCourse(1);
  const p = state.plane;
  if (name === "cover") {
    p.x = 265; p.y = 348; p.z = 430;
    p.yaw = -0.13; p.pitch = 0.045; p.roll = -0.22;
    p.speed = 64; p.throttle = 0.74; p.gearDown = false;
    state.elapsed = 38; state.score = 0;
    banner("Ring 1 ahead — over Lantern Field at dusk.", 30);
  } else if (name === "cockpit") {
    state.nextRing = 1;
    state.rings[0].passed = true;
    state.score = 1380; state.centreBonuses = 380; state.elapsed = 74;
    p.x = 700; p.y = 385; p.z = -1580;
    p.yaw = 0.76; p.pitch = 0.03; p.roll = 0.3;
    p.speed = 69; p.throttle = 0.8; p.gearDown = false; p.fuel = 81;
    state.cameraMode = "cockpit";
    banner("Ring 2 over Ember Peak — instruments lit.", 30);
  } else if (name === "win") {
    state.rings.forEach((r) => { r.passed = true; });
    state.nextRing = state.rings.length;
    state.centreBonuses = 2410;
    state.elapsed = 262;
    p.x = 0; p.y = RUNWAY.elev + 2; p.z = 240;
    p.yaw = 0; p.pitch = 0; p.roll = 0; p.speed = 34; p.throttle = 0.12;
    p.gearDown = true; p.onGround = true; p.fuel = 37;
    state.finalScore = scoreFor(state.course, state.elapsed, p, state.centreBonuses, 900);
    state.score = state.finalScore.total;
    state.grade = gradeFor(state.finalScore.total, state.course);
    state.mode = "win";
    state.message = "";
    burst(0, 60, 60, "#ffd76e", 70, 26);
  } else if (name === "crash") {
    state.nextRing = 3;
    state.rings.slice(0, 3).forEach((r) => { r.passed = true; });
    state.score = 4020; state.elapsed = 121;
    p.x = 2680; p.y = 190; p.z = 520;
    p.yaw = 2.5; p.pitch = -0.2; p.roll = 0.55; p.speed = 18; p.throttle = 0;
    state.mode = "crash";
    state.message = "";
    state.crashReason = "Flew into the island hillside.";
    burst(p.x, p.y + 4, p.z, "#ff8a5c", 60, 30);
  }
  state.snapCamera = true;
}

const shot = new URLSearchParams(window.location.search).get("shot");
if (shot) applyShotPreset(shot);
else toTitle();

// Small handle for automated play-testing in a headless browser.
window.LanternRunway = { state, startCourse, toTitle, applyShotPreset };

requestAnimationFrame(frame);
