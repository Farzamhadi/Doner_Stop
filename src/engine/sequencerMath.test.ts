import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bpmToAngularVelocity,
  computeLockedSpeedRatio,
  createInitialRingPhysics,
  detectRingCrossings,
  getPentatonicFrequency,
  PLAYHEAD_ANGLES,
  RING_SPECS,
  type RingPhysicsState,
  SEQUENCER_PRESETS,
  STEP_ANGLE,
  stepRingPhysics,
  STEPS_PER_RING,
  togglePlayhead,
  TWO_PI,
} from './sequencerMath';

test('bpmToAngularVelocity maps 120 BPM to 1 full revolution every 2 seconds', () => {
  const vel = bpmToAngularVelocity(120);
  // 2 seconds per 2*PI => -PI rad/s
  assert.ok(Math.abs(vel + Math.PI) < 1e-9);
});

test('togglePlayhead allows 1..4 active playheads and never disables the last active one', () => {
  const onlyFirst: [boolean, boolean, boolean, boolean] = [true, false, false, false];
  // Attempting to turn off the sole active playhead must leave it true
  assert.deepEqual(togglePlayhead(onlyFirst, 0), [true, false, false, false]);

  // Turning on second playhead works
  const twoActive = togglePlayhead(onlyFirst, 2);
  assert.deepEqual(twoActive, [true, false, true, false]);

  // Now turning off index 0 works since index 2 remains active
  const onlyThird = togglePlayhead(twoActive, 0);
  assert.deepEqual(onlyThird, [false, false, true, false]);
});

test('detectRingCrossings fires once per enabled playhead during a full 360-degree forward turn', () => {
  const pads = new Array<boolean>(STEPS_PER_RING).fill(false);
  pads[0] = true; // Single lit pad at step 0

  // Start slightly offset so step 0 crosses cleanly during full 2*PI turn
  const startRot = 0.05;
  const steps = 64;
  const delta = -TWO_PI / steps;
  const baseVel = bpmToAngularVelocity(120);

  for (const activeCount of [1, 2, 3, 4]) {
    const playheads = PLAYHEAD_ANGLES.map((_, idx) => idx < activeCount);
    let hits = 0;
    let rot = startRot;
    for (let i = 0; i < steps; i++) {
      const nextRot = rot + delta;
      const events = detectRingCrossings(0, rot, nextRot, pads, playheads, baseVel, baseVel);
      hits += events.length;
      rot = nextRot;
    }
    assert.equal(hits, activeCount, `Expected ${activeCount} hits per 360° with ${activeCount} playheads`);
  }
});

test('detectRingCrossings supports reverse spin without double-triggering on exact boundaries', () => {
  const pads = new Array<boolean>(STEPS_PER_RING).fill(false);
  pads[1] = true; // theta = STEP_ANGLE
  const playheads = [true, false, false, false];
  const baseVel = bpmToAngularVelocity(120);

  // Reverse spin increases rotationY. Pad 1 reaches playhead 0 when theta + rot = 2*PI => rot = 2*PI - STEP_ANGLE
  const targetRot = TWO_PI - STEP_ANGLE;
  const e1 = detectRingCrossings(0, targetRot - 0.05, targetRot, pads, playheads, 2.0, baseVel);
  const e2 = detectRingCrossings(0, targetRot, targetRot + 0.05, pads, playheads, 2.0, baseVel);
  assert.equal(e1.length + e2.length, 1, 'Boundary crossing must trigger exactly once');
});

test('stepRingPhysics decays spun velocity back to master BPM in friction mode', () => {
  const initial = createInitialRingPhysics()[0];
  const baseVel = bpmToAngularVelocity(120);
  const spun = { ...initial, angularVelocity: baseVel * 2.5 };
  const pads = new Array<boolean>(STEPS_PER_RING).fill(false);
  const playheads = [true, false, false, false];

  let curr = spun;
  for (let i = 0; i < 40; i++) {
    curr = stepRingPhysics(curr, 0, 0.05, 120, true, 'friction', pads, playheads).nextState;
  }
  assert.ok(
    Math.abs(curr.angularVelocity - baseVel) < 0.25,
    `Expected velocity ${curr.angularVelocity} to decay toward ${baseVel}`,
  );
});

test('stepRingPhysics holds custom faster, slower, and paused speeds in lock mode', () => {
  const baseVel = bpmToAngularVelocity(120);

  // Faster forward spin saved
  const fastRatio = computeLockedSpeedRatio(baseVel * 1.75, 120);
  assert.equal(fastRatio, 1.75);

  // Slower forward drag saved (0.35x)
  const slowRatio = computeLockedSpeedRatio(baseVel * 0.35, 120);
  assert.equal(slowRatio, 0.35);

  // Stopped/held ring saved (0x)
  const stopRatio = computeLockedSpeedRatio(0.02, 120);
  assert.equal(stopRatio, 0);

  const pads = new Array<boolean>(STEPS_PER_RING).fill(false);
  const playheads = [true, false, false, false];

  let fastRing: RingPhysicsState = {
    rotation: 0,
    angularVelocity: baseVel * 1.75,
    lockedSpeedRatio: fastRatio,
    isDragging: false,
  };
  let slowRing: RingPhysicsState = {
    rotation: 0,
    angularVelocity: baseVel * 0.35,
    lockedSpeedRatio: slowRatio,
    isDragging: false,
  };

  for (let i = 0; i < 30; i++) {
    fastRing = stepRingPhysics(fastRing, 0, 0.05, 120, true, 'lock', pads, playheads).nextState;
    slowRing = stepRingPhysics(slowRing, 1, 0.05, 120, true, 'lock', pads, playheads).nextState;
  }

  assert.ok(
    Math.abs(fastRing.angularVelocity - baseVel * 1.75) < 0.05,
    `Expected fast locked velocity ${fastRing.angularVelocity} to hold at ${baseVel * 1.75}`,
  );
  assert.ok(
    Math.abs(slowRing.angularVelocity - baseVel * 0.35) < 0.05,
    `Expected slow locked velocity ${slowRing.angularVelocity} to hold at ${baseVel * 0.35}`,
  );
});

test('presets and pentatonic notes are well-formed for all 5 rings', () => {
  assert.equal(RING_SPECS.length, 5);
  for (const preset of SEQUENCER_PRESETS) {
    assert.equal(preset.pads.length, 5);
    assert.ok(preset.playheads.some(Boolean));
    for (const row of preset.pads) {
      assert.equal(row.length, STEPS_PER_RING);
    }
  }
  for (let r = 0; r < 5; r++) {
    for (let s = 0; s < STEPS_PER_RING; s++) {
      const freq = getPentatonicFrequency(r, s);
      assert.ok(freq >= 70 && freq <= 1100);
    }
  }
});
