export const NUM_RINGS = 5;
export const STEPS_PER_RING = 16;
export const TWO_PI = Math.PI * 2;
export const STEP_ANGLE = TWO_PI / STEPS_PER_RING;

/**
 * 4 radial playhead angles around the cylinder circumference (in radians).
 * 0 = Front (+Z), PI/2 = Right (+X), PI = Back (-Z), 3*PI/2 = Left (-X).
 */
export const PLAYHEAD_ANGLES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2] as const;

export type AudioMode = 1 | 2;
export type SpinPhysicsMode = 'friction' | 'lock';
export type PadShape = 'square' | 'circle' | 'triangle' | 'diamond' | 'tallRect';

export type AmbientDrumStepKind = 'subKick' | 'rim' | 'brushedSnare' | 'airyPerc';

export interface RingSpec {
  index: number;
  label: string;
  /** Mode_1 fixed F Minor Pentatonic Marimba / Amadinda note name */
  mode1NoteName: string;
  /** Mode_1 fixed F Minor Pentatonic frequency (Hz) */
  mode1Frequency: number;
  /** Mode_1 display label */
  mode1Label: string;
  /** Mode_2 instrument & relative modal scale label */
  mode2Label: string;
  /** Mode_2 relative mode name */
  mode2ScaleName: string;
  shape: PadShape;
  glowColor: string;
  bodyColor: string;
  radius: number;
  height: number;
  yCenter: number;
}

/**
 * Exact equal-temperament frequencies (A4 = 440 Hz) for the 4-flat pitch universe
 * shared by F Minor / Ab Major and all its relative modes:
 * { F, G, Ab, Bb, C, Db, Eb }.
 */
const NOTE_HZ = {
  // Octave 2
  F2: 87.3071,
  G2: 97.9989,
  Ab2: 103.8262,
  Bb2: 116.5409,
  // Octave 3
  C3: 130.8128,
  Db3: 138.5913,
  Eb3: 155.5635,
  F3: 174.6141,
  G3: 195.9977,
  Ab3: 207.6523,
  Bb3: 233.0819,
  // Octave 4
  C4: 261.6256,
  Db4: 277.1826,
  Eb4: 311.127,
  F4: 349.2282,
  G4: 391.9954,
  Ab4: 415.3047,
  Bb4: 466.1638,
  // Octave 5
  C5: 523.2511,
  Db5: 554.3653,
  Eb5: 622.254,
  F5: 698.4565,
  G5: 783.9909,
  Ab5: 830.6094,
  Bb5: 932.3275,
} as const;

export const RING_SPECS: RingSpec[] = [
  {
    index: 0,
    label: 'Ring 1',
    mode1NoteName: 'Eb4',
    mode1Frequency: NOTE_HZ.Eb4,
    mode1Label: 'Marimba · Eb4',
    mode2Label: 'Theremin Voice · Bb Dorian',
    mode2ScaleName: 'Bb Dorian',
    shape: 'square',
    glowColor: '#2ee6c5',
    bodyColor: '#dfdcd3',
    radius: 1.04,
    height: 0.42,
    yCenter: 4.04,
  },
  {
    index: 1,
    label: 'Ring 2',
    mode1NoteName: 'C4',
    mode1Frequency: NOTE_HZ.C4,
    mode1Label: 'Marimba · C4',
    mode2Label: 'Lead Synth · Db Lydian',
    mode2ScaleName: 'Db Lydian',
    shape: 'circle',
    glowColor: '#ffb84d',
    bodyColor: '#cfc3a6',
    radius: 1.01,
    height: 0.42,
    yCenter: 3.56,
  },
  {
    index: 2,
    label: 'Ring 3',
    mode1NoteName: 'Bb3',
    mode1Frequency: NOTE_HZ.Bb3,
    mode1Label: 'Marimba · Bb3',
    mode2Label: 'Lush Pad · G Phrygian',
    mode2ScaleName: 'G Phrygian',
    shape: 'triangle',
    glowColor: '#38bdf8',
    bodyColor: '#dfdcd3',
    radius: 1.03,
    height: 0.43,
    yCenter: 3.07,
  },
  {
    index: 3,
    label: 'Ring 4',
    mode1NoteName: 'Ab3',
    mode1Frequency: NOTE_HZ.Ab3,
    mode1Label: 'Marimba · Ab3',
    mode2Label: 'Sub-Bass · F Aeolian',
    mode2ScaleName: 'F Aeolian',
    shape: 'diamond',
    glowColor: '#e855d8',
    bodyColor: '#cfc3a6',
    radius: 0.99,
    height: 0.42,
    yCenter: 2.58,
  },
  {
    index: 4,
    label: 'Ring 5',
    mode1NoteName: 'F3',
    mode1Frequency: NOTE_HZ.F3,
    mode1Label: 'Marimba · F3',
    mode2Label: 'Ambient Drums',
    mode2ScaleName: 'Percussion',
    shape: 'tallRect',
    glowColor: '#ff6b2b',
    bodyColor: '#dfdcd3',
    radius: 0.96,
    height: 0.44,
    yCenter: 2.09,
  },
];

