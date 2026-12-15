import { AudioMode, SpinPhysicsMode } from '../engine/sequencerMath';

export const MAX_PLAYERS = 4;
export const ROOM_CODE_LENGTH = 4;
export const PEER_ID_PREFIX = 'doner1-jam-';

export type PlayerSeat = 0 | 1 | 2 | 3;

export interface PlayerSeatMeta {
  seat: PlayerSeat;
  label: string;
  colorName: string;
  color: string;
  /** Cardinal azimuth angle in radians around the DÖNER-1 cylinder (90° intervals) */
  azimuthRad: number;
  cardinalLabel: string;
}

export const PLAYER_SEATS: readonly PlayerSeatMeta[] = [
  {
    seat: 0,
    label: 'P1',
    colorName: 'Cyan',
    color: '#2ee6c5',
    azimuthRad: -0.39, // Front-left iconic 3/4 view (~0° front cardinal)
    cardinalLabel: 'Front · 0°',
  },
  {
    seat: 1,
    label: 'P2',
    colorName: 'Amber',
    color: '#ffb84d',
    azimuthRad: -0.39 + Math.PI / 2, // Right cardinal (+90°)
    cardinalLabel: 'Right · 90°',
  },
  {
    seat: 2,
    label: 'P3',
    colorName: 'Blue',
    color: '#38bdf8',
    azimuthRad: -0.39 + Math.PI, // Back cardinal (+180°)
    cardinalLabel: 'Back · 180°',
  },
  {
    seat: 3,
    label: 'P4',
    colorName: 'Magenta',
    color: '#e855d8',
    azimuthRad: -0.39 + (3 * Math.PI) / 2, // Left cardinal (+270°)
    cardinalLabel: 'Left · 270°',
  },
] as const;

export interface PlayerInfo {
  seat: PlayerSeat;
  peerId: string;
  isHost: boolean;
  /** Stable per-tab identifier allowing a reconnecting phone to reclaim its exact seat */
  clientId?: string;
}

export interface RingSyncSnapshot {
  rotation: number;
  angularVelocity: number;
  lockedSpeedRatio: number | null;
}

export interface FullMachineState {
  pads: boolean[][];
  rings: RingSyncSnapshot[];
  playheads: [boolean, boolean, boolean, boolean];
  bpm: number;
  isPlaying: boolean;
  audioMode: AudioMode;
  spinMode: SpinPhysicsMode;
  presetName: string;
}

export type JamMessage =
  | {
      type: 'guest_hello';
      clientId: string;
    }
  | {
      type: 'guest_pong';
      sentAt: number;
    }
  | {
      type: 'sync_request';
    }
  | {
      type: 'full_sync';
      assignedSeat: PlayerSeat;
      players: PlayerInfo[];
      state: FullMachineState;
      sentAt: number;
      stateRev: number;
      /** True when healing drift/missed messages so the guest keeps its current camera */
      isResync?: boolean;
    }
  | {
      type: 'room_full';
      maxPlayers: number;
    }
  | {
      type: 'roster_update';
      players: PlayerInfo[];
    }
  | {
      type: 'pad_toggle';
      ringIndex: number;
      stepIndex: number;
      active: boolean;
      actorSeat: PlayerSeat;
    }
  | {
      type: 'ring_spin';
      ringIndex: number;
      rotation: number;
      angularVelocity: number;
      lockedSpeedRatio: number | null;
      isDragging: boolean;
      actorSeat: PlayerSeat;
    }
  | {
      type: 'playhead_toggle';
      playheadIndex: number;
      playheads: [boolean, boolean, boolean, boolean];
      actorSeat: PlayerSeat;
    }
  | {
      type: 'transport';
      isPlaying: boolean;
      rings: RingSyncSnapshot[];
      actorSeat: PlayerSeat;
    }
  | {
      type: 'bpm_change';
      bpm: number;
      actorSeat: PlayerSeat;
    }
  | {
      type: 'mode_change';
      audioMode: AudioMode;
      actorSeat: PlayerSeat;
    }
  | {
      type: 'spin_mode_change';
      spinMode: SpinPhysicsMode;
      actorSeat: PlayerSeat;
    }
  | {
      type: 'preset_sync';
      pads: boolean[][];
      playheads: [boolean, boolean, boolean, boolean];
      bpm: number;
      audioMode: AudioMode;
      presetName: string;
      rings: RingSyncSnapshot[];
      actorSeat: PlayerSeat;
    }
  | {
      type: 'sync_speeds';
      rings: RingSyncSnapshot[];
      actorSeat: PlayerSeat;
    }
  | {
      type: 'clock_heartbeat';
      sentAt: number;
      isPlaying: boolean;
      bpm: number;
      rings: RingSyncSnapshot[];
      stateRev: number;
    };

export type RelayableActionMessage = Extract<
  JamMessage,
  {
    type:
      | 'pad_toggle'
      | 'ring_spin'
      | 'playhead_toggle'
      | 'transport'
      | 'bpm_change'
      | 'mode_change'
      | 'spin_mode_change'
      | 'preset_sync'
      | 'sync_speeds';
  }
