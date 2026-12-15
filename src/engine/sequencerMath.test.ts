import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bpmToAngularVelocity,
  computeLockedSpeedRatio,
  computeSplitScreenViewOffset,
  createEmptyPads,
  createInitialRingPhysics,
  DEFAULT_BPM,
  detectRingCrossings,
  getAmbientDrumStepKind,
  getMode1MarimbaFrequency,
  getMode2Frequency,
  getMode2PadChordFrequencies,
  getRingActiveSteps,
  MAX_BPM,
  MIN_BPM,
  PLAYHEAD_ANGLES,
  resetRingPhysicsToOrigin,
  resetSingleRingToOrigin,
  RING_SPECS,
  type RingPhysicsState,
  SEQUENCER_PRESETS,
  STEP_ANGLE,
  stepRingPhysics,
  STEPS_PER_RING,
  togglePlayhead,
  TWO_PI,
} from './sequencerMath';

/** Maps frequency (Hz) to nearest MIDI pitch class (0=C, 1=Db, 2=D, 3=Eb, 4=E, 5=F, 6=Gb, 7=G, 8=Ab, 9=A, 10=Bb, 11=B). */
function freqToPitchClass(hz: number): number {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return ((midi % 12) + 12) % 12;
}

test('startup defaults use 40 BPM, 20..240 range, and empty 5x16 pad grid', () => {
  assert.equal(DEFAULT_BPM, 40);
  assert.equal(MIN_BPM, 20);
  assert.equal(MAX_BPM, 240);
  const empty = createEmptyPads();
  assert.equal(empty.length, 5);
  assert.equal(empty.flat().filter(Boolean).length, 0);
});

test('bpmToAngularVelocity maps 120 BPM to -PI rad/s and 40 BPM to -PI/3 rad/s', () => {
  const vel120 = bpmToAngularVelocity(120);
  assert.ok(Math.abs(vel120 + Math.PI) < 1e-9);
  const vel40 = bpmToAngularVelocity(40);
  assert.ok(Math.abs(vel40 + Math.PI / 3) < 1e-9);
});

test('togglePlayhead allows 1..4 active playheads and never disables the last active one', () => {
  const onlyFirst: [boolean, boolean, boolean, boolean] = [true, false, false, false];
  assert.deepEqual(togglePlayhead(onlyFirst, 0), [true, false, false, false]);

  const twoActive = togglePlayhead(onlyFirst, 2);
  assert.deepEqual(twoActive, [true, false, true, false]);

  const onlyThird = togglePlayhead(twoActive, 0);
  assert.deepEqual(onlyThird, [false, false, true, false]);
});

test('detectRingCrossings fires once per enabled playhead during a full 360-degree forward turn', () => {
  const pads = new Array<boolean>(STEPS_PER_RING).fill(false);
  pads[0] = true;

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
    assert.equal(
      hits,
      activeCount,
      `Expected ${activeCount} hits per 360° with ${activeCount} playheads`,
    );
  }
});

test('detectRingCrossings supports reverse spin without double-triggering on exact boundaries', () => {
  const pads = new Array<boolean>(STEPS_PER_RING).fill(false);
  pads[1] = true;
  const playheads = [true, false, false, false];
  const baseVel = bpmToAngularVelocity(120);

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

  const fastRatio = computeLockedSpeedRatio(baseVel * 1.75, 120);
  assert.equal(fastRatio, 1.75);

  const slowRatio = computeLockedSpeedRatio(baseVel * 0.35, 120);
  assert.equal(slowRatio, 0.35);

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

  assert.ok(Math.abs(fastRing.angularVelocity - baseVel * 1.75) < 0.05);
  assert.ok(Math.abs(slowRing.angularVelocity - baseVel * 0.35) < 0.05);
});

test('Mode_1 Marimba / Amadinda maps Ring 5..1 to F3, Ab3, Bb3, C4, Eb4', () => {
  const expected = [
    { ring: 4, note: 'F3', pc: 5, hz: 174.6141 },
    { ring: 3, note: 'Ab3', pc: 8, hz: 207.6523 },
    { ring: 2, note: 'Bb3', pc: 10, hz: 233.0819 },
    { ring: 1, note: 'C4', pc: 0, hz: 261.6256 },
    { ring: 0, note: 'Eb4', pc: 3, hz: 311.127 },
  ];
  for (const item of expected) {
    assert.equal(RING_SPECS[item.ring].mode1NoteName, item.note);
    const freq = getMode1MarimbaFrequency(item.ring);
    assert.ok(Math.abs(freq - item.hz) < 0.01);
    assert.equal(freqToPitchClass(freq), item.pc);
  }
});