// ==================== MODE 2: RELATIVE MODES OF F MINOR / Ab MAJOR (4 FLATS) ====================

// Ring 4 (index 3) — Bass in F Aeolian (F2..F3): root-fifth-octave arpeggio pattern
const BASS_F_AEOLIAN_ARP: readonly number[] = [
  NOTE_HZ.F2,
  NOTE_HZ.C3,
  NOTE_HZ.F3,
  NOTE_HZ.C3,
  NOTE_HZ.Ab2,
  NOTE_HZ.C3,
  NOTE_HZ.Eb3,
  NOTE_HZ.C3,
  NOTE_HZ.Bb2,
  NOTE_HZ.F3,
  NOTE_HZ.Db3,
  NOTE_HZ.Bb2,
  NOTE_HZ.G2,
  NOTE_HZ.C3,
  NOTE_HZ.Eb3,
  NOTE_HZ.C3,
];

// Ring 3 (index 2) — Lush Pad in G Phrygian (G3..G4): evolving modal arpeggiated voicings
const PAD_G_PHRYGIAN_ROOTS: readonly number[] = [
  NOTE_HZ.G3,
  NOTE_HZ.Ab3,
  NOTE_HZ.Bb3,
  NOTE_HZ.C4,
  NOTE_HZ.Eb4,
  NOTE_HZ.Db4,
  NOTE_HZ.C4,
  NOTE_HZ.Bb3,
  NOTE_HZ.Ab3,
  NOTE_HZ.C4,
  NOTE_HZ.Eb4,
  NOTE_HZ.F4,
  NOTE_HZ.G4,
  NOTE_HZ.F4,
  NOTE_HZ.Eb4,
  NOTE_HZ.C4,
];

const FOUR_FLAT_PAD_SCALE: readonly number[] = [
  NOTE_HZ.G3,
  NOTE_HZ.Ab3,
  NOTE_HZ.Bb3,
  NOTE_HZ.C4,
  NOTE_HZ.Db4,
  NOTE_HZ.Eb4,
  NOTE_HZ.F4,
  NOTE_HZ.G4,
  NOTE_HZ.Ab4,
  NOTE_HZ.Bb4,
  NOTE_HZ.C5,
  NOTE_HZ.Db5,
  NOTE_HZ.Eb5,
];

// Ring 2 (index 1) — Lead Synth in Db Lydian (Db4..Db5): rising & falling modal arpeggios
const LEAD_DB_LYDIAN_ARP: readonly number[] = [
  NOTE_HZ.Db4,
  NOTE_HZ.F4,
  NOTE_HZ.Ab4,
  NOTE_HZ.C5,
  NOTE_HZ.Db5,
  NOTE_HZ.C5,
  NOTE_HZ.Ab4,
  NOTE_HZ.G4,
  NOTE_HZ.Eb4,
  NOTE_HZ.G4,
  NOTE_HZ.Bb4,
  NOTE_HZ.C5,
  NOTE_HZ.Ab4,
  NOTE_HZ.F4,
  NOTE_HZ.Eb4,
  NOTE_HZ.F4,
];

// Ring 1 (index 0) — Theremin / Human Voice Formant in Bb Dorian (Bb4..Bb5)
const THEREMIN_BB_DORIAN_ARP: readonly number[] = [
  NOTE_HZ.Bb4,
  NOTE_HZ.Db5,
  NOTE_HZ.F5,
  NOTE_HZ.G5,
  NOTE_HZ.Ab5,
  NOTE_HZ.Bb5,
  NOTE_HZ.Ab5,
  NOTE_HZ.F5,
  NOTE_HZ.Eb5,
  NOTE_HZ.F5,
  NOTE_HZ.G5,
  NOTE_HZ.Ab5,
  NOTE_HZ.F5,
  NOTE_HZ.Db5,
  NOTE_HZ.C5,
  NOTE_HZ.Eb5,
];

