// Lantern Runway flight model: throttle, pitch, roll, rudder, stall, fuel,
// ring gates, ground roll, landing judgement and crashes.

import { RUNWAY, terrainHeight, isOnRunway } from "./world.js";

export const DEG = Math.PI / 180;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function newPlane() {
  return {
    x: 0, y: 330, z: 2150,
    yaw: 0, pitch: 0.02, roll: 0,
    speed: 58,              // metres per second; HUD converts to knots
    throttle: 0.62,
    verticalSpeed: 0,
    fuel: 100, damage: 0,
    gearDown: true, onGround: false,
    stalled: false, boost: false,
    propAngle: 0, shake: 0,
  };
}

export function forwardVector(plane) {
  const cp = Math.cos(plane.pitch);
  return {
    x: Math.sin(plane.yaw) * cp,
    y: Math.sin(plane.pitch),
    z: -Math.cos(plane.yaw) * cp,
  };
}

export function headingDeg(plane) {
  return ((plane.yaw / DEG) % 360 + 360) % 360;
}

// input: {pitch, roll, rudder, throttleDelta, boost, brake} each roughly -1..1
// Returns a list of event strings the caller turns into sound and banners.
export function stepFlight(plane, input, dt, course, elapsed) {
  const events = [];
  const prev = { x: plane.x, y: plane.y, z: plane.z };

  plane.throttle = clamp(plane.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  if (plane.fuel <= 0) plane.throttle = 0;
  plane.boost = input.boost && plane.fuel > 0 && !plane.onGround;

  const authority = clamp(plane.speed / 52, 0.25, 1.15);
  plane.roll += input.roll * 2.45 * authority * dt;
  if (Math.abs(input.roll) < 0.05) plane.roll -= plane.roll * Math.min(1, dt * 1.7);
  plane.roll = clamp(plane.roll, -1.25, 1.25);

  plane.pitch += input.pitch * 1.02 * authority * dt;
  if (Math.abs(input.pitch) < 0.05) plane.pitch -= plane.pitch * Math.min(1, dt * 0.55);
  plane.pitch = clamp(plane.pitch, -0.72, 0.62);

  // Coordinated turn from bank, plus a little direct rudder.
  const turnRate = Math.tan(plane.roll) * 9.81 / Math.max(28, plane.speed) * 1.85;
  plane.yaw = wrapAngle(plane.yaw + (turnRate + input.rudder * 0.22 * authority) * dt);

  plane.stalled = !plane.onGround && plane.speed < 27 && plane.pitch > -0.08;
  if (plane.stalled) {
    plane.pitch = Math.max(-0.42, plane.pitch - dt * 0.9);
    plane.shake = Math.min(1, plane.shake + dt * 3);
  } else {
    plane.shake = Math.max(0, plane.shake - dt * 2.2);
  }

  // Speed: engine thrust against drag, gravity along the flight path, brakes.
  const thrust = plane.throttle * 15.5 + (plane.boost ? 9 : 0);
  const drag = 0.00155 * plane.speed * plane.speed
    + (plane.gearDown ? 0.55 : 0) + (input.brake ? 4.2 : 0)
    + Math.abs(plane.roll) * 0.5;
  const gravityAlongPath = -Math.sin(plane.pitch) * 9.81;
  plane.speed = clamp(plane.speed + (thrust - drag + gravityAlongPath) * dt, 0, 118);

  if (!plane.onGround && plane.fuel > 0) {
    plane.fuel = Math.max(0, plane.fuel - dt * (0.16 + plane.throttle * 0.34 + (plane.boost ? 0.85 : 0)));
    if (plane.fuel === 0) events.push("fuel-empty");
  }

  const fwd = forwardVector(plane);
  const windX = course ? Math.sin(elapsed * 0.13) * course.wind : 0;
  const windZ = course ? Math.cos(elapsed * 0.09) * course.wind * 0.6 : 0;
  if (plane.onGround) {
    plane.x += Math.sin(plane.yaw) * plane.speed * dt;
    plane.z += -Math.cos(plane.yaw) * plane.speed * dt;
    plane.y = RUNWAY.elev + 2;
    plane.verticalSpeed = 0;
    plane.roll -= plane.roll * Math.min(1, dt * 4);
    plane.pitch -= plane.pitch * Math.min(1, dt * 3);
    if (plane.speed > 44 && input.pitch > 0.25) {
      plane.onGround = false;
      plane.y += 3;
      plane.pitch = 0.16;
      events.push("takeoff");
    }
    if (!isOnRunway(plane.x, plane.z, 26) && plane.speed > 12) {
      events.push("runway-excursion");
    }
  } else {
    plane.x += (fwd.x * plane.speed + windX) * dt;
    plane.y += fwd.y * plane.speed * dt - (plane.stalled ? 7.5 * dt : 0);
    plane.z += (fwd.z * plane.speed + windZ) * dt;
    plane.verticalSpeed = fwd.y * plane.speed - (plane.stalled ? 7.5 : 0);
  }
  plane.propAngle += dt * (6 + plane.throttle * 46 + plane.speed * 0.22);

  // Soft world edge: a gentle headwind turns you back toward the islands.
  const range = Math.hypot(plane.x, plane.z);
  if (range > 6200) {
    plane.x *= 6200 / range; plane.z *= 6200 / range;
    events.push("edge-of-chart");
  }
  return { events, prev };
}

// Did the segment prev->now cross the ring's disc, and how centrally?
export function ringCrossing(ring, prev, now) {
  const side = (p) => (p.x - ring.x) * ring.nx + (p.y - ring.y) * ring.ny + (p.z - ring.z) * ring.nz;
  const a = side(prev), b = side(now);
  if (a === 0 || a * b > 0) return null;
  const t = a / (a - b);
  const cx = prev.x + (now.x - prev.x) * t;
  const cy = prev.y + (now.y - prev.y) * t;
  const cz = prev.z + (now.z - prev.z) * t;
  const radial = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
  return { radial, inside: radial <= ring.radius };
}

// Ground contact: returns null while airborne, else a verdict object.
export function groundContact(plane, ringsDone) {
  const ground = isOnRunway(plane.x, plane.z, 8) ? RUNWAY.elev : terrainHeight(plane.x, plane.z);
  if (plane.onGround || plane.y > ground + 2.2) return null;
  const heading = headingDeg(plane);
  const aligned = heading < 28 || heading > 332 || (heading > 152 && heading < 208);
  const gentle = plane.verticalSpeed > -6.5 && plane.speed < 86 && Math.abs(plane.roll) < 0.34;
  if (isOnRunway(plane.x, plane.z, 8)) {
    if (!plane.gearDown) return { kind: "crash", reason: "Belly landing — the gear was still up." };
    if (!aligned) return { kind: "crash", reason: "Touched down across the runway, not along it." };
    if (!gentle) return { kind: "crash", reason: "Arrived too fast and too steep for Lantern Field." };
    plane.y = RUNWAY.elev + 2;
    plane.onGround = true;
    plane.pitch = 0; plane.roll = 0;
    return { kind: ringsDone ? "landed-final" : "landed", reason: "Touchdown on Lantern Field." };
  }
  // A gentle arrival on the grass apron beside the strip is a rough landing,
  // not a crash: it costs damage and never counts as the final touchdown.
  if (isOnRunway(plane.x, plane.z, 70) && plane.gearDown && aligned && gentle) {
    plane.y = RUNWAY.elev + 2;
    plane.onGround = true;
    plane.pitch = 0; plane.roll = 0;
    plane.damage += 8;
    return { kind: "landed", reason: "Rough arrival on the grass apron." };
  }
  if (ground <= 1) return { kind: "crash", reason: "Ditched in the dusk sea short of the lanterns." };
  return { kind: "crash", reason: "Flew into the island hillside." };
}

export function scoreFor(course, elapsed, plane, centreBonuses, landingBonus) {
  const ringPoints = course.rings * 1000;
  const timeBonus = Math.max(0, Math.round((course.par - elapsed) * 12));
  const fuelBonus = Math.round(plane.fuel * 9);
  const damagePenalty = Math.round(plane.damage * 14);
  return {
    ringPoints, centreBonuses, timeBonus, fuelBonus, landingBonus, damagePenalty,
    total: Math.max(0, ringPoints + centreBonuses + timeBonus + fuelBonus + landingBonus - damagePenalty),
  };
}

export function gradeFor(total, course) {
  const ratio = total / (course.rings * 1000 + 2200);
  if (ratio > 0.92) return "S — Lantern Keeper";
  if (ratio > 0.78) return "A — Dusk Ace";
  if (ratio > 0.62) return "B — Steady Pilot";
  if (ratio > 0.45) return "C — Island Hopper";
  return "D — Home Safe";
}