test('Mode_2 relative modes stay strictly inside the 4-flat pitch universe and octave ranges', () => {
  // 4-flat key signature pitch classes: C(0), Db(1), Eb(3), F(5), G(7), Ab(8), Bb(10)
  const fourFlatPCs = new Set([0, 1, 3, 5, 7, 8, 10]);

  for (let s = 0; s < STEPS_PER_RING; s++) {
    // Ring 4 (index 3): Bass F Aeolian (F2..F3)
    const bassHz = getMode2Frequency(3, s);
    assert.ok(fourFlatPCs.has(freqToPitchClass(bassHz)), `Bass step ${s} out of 4-flat key`);
    assert.ok(bassHz >= 87 && bassHz <= 175);

    // Ring 3 (index 2): Lush Pad G Phrygian (G3..G4 root + diatonic chord notes)
    const padChord = getMode2PadChordFrequencies(s);
    assert.ok(padChord[0] >= 195 && padChord[0] <= 393);
    for (const chordHz of padChord) {
      assert.ok(fourFlatPCs.has(freqToPitchClass(chordHz)), `Pad chord note out of 4-flat key`);
    }

    // Ring 2 (index 1): Lead Synth Db Lydian (Db4..Db5)
    const leadHz = getMode2Frequency(1, s);
    assert.ok(fourFlatPCs.has(freqToPitchClass(leadHz)), `Lead step ${s} out of 4-flat key`);
    assert.ok(leadHz >= 276 && leadHz <= 555);

    // Ring 1 (index 0): Theremin Bb Dorian (Bb4..Bb5)
    const thereminHz = getMode2Frequency(0, s);
    assert.ok(fourFlatPCs.has(freqToPitchClass(thereminHz)), `Theremin step ${s} out of 4-flat key`);
    assert.ok(thereminHz >= 465 && thereminHz <= 933);

    // Ring 5 (index 4): Ambient Drums
    assert.ok(getAmbientDrumStepKind(s).length > 0);
  }
});

test('getRingActiveSteps maps ring rotation and playheads to Launchpad columns accurately', () => {
  assert.deepEqual(getRingActiveSteps(0, [true, false, false, false]), [0]);
  assert.deepEqual(getRingActiveSteps(0, [true, true, true, true]), [0, 4, 8, 12]);
  // Rotating forward by 3 steps (-3 * STEP_ANGLE) aligns pad 3 under playhead 0
  assert.deepEqual(getRingActiveSteps(-3 * STEP_ANGLE, [true, false, false, false]), [3]);
});

test('presets are well-formed for all 5 rings', () => {
  assert.equal(RING_SPECS.length, 5);
  for (const preset of SEQUENCER_PRESETS) {
    assert.equal(preset.pads.length, 5);
    assert.ok(preset.playheads.some(Boolean));
    for (const row of preset.pads) {
      assert.equal(row.length, STEPS_PER_RING);
    }
  }
});

test('resetRingPhysicsToOrigin zeroes rotation.y and angular velocity cleanly for all 5 rings', () => {
  const pausedReset = resetRingPhysicsToOrigin(false, 40);
  assert.equal(pausedReset.length, 5);
  for (const ring of pausedReset) {
    assert.equal(ring.rotation, 0);
    assert.equal(ring.angularVelocity, 0);
    assert.equal(ring.lockedSpeedRatio, null);
    assert.equal(ring.isDragging, false);
    assert.deepEqual(getRingActiveSteps(ring.rotation, [true, false, false, false]), [0]);
  }

  const playingReset = resetRingPhysicsToOrigin(true, 120);
  const expectedVel = bpmToAngularVelocity(120);
  for (const ring of playingReset) {
    assert.equal(ring.rotation, 0);
    assert.ok(Math.abs(ring.angularVelocity - expectedVel) < 1e-9);
    assert.equal(ring.lockedSpeedRatio, null);
  }

  const single = resetSingleRingToOrigin(true, 60);
  assert.equal(single.rotation, 0);
  assert.ok(Math.abs(single.angularVelocity - bpmToAngularVelocity(60)) < 1e-9);
});

test('computeSplitScreenViewOffset centers 3D viewport in right half on desktop and recenters when hidden', () => {
  assert.deepEqual(computeSplitScreenViewOffset(1440, 900, 460, false), {
    offsetX: 0,
    offsetY: 0,
  });

  // With 460px left sidebar on 1440px screen, right pane is [460..1440], center = 950 = 720 - (-230)
  const desktopOpen = computeSplitScreenViewOffset(1440, 900, 460, true);
  assert.equal(desktopOpen.offsetX, -230);
  assert.equal(desktopOpen.offsetY, 0);

  // On mobile (< 768px), shift vertically instead of horizontally
  const mobileOpen = computeSplitScreenViewOffset(390, 844, 390, true);
  assert.equal(mobileOpen.offsetX, 0);
  assert.ok(mobileOpen.offsetY > 150);
});