// Ring 5 (index 4) — Ambient Drums texture map across 16 steps
const AMBIENT_DRUM_MAP: readonly AmbientDrumStepKind[] = [
  'subKick',
  'airyPerc',
  'rim',
  'airyPerc',
  'brushedSnare',
  'airyPerc',
  'subKick',
  'rim',
  'subKick',
  'airyPerc',
  'rim',
  'airyPerc',
  'brushedSnare',
  'airyPerc',
  'rim',
  'airyPerc',
];

/**
 * Returns the fixed F Minor Pentatonic frequency (Hz) for Mode_1 Marimba / Amadinda.
 * Ring 5 (Bottom)=F3, Ring 4=Ab3, Ring 3=Bb3, Ring 2=C4, Ring 1 (Top)=Eb4.
 */
export function getMode1MarimbaFrequency(ringIndex: number): number {
  const spec = RING_SPECS[ringIndex] ?? RING_SPECS[4];
  return spec.mode1Frequency;
}

/**
 * Returns the Mode_2 harmonic modal arpeggio frequency (Hz) for melodic rings 0..3.
 * All returned pitches belong strictly to the 4-flat pitch set {F, G, Ab, Bb, C, Db, Eb}.
 */
export function getMode2Frequency(ringIndex: number, stepIndex: number): number {
  const step = ((stepIndex % STEPS_PER_RING) + STEPS_PER_RING) % STEPS_PER_RING;
  switch (ringIndex) {
    case 0:
      return THEREMIN_BB_DORIAN_ARP[step];
    case 1:
      return LEAD_DB_LYDIAN_ARP[step];
    case 2:
      return PAD_G_PHRYGIAN_ROOTS[step];
    case 3:
    default:
      return BASS_F_AEOLIAN_ARP[step];
  }
}

/**
 * Returns a consonant 3-note diatonic lush pad voicing (all notes in the 4-flat key signature)
 * for Ring 3 (G Phrygian) at the given step index.
 */
export function getMode2PadChordFrequencies(stepIndex: number): [number, number, number] {
  const root = getMode2Frequency(2, stepIndex);
  const idx = FOUR_FLAT_PAD_SCALE.findIndex((f) => Math.abs(f - root) < 0.5);
  const baseIdx = idx >= 0 ? idx : 0;
  const third = FOUR_FLAT_PAD_SCALE[Math.min(FOUR_FLAT_PAD_SCALE.length - 1, baseIdx + 2)];
  const fifth = FOUR_FLAT_PAD_SCALE[Math.min(FOUR_FLAT_PAD_SCALE.length - 1, baseIdx + 4)];
  return [root, third, fifth];
}

/**
 * Returns the ambient percussion texture kind for Ring 5 (index 4) in Mode_2.
 */
export function getAmbientDrumStepKind(stepIndex: number): AmbientDrumStepKind {
  const step = ((stepIndex % STEPS_PER_RING) + STEPS_PER_RING) % STEPS_PER_RING;
  return AMBIENT_DRUM_MAP[step];
}

export interface RingPhysicsState {
  rotation: number;
  angularVelocity: number;
  /** Custom multiplier relative to master BPM when spinPhysicsMode === 'lock' */
  lockedSpeedRatio: number | null;
  isDragging: boolean;
}

export interface TriggerEvent {
  ringIndex: number;
  stepIndex: number;
  playheadIndex: number;
  /** Normalized intensity / speed factor (0.5 .. 2.0) */
  velocity: number;
}

export const MIN_BPM = 20;
export const MAX_BPM = 240;
export const DEFAULT_BPM = 40;

/** Maximum angular velocity magnitude (rad/s) for physical turntable safety */
export const MAX_ANGULAR_VELOCITY = 14.0;
/** Exponential decay rate (1/s) when frictionDecay is active during playback */
export const PLAY_FRICTION_DECAY = 1.65;
/** Exponential decay rate (1/s) when playback is stopped and user flicks a ring */
export const IDLE_FRICTION_DECAY = 2.4;

