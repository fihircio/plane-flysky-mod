import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AIRFIELD_ELEVATION,
  isOnRunway,
  RUNWAY_CENTER_X,
  RUNWAY_CENTER_Z,
  terrainHeightAt,
  terrainNormalAt,
  terrainSurfaceTypeAt,
} from './terrain';
import { DEFAULT_AERO_TUNING, WindField } from './windField';
import {
  computeAirfoilCoeffs,
  DEFAULT_ASSIST_P1,
  DEFAULT_ASSIST_P2,
  GliderPhysicsBody,
} from './aerodynamics';
import { applyDeadzoneAndExpo } from './input';
import { evaluateStamps } from './stamps';
import { cycleWeatherPreset, getWeatherPreset } from './weather';
import { computeDogfightAiInputs, computeWingmanInputs, NPC_ASSIST_CONFIG } from './npcAi';
import * as THREE from 'three';

test('terrain heightfield creates flat runway, elevated ridge, and zero-elevation ocean bay', () => {
  const runwayH = terrainHeightAt(RUNWAY_CENTER_X, RUNWAY_CENTER_Z);
  assert.ok(Math.abs(runwayH - AIRFIELD_ELEVATION) < 0.05, `Expected runway at ${AIRFIELD_ELEVATION}, got ${runwayH}`);
  assert.equal(isOnRunway(RUNWAY_CENTER_X, RUNWAY_CENTER_Z), true);
  assert.equal(terrainSurfaceTypeAt(RUNWAY_CENTER_X, RUNWAY_CENTER_Z), 'runway');

  // Main coastal ridge crest around z = -72, x = 0
  const ridgeH = terrainHeightAt(0, -72);
  assert.ok(ridgeH > 50, `Expected coastal ridge > 50m, got ${ridgeH}`);

  // Western ridge spur around x = -132, z = 20
  const westRidgeH = terrainHeightAt(-132, 20);
  assert.ok(westRidgeH > 45, `Expected western ridge spur > 45m, got ${westRidgeH}`);

  // Ocean bay far north and west
  assert.equal(terrainHeightAt(0, -260), 0);
  assert.equal(terrainHeightAt(-300, 0), 0);
  assert.equal(terrainSurfaceTypeAt(0, -260), 'water');

  const n = terrainNormalAt(RUNWAY_CENTER_X, RUNWAY_CENTER_Z);
  assert.ok(n.y > 0.99);
});

test('WindField generates ridge lift on windward slopes and updraft inside thermals', () => {
  const wind = new WindField();
  // Base wind is SSW (205 deg), blowing toward NNE (-Z, +X) -> hits south face of E-W ridge around z = -48
  const windwardSample = wind.sample(0, terrainHeightAt(0, -48) + 12, -48, DEFAULT_AERO_TUNING);
  assert.ok(
    windwardSample.ridgeLiftMs > 0.8,
    `Expected strong windward ridge lift > 0.8 m/s, got ${windwardSample.ridgeLiftMs}`
  );

  // Leeward side (north cliff slope z = -98) should have negative/leeward sink
  const leewardSample = wind.sample(0, terrainHeightAt(0, -98) + 12, -98, DEFAULT_AERO_TUNING);
  assert.ok(
    leewardSample.ridgeLiftMs < 0.1,
    `Expected leeward sink/reduced lift, got ${leewardSample.ridgeLiftMs}`
  );

  // Thermal core updraft
  const th = wind.thermals[0];
  const thermalSample = wind.sample(th.x, 90, th.z, DEFAULT_AERO_TUNING);
  assert.ok(thermalSample.thermalLiftMs > 1.5, `Expected thermal updraft > 1.5 m/s, got ${thermalSample.thermalLiftMs}`);
});

test('glider survives initial 5 seconds hands-off without crashing or spinning', () => {
  const wind = new WindField();
  const glider = new GliderPhysicsBody(1);
  const neutral = { roll: 0, pitch: 0, yaw: 0, throttle: 0, auxMode: 0 };

  for (let i = 0; i < 300; i++) {
    wind.step(1 / 60, DEFAULT_AERO_TUNING);
    glider.stepFrame(1 / 60, neutral, wind, DEFAULT_AERO_TUNING, DEFAULT_ASSIST_P1);
  }

  assert.equal(glider.crashed, false, 'Glider should survive 5 seconds hands-off');
  assert.ok(glider.pos.y > 45, `Glider should stay smoothly airborne, y=${glider.pos.y}`);
  assert.ok(glider.lastAirspeedMs > 8 && glider.lastAirspeedMs < 24, `Airspeed reasonable: ${glider.lastAirspeedMs}`);
  assert.equal(glider.propFolded, true);
});