>;

const RELAYABLE_ACTION_TYPES = new Set<string>([
  'pad_toggle',
  'ring_spin',
  'playhead_toggle',
  'transport',
  'bpm_change',
  'mode_change',
  'spin_mode_change',
  'preset_sync',
  'sync_speeds',
]);

/**
 * Returns true only for musical/machine action events that the Host should apply
 * locally and relay to all other connected guests (never control/handshake frames).
 */
export function isRelayableActionMessage(msg: JamMessage): msg is RelayableActionMessage {
  return RELAYABLE_ACTION_TYPES.has(msg.type);
}

/**
 * Stamps the Host-verified player seat onto a relayable action message so all 3-4
 * connected devices see accurate remote touch highlight colors and attribution.
 */
export function stampAuthoritativeSeat(
  msg: RelayableActionMessage,
  seat: PlayerSeat,
): RelayableActionMessage {
  return { ...msg, actorSeat: seat };
}

export interface RemoteTouchHighlight {
  kind: 'pad' | 'ring';
  ringIndex: number;
  stepIndex?: number;
  seat: PlayerSeat;
  color: string;
  /** Remaining visual highlight strength (0..1) */
  intensity: number;
  isHolding?: boolean;
}

const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * Generates an easy-to-type 4-character alphanumeric Room Code (omitting ambiguous O/0/I/1/L).
 */
export function generateRoomCode(rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const idx = Math.floor(rng() * ROOM_ALPHABET.length) % ROOM_ALPHABET.length;
    code += ROOM_ALPHABET[idx];
  }
  return code;
}

/**
 * Sanitizes user input into an uppercase 0..4-character alphanumeric room code.
 */
export function sanitizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, ROOM_CODE_LENGTH);
}

export function roomCodeToHostPeerId(roomCode: string): string {
  return `${PEER_ID_PREFIX}${sanitizeRoomCode(roomCode)}`;
}

/**
 * Builds a shareable invite link preserving the current base path with ?room=CODE.
 */
export function buildInviteLink(currentHref: string, roomCode: string): string {
  const url = new URL(currentHref);
  url.searchParams.set('room', sanitizeRoomCode(roomCode));
  return url.toString();
}

/**
 * Extracts a valid 4-character ?room=CODE parameter from a URL search string, if present.
 */
export function parseRoomCodeFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  const raw = params.get('room');
  if (!raw) return null;
  const clean = sanitizeRoomCode(raw);
  return clean.length === ROOM_CODE_LENGTH ? clean : null;
}

/**
 * Finds the lowest available player seat (0..3) given currently occupied seats.
 * Returns null when the room is full (4/4).
 */
export function allocateSeat(occupiedSeats: readonly PlayerSeat[]): PlayerSeat | null {
  const taken = new Set<number>(occupiedSeats);
  for (let s = 0; s < MAX_PLAYERS; s++) {
    if (!taken.has(s)) {
      return s as PlayerSeat;
    }
  }
  return null;
}

/**
 * Allocates a seat for an incoming guest or reclaims their existing seat if the same
 * tab/phone (`clientId`) is reconnecting after a brief mobile drop, preventing ghost seats
 * from blocking Players 3 & 4.
 */
export function allocateOrReclaimSeat(
  players: readonly PlayerInfo[],
  clientId?: string,
): { seat: PlayerSeat | null; replacedPeerId: string | null } {
  if (clientId) {
    const existing = players.find((p) => !p.isHost && p.clientId === clientId);
    if (existing) {
      return { seat: existing.seat, replacedPeerId: existing.peerId };
    }
  }
  const seat = allocateSeat(players.map((p) => p.seat));
  return { seat, replacedPeerId: null };
}

/**
 * Computes the shortest signed angular delta (in [-PI, PI]) from localAngle to targetAngle.
 * Used for smooth modular drift correction across 2*PI wrap boundaries.
 */
export function computeAngularDriftDelta(localAngle: number, targetAngle: number): number {
  const twoPi = Math.PI * 2;
  let diff = (targetAngle - localAngle) % twoPi;
  if (diff > Math.PI) diff -= twoPi;
  if (diff < -Math.PI) diff += twoPi;
  return diff;
}

/**
 * Computes the smooth camera position [x, y, z] for a given player seat (0..3)
 * placed at exact 90-degree cardinal intervals around the DÖNER-1 cylinder.
 */
export function getSeatCameraPosition(
  seat: PlayerSeat,
  isPortraitMobile: boolean,
): [number, number, number] {
  const meta = PLAYER_SEATS[seat] ?? PLAYER_SEATS[0];
  const radius = isPortraitMobile ? 13.15 : 9.57;
  const height = isPortraitMobile ? 5.75 : 5.1;
  const x = Math.sin(meta.azimuthRad) * radius;
  const z = Math.cos(meta.azimuthRad) * radius;
  return [x, height, z];
}