/**
 * Converts Master BPM to base forward angular velocity in rad/s.
 * Negative rotation around Y moves pads from +X across +Z to -X,
 * stepping pads 0, 1, 2, ..., 15 across the front (0 rad) playhead in order.
 * 16 sixteenth-note steps = 4 beats = 240 / bpm seconds per full 2*PI revolution.
 */
export function bpmToAngularVelocity(bpm: number): number {
  const clamped = Math.max(MIN_BPM, Math.min(MAX_BPM, bpm));
  return -(Math.PI * clamped) / 120;
}

export function createInitialRingPhysics(): RingPhysicsState[] {
  return Array.from({ length: NUM_RINGS }, () => ({
    rotation: 0,
    angularVelocity: 0,
    lockedSpeedRatio: null,
    isDragging: false,
  }));
}

/**
 * Resets a single ring's rotational angle (0° / step 1 aligned with front playhead),
 * speed multiplier lock, and angular velocity cleanly.
 */
export function resetSingleRingToOrigin(
  isPlaying: boolean,
  bpm: number,
): RingPhysicsState {
  return {
    rotation: 0,
    angularVelocity: isPlaying ? bpmToAngularVelocity(bpm) : 0,
    lockedSpeedRatio: null,
    isDragging: false,
  };
}

/**
 * Resets all 5 rings' rotational angles (`rotation.y = 0`), speed locks, and
 * angular velocities back to exact zeroed starting alignment.
 */
export function resetRingPhysicsToOrigin(
  isPlaying: boolean,
  bpm: number,
): RingPhysicsState[] {
  const velocity = isPlaying ? bpmToAngularVelocity(bpm) : 0;
  return Array.from({ length: NUM_RINGS }, () => ({
    rotation: 0,
    angularVelocity: velocity,
    lockedSpeedRatio: null,
    isDragging: false,
  }));
}

/**
 * Computes Three.js PerspectiveCamera.setViewOffset(w, h, offsetX, offsetY, w, h)
 * so the 3D DÖNER-1 hardware centers cleanly in the unobstructed right half on desktop
 * when the left Dev Panel sidebar is open, or upper half on mobile, and recenters when hidden.
 */
export function computeSplitScreenViewOffset(
  viewportWidth: number,
  viewportHeight: number,
  sidebarWidthPx: number,
  devPanelOpen: boolean,
): { offsetX: number; offsetY: number } {
  if (!devPanelOpen) {
    return { offsetX: 0, offsetY: 0 };
  }
  if (viewportWidth >= 768) {
    const clampedSidebar = Math.min(viewportWidth * 0.55, Math.max(0, sidebarWidthPx));
    return {
      offsetX: -clampedSidebar * 0.5,
      offsetY: 0,
    };
  }
  // Mobile bottom sheet occupies ~52% of viewport height; lift 3D model into the visible upper region
  return {
    offsetX: 0,
    offsetY: viewportHeight * 0.24,
  };
}

/**
 * Toggles one of the 4 top-cap playheads while enforcing the invariant
 * that at least 1 playhead always remains active.
 */
export function togglePlayhead(
  current: readonly [boolean, boolean, boolean, boolean],
  index: number,
): [boolean, boolean, boolean, boolean] {
  if (index < 0 || index > 3) return [...current] as [boolean, boolean, boolean, boolean];
  const activeCount = current.filter(Boolean).length;
  if (current[index] && activeCount <= 1) {
    return [...current] as [boolean, boolean, boolean, boolean];
  }
  const next: [boolean, boolean, boolean, boolean] = [...current] as [
    boolean,
    boolean,
    boolean,
    boolean,
  ];
  next[index] = !next[index];
  return next;
}

/**
 * Maps a ring's current rotation (radians) and enabled playhead toggles
 * to the exact 0..15 step indices currently aligned under each active playhead.
 * Used to highlight moving playhead columns in the 2D Launchpad Matrix.
 */
