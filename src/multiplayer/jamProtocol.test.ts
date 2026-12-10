import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateSeat,
  buildInviteLink,
  computeAngularDriftDelta,
  generateRoomCode,
  getSeatCameraPosition,
  MAX_PLAYERS,
  parseRoomCodeFromSearch,
  PLAYER_SEATS,
  ROOM_CODE_LENGTH,
  roomCodeToHostPeerId,
  sanitizeRoomCode,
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