test('electric throttle climbs glider and drains battery; cutting throttle folds prop', () => {
  const wind = new WindField();
  const glider = new GliderPhysicsBody(2);
  const startY = glider.pos.y;
  const startMah = glider.batteryMahRemaining;

  const fullThrottle = { roll: 0, pitch: 0.08, yaw: 0, throttle: 1, auxMode: 0 };
  for (let i = 0; i < 180; i++) {
    glider.stepFrame(1 / 60, fullThrottle, wind, DEFAULT_AERO_TUNING, DEFAULT_ASSIST_P2);
  }

  assert.equal(glider.propFolded, false);
  assert.ok(glider.pos.y > startY + 3, `Expected motor climb above ${startY}, got ${glider.pos.y}`);
  assert.ok(glider.batteryMahRemaining < startMah, 'Battery should drain under throttle');

  const cutThrottle = { roll: 0, pitch: 0, yaw: 0, throttle: 0, auxMode: 0 };
  for (let i = 0; i < 60; i++) {
    glider.stepFrame(1 / 60, cutThrottle, wind, DEFAULT_AERO_TUNING, DEFAULT_ASSIST_P2);
  }
  assert.equal(glider.propFolded, true);
});

test('airfoil stall curve is soft and self-recovering', () => {
  const normal = computeAirfoilCoeffs((6 * Math.PI) / 180, 13.5, false);
  const postStall = computeAirfoilCoeffs((24 * Math.PI) / 180, 13.5, false);
  assert.ok(normal.cl > 0.7);
  assert.ok(postStall.cl > 0.3 && postStall.cd > normal.cd);
});

test('calibration deadzone, expo, and invert behave monotonically and symmetrically', () => {
  assert.equal(applyDeadzoneAndExpo(0.04, 0.08, 0.2, false), 0);
  assert.equal(applyDeadzoneAndExpo(-0.07, 0.08, 0.2, false), 0);
  const pos = applyDeadzoneAndExpo(0.54, 0.08, 0.3, false);
  const neg = applyDeadzoneAndExpo(-0.54, 0.08, 0.3, false);
  assert.ok(pos > 0 && pos < 0.55);
  assert.ok(Math.abs(pos + neg) < 1e-6);
  assert.ok(Math.abs(applyDeadzoneAndExpo(1, 0.1, 0.5, true) + 1) < 1e-6);
});

test('Challenge Stamps evaluate accurately', () => {
  const glider = new GliderPhysicsBody(1);
  const t = glider.toTelemetry(DEFAULT_ASSIST_P1);
  t.motorOffSoarSec = 65;
  t.peakAltitudeM = 215;
  t.landedSafely = true;
  t.onRunway = true;
  t.batteryPct = 72;
  t.thermalClimbM = 34;

  const earned = evaluateStamps(t, 95);
  assert.deepEqual(earned.sort(), [
    'cloud_climber_200',
    'full_battery_endurance',
    'runway_touchdown',
    'silent_soar_60',
    'thermal_hunter',
  ]);
});

test('weather presets cycle Clear Skies -> Light Overcast -> Golden Hour and scale thermal lift', () => {
  const w1 = cycleWeatherPreset('clear');
  const w2 = cycleWeatherPreset(w1);
  const w3 = cycleWeatherPreset(w2);
  assert.equal(w1, 'overcast');
  assert.equal(w2, 'golden');
  assert.equal(w3, 'clear');

  const clearPreset = getWeatherPreset('clear');
  const goldenPreset = getWeatherPreset('golden');
  const overcastPreset = getWeatherPreset('overcast');
  assert.ok(clearPreset.thermalMultiplier > goldenPreset.thermalMultiplier);
  assert.ok(goldenPreset.thermalMultiplier > overcastPreset.thermalMultiplier);

  const wind = new WindField();
  const th = wind.thermals[0];
  const clearSample = wind.sample(th.x, 90, th.z, {
    ...DEFAULT_AERO_TUNING,
    thermalStrength: DEFAULT_AERO_TUNING.thermalStrength * clearPreset.thermalMultiplier,
  });
  const goldenSample = wind.sample(th.x, 90, th.z, {
    ...DEFAULT_AERO_TUNING,
    thermalStrength: DEFAULT_AERO_TUNING.thermalStrength * goldenPreset.thermalMultiplier,
  });
  const overcastSample = wind.sample(th.x, 90, th.z, {
    ...DEFAULT_AERO_TUNING,
    thermalStrength: DEFAULT_AERO_TUNING.thermalStrength * overcastPreset.thermalMultiplier,
  });

  assert.ok(clearSample.thermalLiftMs > goldenSample.thermalLiftMs);
  assert.ok(goldenSample.thermalLiftMs > overcastSample.thermalLiftMs);
});