export function getRingActiveSteps(
  rotation: number,
  activePlayheads: readonly boolean[],
): number[] {
  const steps: number[] = [];
  for (let p = 0; p < PLAYHEAD_ANGLES.length; p++) {
    if (!activePlayheads[p]) continue;
    const phi = PLAYHEAD_ANGLES[p];
    // Pad s is aligned at playhead phi when s * STEP_ANGLE + rotation ≡ phi (mod 2*PI)
    const rawAngle = (((phi - rotation) % TWO_PI) + TWO_PI) % TWO_PI;
    const stepIdx = Math.round(rawAngle / STEP_ANGLE) % STEPS_PER_RING;
    if (!steps.includes(stepIdx)) {
      steps.push(stepIdx);
    }
  }
  return steps;
}

/**
 * Detects all (stepIndex, playheadIndex) trigger crossings for a ring
 * moving from prevRotation to nextRotation.
 * Half-open interval logic guarantees zero missed crossings and zero double-triggers
 * across arbitrary speeds, reverse spins, and 2*PI boundaries.
 */
export function detectRingCrossings(
  ringIndex: number,
  prevRotation: number,
  nextRotation: number,
  activePads: readonly boolean[],
  activePlayheads: readonly boolean[],
  angularVelocity: number,
  baseVelocity: number,
): TriggerEvent[] {
  if (prevRotation === nextRotation) return [];
  const movingForward = nextRotation < prevRotation;
  const speedRatio =
    Math.abs(baseVelocity) > 1e-4
      ? Math.min(2.0, Math.max(0.45, Math.abs(angularVelocity) / Math.abs(baseVelocity)))
      : 1.0;

  const events: TriggerEvent[] = [];

  for (let p = 0; p < PLAYHEAD_ANGLES.length; p++) {
    if (!activePlayheads[p]) continue;
    const phi = PLAYHEAD_ANGLES[p];

    for (let s = 0; s < STEPS_PER_RING; s++) {
      if (!activePads[s]) continue;
      const theta = s * STEP_ANGLE;
      const u0 = (theta + prevRotation - phi) / TWO_PI;
      const u1 = (theta + nextRotation - phi) / TWO_PI;

      const crossed = movingForward
        ? Math.floor(u0) > Math.floor(u1)
        : Math.ceil(u0) < Math.ceil(u1);

      if (crossed) {
        events.push({
          ringIndex,
          stepIndex: s,
          playheadIndex: p,
          velocity: speedRatio,
        });
      }
    }
  }

  return events;
}

/**
 * Advances a single ring's physics state by dt seconds and returns any trigger events.
 * Pure function (returns updated state without mutating input).
 */
export function stepRingPhysics(
  state: RingPhysicsState,
  ringIndex: number,
  dt: number,
  bpm: number,
  isPlaying: boolean,
  spinPhysicsMode: SpinPhysicsMode,
  activePads: readonly boolean[],
  activePlayheads: readonly boolean[],
): { nextState: RingPhysicsState; triggers: TriggerEvent[] } {
  const clampedDt = Math.min(Math.max(dt, 0), 0.1);
  const baseVel = bpmToAngularVelocity(bpm);
  let velocity = state.angularVelocity;

  if (!state.isDragging) {
    if (isPlaying) {
      if (spinPhysicsMode === 'lock' && state.lockedSpeedRatio !== null) {
        const targetVel = baseVel * state.lockedSpeedRatio;
        const alpha = 1 - Math.exp(-8.0 * clampedDt);
        velocity = velocity + (targetVel - velocity) * alpha;
      } else {
        const decay = Math.exp(-PLAY_FRICTION_DECAY * clampedDt);
        velocity = baseVel + (velocity - baseVel) * decay;
      }
    } else {
      const decay = Math.exp(-IDLE_FRICTION_DECAY * clampedDt);
      velocity = velocity * decay;
      if (Math.abs(velocity) < 0.015) velocity = 0;
    }
  }

  velocity = Math.max(-MAX_ANGULAR_VELOCITY, Math.min(MAX_ANGULAR_VELOCITY, velocity));

  const prevRotation = state.rotation;
  const nextRotation = state.isDragging ? prevRotation : prevRotation + velocity * clampedDt;

  const triggers = state.isDragging
    ? []
    : detectRingCrossings(
        ringIndex,
        prevRotation,
        nextRotation,
        activePads,
        activePlayheads,
        velocity,
        baseVel,
      );

  return {
    nextState: {
      ...state,
      rotation: nextRotation,
      angularVelocity: velocity,
    },
    triggers,
  };
}

