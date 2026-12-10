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

export interface RingSpec {
  index: number;
  label: string;
  drumVoice: string;
  melodicVoice: string;
  shape: PadShape;
  glowColor: string;
  bodyColor: string;
  radius: number;
  height: number;
  yCenter: number;
  /** D Minor Pentatonic frequencies (Hz) assigned across the 16 pads */
  pentatonicNotes: number[];
}

// D Minor Pentatonic frequencies across octaves
// D2=73.42, F2=87.31, G2=98.00, A2=110.00, C3=130.81
// D3=146.83, F3=174.61, G3=196.00, A3=220.00, C4=261.63
// D4=293.66, F4=349.23, G4=392.00, A4=440.00, C5=523.25
// D5=587.33, F5=698.46, G5=783.99, A5=880.00, C6=1046.50
export const RING_SPECS: RingSpec[] = [
  {
    index: 0,
    label: 'Ring 1',
    drumVoice: 'Hi-Hat',
    melodicVoice: 'Bell / Marimba',
    shape: 'square',
    glowColor: '#2ee6c5',
    bodyColor: '#dfdcd3',
    radius: 1.04,
    height: 0.42,
    yCenter: 4.04,
    pentatonicNotes: [587.33, 698.46, 783.99, 880.0, 1046.5],
  },
  {
    index: 1,
    label: 'Ring 2',
    drumVoice: 'Snare / Rim',
    melodicVoice: 'Plucked Synth',
    shape: 'circle',
    glowColor: '#ffb84d',
    bodyColor: '#cfc3a6',
    radius: 1.01,
    height: 0.42,
    yCenter: 3.56,
    pentatonicNotes: [293.66, 349.23, 392.0, 440.0, 523.25],
  },
  {
    index: 2,
    label: 'Ring 3',
    drumVoice: 'Acid / FM Stab',
    melodicVoice: 'Electric Keys',
    shape: 'triangle',
    glowColor: '#38bdf8',
    bodyColor: '#dfdcd3',
    radius: 1.03,
    height: 0.43,
    yCenter: 3.07,
    pentatonicNotes: [146.83, 174.61, 196.0, 220.0, 261.63],
  },
  {
    index: 3,
    label: 'Ring 4',
    drumVoice: 'Sub-Bass Pluck',
    melodicVoice: 'Resonant Cello',
    shape: 'diamond',
    glowColor: '#e855d8',
    bodyColor: '#cfc3a6',
    radius: 0.99,
    height: 0.42,
    yCenter: 2.58,
    pentatonicNotes: [146.83, 174.61, 196.0, 220.0],
  },
  {
    index: 4,
    label: 'Ring 5',
    drumVoice: '808 / 909 Kick',
    melodicVoice: 'Deep Sub Bass',
    shape: 'tallRect',
    glowColor: '#ff6b2b',
    bodyColor: '#dfdcd3',
    radius: 0.96,
    height: 0.44,
    yCenter: 2.09,
    pentatonicNotes: [73.42, 87.31, 98.0, 110.0, 130.81],
  },
];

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

export const MIN_BPM = 60;
export const MAX_BPM = 180;
export const DEFAULT_BPM = 114;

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

/**
 * Returns the D Minor Pentatonic note frequency for a given ring and step index.
 */
export function getPentatonicFrequency(ringIndex: number, stepIndex: number): number {
  const spec = RING_SPECS[ringIndex] ?? RING_SPECS[0];
  const scale = spec.pentatonicNotes;
  // Musical contour across 16 steps so adjacent pads create melodic phrases
  const melodicContour = [0, 2, 1, 3, 4, 2, 3, 1, 0, 3, 2, 4, 1, 2, 0, 3];
  const noteIdx = melodicContour[stepIndex % melodicContour.length] % scale.length;
  return scale[noteIdx];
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
    id: 'berlin-groove',
    name: 'Berlin Dub',
    bpm: 114,
    mode: 1,
    playheads: [true, false, false, false],
    pads: [
      // Ring 1 (Cyan Square - Hi-Hat): iconic glowing adjacent pads on front face
      makePattern([14, 15, 3, 6, 8, 10, 11]),
      // Ring 2 (Amber Circle - Snare/Rim)
      makePattern([14, 4, 10, 12]),
      // Ring 3 (Electric Blue Triangle - Acid/FM Stab)
      makePattern([13, 15, 4, 7, 10]),
      // Ring 4 (Magenta Diamond - Sub-Bass Pluck)
      makePattern([14, 2, 6, 9, 11]),
      // Ring 5 (Orange Tall Rect - 808/909 Kick)
      makePattern([15, 3, 7, 11]),
    ],
  },
  {
    id: 'polyrhythm-orbit',
    name: 'Polyrhythm 2x',
    bpm: 122,
    mode: 1,
    playheads: [true, false, true, false],
    pads: [
      makePattern([0, 3, 5, 11]),
      makePattern([2, 6, 13]),
      makePattern([1, 4, 9]),
      makePattern([0, 7, 12]),
      makePattern([0, 5, 10]),
    ],
  },
  {
    id: 'pentatonic-chimes',
    name: 'D Minor Glass',
    bpm: 96,
    mode: 2,
    playheads: [true, true, false, false],
    pads: [
      makePattern([0, 1, 5, 9, 13]),
      makePattern([2, 6, 10, 14]),
      makePattern([0, 4, 11]),
      makePattern([1, 8]),
      makePattern([0, 6, 12]),
    ],
  },
  {
    id: 'quad-carousel',
    name: 'Quad Carousel',
    bpm: 108,
    mode: 2,
    playheads: [true, true, true, true],
    pads: [
      makePattern([0, 5]),
      makePattern([2, 11]),
      makePattern([1, 7]),
      makePattern([3]),
      makePattern([0]),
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
  const densities = mode === 1 ? [0.44, 0.25, 0.28, 0.28, 0.3] : [0.32, 0.28, 0.24, 0.18, 0.2];
  return Array.from({ length: NUM_RINGS }, (_, r) => {
    const row = new Array<boolean>(STEPS_PER_RING).fill(false);
    // Guarantee at least one visible lit pad near the front for visual vitality
    const seedFront = r % 3;
    row[seedFront] = true;
    for (let s = 0; s < STEPS_PER_RING; s++) {
      if (s === seedFront) continue;
      const accentBoost = s % 4 === 0 && r === 4 ? 0.25 : 0;
      if (Math.random() < densities[r] + accentBoost) {
        row[s] = true;
      }
    }
    return row;
  });
}
