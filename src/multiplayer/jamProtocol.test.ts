import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateOrReclaimSeat,
  allocateSeat,
  buildInviteLink,
  computeAngularDriftDelta,
  generateRoomCode,
  getSeatCameraPosition,
  isRelayableActionMessage,
  JamMessage,
  MAX_PLAYERS,
  parseRoomCodeFromSearch,
  PLAYER_SEATS,
  PlayerInfo,
  ROOM_CODE_LENGTH,
  roomCodeToHostPeerId,
  sanitizeRoomCode,
  stampAuthoritativeSeat,
} from './jamProtocol';

test('generateRoomCode and sanitizeRoomCode produce valid 4-char uppercase codes', () => {
  const code = generateRoomCode(() => 0.25);
  assert.equal(code.length, ROOM_CODE_LENGTH);
  assert.match(code, /^[A-Z0-9]{4}$/);

  assert.equal(sanitizeRoomCode('  dnr-19! '), 'DNR1');
  assert.equal(roomCodeToHostPeerId('dnr1'), 'doner1-jam-DNR1');
});

test('invite link builder and parser round-trip ?room=CODE cleanly', () => {
  const link = buildInviteLink('https://example.github.io/doner/?foo=bar', 'DNR1');
  assert.equal(link, 'https://example.github.io/doner/?foo=bar&room=DNR1');
  const url = new URL(link);
  assert.equal(parseRoomCodeFromSearch(url.search), 'DNR1');
  assert.equal(parseRoomCodeFromSearch('?room=ab'), null);
  assert.equal(parseRoomCodeFromSearch(''), null);
});

test('allocateSeat enforces 4-player room cap and reuses vacated slots', () => {
  assert.equal(MAX_PLAYERS, 4);
  assert.equal(allocateSeat([0]), 1);
  assert.equal(allocateSeat([0, 1]), 2);
  assert.equal(allocateSeat([0, 1, 2]), 3);
  // 5th player rejected when all 4 seats occupied
  assert.equal(allocateSeat([0, 1, 2, 3]), null);
  // Reuses middle vacated slot cleanly
  assert.equal(allocateSeat([0, 2, 3]), 1);
});

test('allocateOrReclaimSeat admits 3rd/4th players and reclaims seat on phone reconnect without ghost leaks', () => {
  const hostOnly: PlayerInfo[] = [{ seat: 0, peerId: 'host-peer', isHost: true, clientId: 'c_host' }];
  const p2 = allocateOrReclaimSeat(hostOnly, 'c_phone2');
  assert.deepEqual(p2, { seat: 1, replacedPeerId: null });

  const twoPlayers: PlayerInfo[] = [
    ...hostOnly,
    { seat: 1, peerId: 'peer-2a', isHost: false, clientId: 'c_phone2' },
  ];
  // 3rd player joins cleanly
  assert.deepEqual(allocateOrReclaimSeat(twoPlayers, 'c_phone3'), {
    seat: 2,
    replacedPeerId: null,
  });

  const fullRoom: PlayerInfo[] = [
    ...twoPlayers,
    { seat: 2, peerId: 'peer-3a', isHost: false, clientId: 'c_phone3' },
    { seat: 3, peerId: 'peer-4a', isHost: false, clientId: 'c_phone4' },
  ];

  // Brand-new 5th player is rejected while all 4 seats are active
  assert.deepEqual(allocateOrReclaimSeat(fullRoom, 'c_phone5'), {
    seat: null,
    replacedPeerId: null,
  });

  // Player 3 reconnects after a mobile radio blip -> reclaims exact seat 2 and reports stale peer-3a
  assert.deepEqual(allocateOrReclaimSeat(fullRoom, 'c_phone3'), {
    seat: 2,
    replacedPeerId: 'peer-3a',
  });
});

test('isRelayableActionMessage filters control frames and stampAuthoritativeSeat enforces true guest seat', () => {
  const controlMessages: JamMessage[] = [
    { type: 'guest_hello', clientId: 'c_p3' },
    { type: 'guest_pong', sentAt: 1000 },
    { type: 'sync_request' },
    { type: 'room_full', maxPlayers: 4 },
    { type: 'roster_update', players: [] },
    {
      type: 'clock_heartbeat',
      sentAt: 1000,
      isPlaying: true,
      bpm: 40,
      rings: [],
      stateRev: 2,
    },
  ];
  for (const msg of controlMessages) {
    assert.equal(isRelayableActionMessage(msg), false, `${msg.type} must not be relayed`);
  }

  const padMsg: JamMessage = {
    type: 'pad_toggle',
    ringIndex: 1,
    stepIndex: 4,
    active: true,
    actorSeat: 0, // stale/unverified seat from guest
  };
  assert.equal(isRelayableActionMessage(padMsg), true);
  if (isRelayableActionMessage(padMsg)) {
    const stamped = stampAuthoritativeSeat(padMsg, 3);
    assert.equal(stamped.actorSeat, 3);
    assert.equal(padMsg.actorSeat, 0); // pure copy, does not mutate input
  }
});

test('computeAngularDriftDelta returns shortest signed angle across 2*PI wrap boundaries', () => {
  const twoPi = Math.PI * 2;
  // Target is 0.1 rad ahead across wrap boundary
  const d1 = computeAngularDriftDelta(twoPi - 0.05, 0.05);
  assert.ok(Math.abs(d1 - 0.1) < 1e-9, `Expected +0.1, got ${d1}`);

  // Target is 0.1 rad behind across wrap boundary
  const d2 = computeAngularDriftDelta(0.05, twoPi - 0.05);
  assert.ok(Math.abs(d2 + 0.1) < 1e-9, `Expected -0.1, got ${d2}`);

  // Multiple full turns offset still resolves to tiny delta
  const d3 = computeAngularDriftDelta(10 * twoPi + 0.2, 0.25);
  assert.ok(Math.abs(d3 - 0.05) < 1e-9, `Expected +0.05, got ${d3}`);
});

test('getSeatCameraPosition places all 4 player seats at exact 90-degree intervals', () => {
  assert.equal(PLAYER_SEATS.length, 4);
  const poses = ([0, 1, 2, 3] as const).map((s) => getSeatCameraPosition(s, false));

  for (let i = 0; i < 4; i++) {
    const a = poses[i];
    const b = poses[(i + 1) % 4];
    // Horizontal vectors (x, z) of adjacent seats must be perpendicular (dot product ~ 0)
    const dotXZ = a[0] * b[0] + a[2] * b[2];
    assert.ok(Math.abs(dotXZ) < 1e-6, `Seats ${i} and ${(i + 1) % 4} must be orthogonal, dot=${dotXZ}`);
  }
});