/**
 * Computes a clean polyrhythmic speed ratio when the user releases a spun ring in 'lock' mode.
 * Preserves faster spins, slower drags, reverse spins, and holds (0.0x) seamlessly.
 */
export function computeLockedSpeedRatio(angularVelocity: number, bpm: number): number {
  const baseVel = bpmToAngularVelocity(bpm);
  if (Math.abs(baseVel) < 1e-4) return 1.0;
  // baseVel is negative for forward rotation; ratio > 0 means forward, < 0 means reverse
  const rawRatio = angularVelocity / baseVel;
  const clamped = Math.max(-3.0, Math.min(3.0, rawRatio));
  if (Math.abs(clamped) < 0.08) {
    return 0;
  }
  return Math.round(clamped * 20) / 20;
}

export interface SequencerPreset {
  id: string;
  name: string;
  bpm: number;
  mode: AudioMode;
  playheads: [boolean, boolean, boolean, boolean];
  /** 5 rings x 16 booleans */
  pads: boolean[][];
}

function makePattern(activeIndices: number[]): boolean[] {
  const row = new Array<boolean>(STEPS_PER_RING).fill(false);
  for (const idx of activeIndices) {
    if (idx >= 0 && idx < STEPS_PER_RING) row[idx] = true;
  }
  return row;
}

export const SEQUENCER_PRESETS: SequencerPreset[] = [
  {
    id: 'amadinda-interlock',
    name: 'Amadinda Interlock',
    bpm: 72,
    mode: 1,
    playheads: [true, false, false, false],
    pads: [
      makePattern([1, 5, 9, 13]), // Ring 1: Eb4
      makePattern([0, 3, 8, 11]), // Ring 2: C4
      makePattern([2, 6, 10, 14]), // Ring 3: Bb3
      makePattern([0, 4, 9, 12]), // Ring 4: Ab3
      makePattern([0, 6, 12]), // Ring 5: F3
    ],
  },
  {
    id: 'kampala-polyrhythm',
    name: 'Kampala 2x',
    bpm: 84,
    mode: 1,
    playheads: [true, false, true, false],
    pads: [
      makePattern([0, 3, 7, 11]),
      makePattern([2, 6, 13]),
      makePattern([1, 5, 9]),
      makePattern([0, 7, 12]),
      makePattern([0, 4, 10]),
    ],
  },
  {
    id: 'harmonic-drift',
    name: 'F Minor Drift',
    bpm: 56,
    mode: 2,
    playheads: [true, false, false, false],
    pads: [
      makePattern([2, 9, 14]), // Ring 1: Theremin Bb Dorian
      makePattern([0, 3, 6, 10, 13]), // Ring 2: Lead Db Lydian
      makePattern([0, 8]), // Ring 3: Lush Pad G Phrygian
      makePattern([0, 4, 8, 12]), // Ring 4: Bass F Aeolian
      makePattern([0, 4, 6, 8, 12, 14]), // Ring 5: Ambient Drums
    ],
  },
  {
    id: 'modal-carousel',
    name: 'Modal Carousel',
    bpm: 48,
    mode: 2,
    playheads: [true, true, false, false],
    pads: [
      makePattern([1, 11]),
      makePattern([0, 5, 10]),
      makePattern([0, 7]),
      makePattern([0, 6, 12]),
      makePattern([0, 4, 12]),
    ],
  },
];

export function clonePads(pads: boolean[][]): boolean[][] {
  return pads.map((row) => [...row]);
}

export function createEmptyPads(): boolean[][] {
  return Array.from({ length: NUM_RINGS }, () =>
    new Array<boolean>(STEPS_PER_RING).fill(false),
  );
}

export function generateRandomGroove(mode: AudioMode): boolean[][] {
  const densities = mode === 1 ? [0.28, 0.28, 0.26, 0.26, 0.24] : [0.18, 0.26, 0.16, 0.28, 0.34];
  return Array.from({ length: NUM_RINGS }, (_, r) => {
    const row = new Array<boolean>(STEPS_PER_RING).fill(false);
    const seedFront = r % 4;
    row[seedFront] = true;
    for (let s = 0; s < STEPS_PER_RING; s++) {
      if (s === seedFront) continue;
      const accentBoost = s % 4 === 0 && r === 4 ? 0.22 : 0;
      if (Math.random() < densities[r] + accentBoost) {
        row[s] = true;
      }
    }
    return row;
  });
}