test('NPC wingman flies alongside leader in formation without crashing', () => {
  const wind = new WindField();
  const leader = new GliderPhysicsBody(1);
  const wingman = new GliderPhysicsBody(2);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(leader.quat);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(leader.quat);
  const startPos = leader.pos.clone().addScaledVector(right, 5.4).addScaledVector(forward, 2.2);
  startPos.y += 1.0;
  const euler = new THREE.Euler().setFromQuaternion(leader.quat, 'YXZ');
  wingman.spawnAt(startPos, euler.y, NPC_ASSIST_CONFIG, 14.5);

  const gentleBank = { roll: 0.12, pitch: 0.02, yaw: 0.04, throttle: 0.2, auxMode: 0 };
  for (let i = 0; i < 300; i++) {
    wind.step(1 / 60, DEFAULT_AERO_TUNING);
    leader.stepFrame(1 / 60, gentleBank, wind, DEFAULT_AERO_TUNING, DEFAULT_ASSIST_P1);
    const wingIn = computeWingmanInputs(wingman, leader, { right: 5.4, up: 1.0, forward: 2.2 });
    wingman.stepFrame(1 / 60, wingIn, wind, DEFAULT_AERO_TUNING, NPC_ASSIST_CONFIG);
  }

  assert.equal(wingman.crashed, false, 'NPC wingman should remain safely airborne');
  const dist = wingman.pos.distanceTo(leader.pos);
  assert.ok(dist < 32, `NPC wingman should stay near leader formation, distance=${dist.toFixed(1)}m`);
});

test('Dogfight AI pursues opposing target, fires when aligned, and combat takedown triggers crash state', () => {
  const attacker = new GliderPhysicsBody(1);
  const target = new GliderPhysicsBody(2);
  attacker.team = 'blue';
  target.team = 'red';

  // Position target 45m directly ahead of attacker nose (-Z at yaw=0)
  attacker.spawnAt({ x: 0, y: 90, z: 0 }, 0, NPC_ASSIST_CONFIG, 16);
  target.spawnAt({ x: 0, y: 90, z: -45 }, 0, NPC_ASSIST_CONFIG, 16);

  const aiIn = computeDogfightAiInputs(attacker, target, { x: 0, y: 40, z: 0 }, 1.0, 0);
  assert.equal(aiIn.fire, true, 'AI should fire when enemy is aligned within forward cone and range');

  target.triggerCombatDown(2.5);
  assert.equal(target.crashed, true);
  assert.equal(target.combatHp, 0);
  assert.equal(target.combatDeaths, 1);
});

test('CockpitInteriorRig articulates flight stick and executes anticipatory head-tracking into turns', async () => {
  const { createCockpitInteriorRig } = await import('../scene/CockpitModel');
  const cockpit = createCockpitInteriorRig({
    id: 'classic_coral',
    name: 'Coral White',
    primary: '#FFFFFF',
    accent: '#F97316',
    trim: '#1E293B',
  });

  assert.ok(cockpit.root, 'Cockpit root group exists');
  assert.ok(cockpit.dashGroup, 'Dashboard coaming exists');
  assert.ok(cockpit.canopyArch, 'Canopy arch frame exists');
  assert.ok(cockpit.stickGroup, 'Flight stick exists');
  assert.ok(cockpit.headGroup, 'Pilot head exists');

  // Verify FPV mode toggles head mesh visibility to prevent eye-clipping
  cockpit.setFpvMode(true);
  assert.equal(cockpit.headGroup.visible, false);
  cockpit.setFpvMode(false);
  assert.equal(cockpit.headGroup.visible, true);

  // Step several animation frames with right roll input
  for (let i = 0; i < 20; i++) {
    cockpit.updateAnimation(1.0, 0, { x: 0, y: 0.5, z: 0 }, 1.0, 1 / 60);
  }

  // Right bank should lead into a right turn (negative yaw in Three.js coordinate system)
  assert.ok(
    cockpit.headRotation.yaw < -0.1,
    `Head should anticipatorily yaw into turn, got ${cockpit.headRotation.yaw}`
  );

  // Control stick should tilt into bank
  assert.ok(cockpit.stickGroup.rotation.z > 0.05, 'Flight stick should deflect laterally with aileron input');

  // Step frames with pitch up input
  for (let i = 0; i < 20; i++) {
    cockpit.updateAnimation(0, 1.0, { x: -0.5, y: 0, z: 0 }, 1.8, 1 / 60);
  }

  assert.ok(cockpit.stickGroup.rotation.x < -0.05, 'Flight stick should pull back with elevator input');

  cockpit.dispose();
});
