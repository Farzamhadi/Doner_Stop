import Peer, { DataConnection, PeerOptions } from 'peerjs';
import {
  allocateOrReclaimSeat,
  FullMachineState,
  generateRoomCode,
  isRelayableActionMessage,
  JamMessage,
  MAX_PLAYERS,
  PlayerInfo,
  PlayerSeat,
  roomCodeToHostPeerId,
  sanitizeRoomCode,
  stampAuthoritativeSeat,
} from './jamProtocol';

export type JamRole = 'solo' | 'host' | 'guest';
export type JamConnectionStatus =
  | 'idle'
  | 'creating'
  | 'joining'
  | 'reconnecting'
  | 'connected'
  | 'room_full'
  | 'error';

export interface JamSessionSnapshot {
  role: JamRole;
  status: JamConnectionStatus;
  roomCode: string | null;
  localSeat: PlayerSeat;
  players: PlayerInfo[];
  errorMessage: string | null;
}

export interface JamSessionCallbacks {
  onStatusChange: (snapshot: JamSessionSnapshot) => void;
  onRemoteMessage: (msg: JamMessage) => void;
  getAuthoritativeState: () => FullMachineState;
}

interface HostGuestEntry {
  conn: DataConnection;
  seat: PlayerSeat;
  clientId?: string;
  lastSeenMs: number;
  iceDisconnectedSinceMs: number | null;
}

const CLIENT_ID_STORAGE_KEY = 'doner1_client_id';
const HEARTBEAT_INTERVAL_MS = 2200;
const GUEST_SILENCE_EVICT_MS = 18000;
const GUEST_ICE_DISCONNECTED_EVICT_MS = 8500;
const GUEST_JOIN_TIMEOUT_MS = 15000;
const GUEST_HELLO_RETRY_MS = 1500;
const MAX_GUEST_AUTO_RECONNECTS = 2;

const PEER_OPTIONS: PeerOptions = {
  debug: 0,
  // Keep Host/Guest PeerJS signaling WebSocket alive so Players 3 & 4 can always join later
  pingInterval: 5000,
  config: {
    iceCandidatePoolSize: 6,
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
      // Keep PeerJS's built-in EU/US TURN relays for phones behind strict 4G/5G symmetric NATs
      {
        urls: [
          'turn:eu-0.turn.peerjs.com:3478',
          'turn:us-0.turn.peerjs.com:3478',
          'turn:eu-0.turn.peerjs.com:3478?transport=tcp',
          'turn:us-0.turn.peerjs.com:3478?transport=tcp',
        ],
        username: 'peerjs',
        credential: 'peerjsp',
      },
    ],
  },
};

function getOrCreateClientId(): string {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const existing = window.sessionStorage.getItem(CLIENT_ID_STORAGE_KEY);
      if (existing && existing.length >= 8) return existing;
      const fresh = `c_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
      window.sessionStorage.setItem(CLIENT_ID_STORAGE_KEY, fresh);
      return fresh;
    }
  } catch {
    // ignore storage restriction
  }
  return `c_${Math.random().toString(36).slice(2, 12)}`;
}

function extractClientIdFromMetadata(metadata: unknown): string | undefined {
  if (
    metadata &&
    typeof metadata === 'object' &&
    'clientId' in metadata &&
    typeof (metadata as { clientId?: unknown }).clientId === 'string'
  ) {
    return (metadata as { clientId: string }).clientId;
  }
  return undefined;
}

/**
 * Zero-backend PeerJS / WebRTC star-topology multiplayer manager for DÖNER-1.
 * - Host registers `doner1-jam-<CODE>` and acts as authoritative clock & state relay.
 * - Up to 3 Guests connect directly to the Host (4 total players max).
 * - Hardened for 3–4 concurrent mobile/desktop devices with multi-STUN ICE,
 *   signaling reconnect backoff, ghost-seat eviction, clientId seat reclamation,
 *   bidirectional keepalive, and automatic state-revision resync.
 */
export class JamSessionManager {
  private peer: Peer | null = null;
  private hostConnections = new Map<string, HostGuestEntry>();
  private guestConnection: DataConnection | null = null;

  private heartbeatIntervalId: number | null = null;
  private hostReconnectTimeoutId: number | null = null;
  private hostReconnectAttempt = 0;

  private guestJoinTimeoutId: number | null = null;
  private guestHelloIntervalId: number | null = null;
  private guestReconnectTimeoutId: number | null = null;
  private guestReconnectAttempt = 0;
  private guestReceivedInitialSync = false;
  private guestLastHostSeenMs = 0;

  private stateRev = 0;
  private lastSyncedStateRev = 0;
  private readonly clientId: string;

  private role: JamRole = 'solo';
  private status: JamConnectionStatus = 'idle';
  private roomCode: string | null = null;
  private localSeat: PlayerSeat = 0;
  private players: PlayerInfo[] = [{ seat: 0, peerId: 'local', isHost: true }];
  private errorMessage: string | null = null;
  private callbacks: JamSessionCallbacks;
  private networkListenersInstalled = false;

  constructor(callbacks: JamSessionCallbacks) {
    this.callbacks = callbacks;
    this.clientId = getOrCreateClientId();
    this.installNetworkLifecycleListeners();
  }

  private installNetworkLifecycleListeners(): void {
    if (this.networkListenersInstalled || typeof window === 'undefined') return;
    this.networkListenersInstalled = true;
    window.addEventListener('online', this.handleNetworkWake);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityWake);
    }
  }

  private removeNetworkLifecycleListeners(): void {
    if (!this.networkListenersInstalled || typeof window === 'undefined') return;
    this.networkListenersInstalled = false;
    window.removeEventListener('online', this.handleNetworkWake);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityWake);
    }
  }

  private handleVisibilityWake = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    this.handleNetworkWake();
  };

  private handleNetworkWake = (): void => {
    if (this.role === 'host' && this.peer && !this.peer.destroyed && this.peer.disconnected) {
      // Immediately revive signaling so Players 3 & 4 can reach the Host after a screen wake
      this.hostReconnectAttempt = 0;
      this.tryHostSignalingReconnect();
    } else if (this.role === 'guest') {
      if (this.guestConnection?.open) {
        this.requestResync();
      } else if (this.roomCode && this.status === 'connected') {
        this.scheduleGuestReconnect(this.roomCode);
      }
    }
  };

  public getSnapshot(): JamSessionSnapshot {
    return {
      role: this.role,
      status: this.status,
      roomCode: this.roomCode,
      localSeat: this.localSeat,
      players: [...this.players].sort((a, b) => a.seat - b.seat),
      errorMessage: this.errorMessage,
    };
  }

  private emitStatus(): void {
    this.callbacks.onStatusChange(this.getSnapshot());
  }

  private scheduleHostSignalingReconnect(): void {
    if (this.hostReconnectTimeoutId !== null) return;
    const delayMs = Math.min(8000, 1800 * Math.pow(2, this.hostReconnectAttempt));
    this.hostReconnectAttempt = Math.min(this.hostReconnectAttempt + 1, 4);
    this.hostReconnectTimeoutId = window.setTimeout(() => {
      this.hostReconnectTimeoutId = null;
      this.tryHostSignalingReconnect();
    }, delayMs);
  }

  private tryHostSignalingReconnect(): void {
    if (this.role !== 'host' || !this.peer || this.peer.destroyed || !this.peer.disconnected) {
      return;
    }
    try {
      this.peer.reconnect();
    } catch {
      this.scheduleHostSignalingReconnect();
    }
  }

  public createRoom(preferredCode?: string): void {
    this.leaveRoom(false);
    const code = preferredCode ? sanitizeRoomCode(preferredCode) : generateRoomCode();
    const peerId = roomCodeToHostPeerId(code);

    this.role = 'host';
    this.status = 'creating';
    this.roomCode = code;
    this.localSeat = 0;
    this.stateRev = 0;
    this.lastSyncedStateRev = 0;
    this.hostReconnectAttempt = 0;
    this.errorMessage = null;
    this.players = [{ seat: 0, peerId, isHost: true, clientId: this.clientId }];
    this.emitStatus();

    const peer = new Peer(peerId, PEER_OPTIONS);
    this.peer = peer;

    peer.on('open', (id) => {
      if (this.peer !== peer) return;
      this.hostReconnectAttempt = 0;
      const hostWasConnected = this.status === 'connected';
      this.status = 'connected';
      this.errorMessage = null;
      if (!hostWasConnected) {
        this.players = [{ seat: 0, peerId: id, isHost: true, clientId: this.clientId }];
        this.startHostHeartbeat();
      }
      this.emitStatus();
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      this.handleIncomingGuest(conn);
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.peer !== peer) return;
      if (err?.type === 'unavailable-id' && !preferredCode && this.status === 'creating') {
        // Rare collision on random 4-char code: retry automatically with a fresh code
        this.createRoom();
        return;
      }
      // If Host already has an active room and encounters a transient signaling/network blip,
      // keep existing P2P DataChannels alive and silently retry signaling reconnect.
      if (
        this.status === 'connected' &&
        (err?.type === 'network' ||
          err?.type === 'server-error' ||
          err?.type === 'socket-error' ||
          err?.type === 'socket-closed' ||
          err?.type === 'disconnected')
      ) {
        this.scheduleHostSignalingReconnect();
        return;
      }
      this.status = 'error';
      this.errorMessage =
        err?.type === 'network' || err?.type === 'server-error'
          ? 'Could not reach PeerJS signaling server. Check your internet connection.'
          : err?.message || 'Unable to create jam room.';
      this.emitStatus();
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer) return;
      if (!peer.destroyed) {
        this.scheduleHostSignalingReconnect();
      }
    });
  }

  public joinRoom(rawCode: string): void {
    const code = sanitizeRoomCode(rawCode);
    if (code.length !== 4) {
      this.status = 'error';
      this.errorMessage = 'Enter a 4-character Room Code.';
      this.emitStatus();
      return;
    }

    this.guestReconnectAttempt = 0;
    this.connectAsGuest(code, false);
  }

  private connectAsGuest(code: string, isReconnect: boolean): void {
    this.destroyPeerOnly();
    this.role = 'guest';
    this.status = isReconnect ? 'reconnecting' : 'joining';
    this.roomCode = code;
    this.guestReceivedInitialSync = false;
    this.guestLastHostSeenMs = Date.now();
    this.errorMessage = null;
    this.emitStatus();

    const peer = new Peer(PEER_OPTIONS);
    this.peer = peer;
    const hostPeerId = roomCodeToHostPeerId(code);

    const clearJoinTimers = () => {
      if (this.guestJoinTimeoutId !== null) {
        window.clearTimeout(this.guestJoinTimeoutId);
        this.guestJoinTimeoutId = null;
      }
      if (this.guestHelloIntervalId !== null) {
        window.clearInterval(this.guestHelloIntervalId);
        this.guestHelloIntervalId = null;
      }
    };

    this.guestJoinTimeoutId = window.setTimeout(() => {
      if (this.peer !== peer) return;
      if (!this.guestReceivedInitialSync && (this.status === 'joining' || this.status === 'reconnecting')) {
        clearJoinTimers();
        if (this.guestReconnectAttempt < 1) {
          this.scheduleGuestReconnect(code);
          return;
        }
        this.role = 'solo';
        this.status = 'error';
        this.roomCode = null;
        this.localSeat = 0;
        this.players = [{ seat: 0, peerId: 'local', isHost: true }];
        this.errorMessage = `Room "${code}" did not respond. Verify the code and make sure the host is active.`;
        this.emitStatus();
        this.destroyPeerOnly();
      }
    }, GUEST_JOIN_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(hostPeerId, {
        reliable: true,
        serialization: 'json',
        metadata: { clientId: this.clientId },
      });
      this.guestConnection = conn;

      const sendHello = () => {
        if (this.peer !== peer || this.guestConnection !== conn || !conn.open) return;
        try {
          conn.send({ type: 'guest_hello', clientId: this.clientId } satisfies JamMessage);
        } catch {
          // ignore transient send error
        }
      };

      const onConnOpen = () => {
        if (this.peer !== peer || this.guestConnection !== conn) return;
        this.guestLastHostSeenMs = Date.now();
        sendHello();
        if (this.guestHelloIntervalId !== null) {
          window.clearInterval(this.guestHelloIntervalId);
        }
        this.guestHelloIntervalId = window.setInterval(() => {
          if (this.guestReceivedInitialSync || this.peer !== peer) {
            if (this.guestHelloIntervalId !== null) {
              window.clearInterval(this.guestHelloIntervalId);
              this.guestHelloIntervalId = null;
            }
            return;
          }
          sendHello();
        }, GUEST_HELLO_RETRY_MS);
      };

      if (conn.open) {
        onConnOpen();
      } else {
        conn.on('open', onConnOpen);
      }

      this.monitorGuestIceState(peer, conn, code);

      conn.on('data', (raw) => {
        if (this.peer !== peer || this.guestConnection !== conn) return;
        const msg = raw as JamMessage;
        if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

        this.guestLastHostSeenMs = Date.now();

        if (msg.type === 'room_full') {
          clearJoinTimers();
          this.status = 'room_full';
          this.errorMessage = `Room Full (${msg.maxPlayers}/${msg.maxPlayers})`;
          this.role = 'solo';
          this.localSeat = 0;
          this.roomCode = null;
          this.players = [{ seat: 0, peerId: 'local', isHost: true }];
          this.emitStatus();
          this.destroyPeerOnly();
          return;
        }

        if (msg.type === 'full_sync') {
          clearJoinTimers();
          this.guestReceivedInitialSync = true;
          this.guestReconnectAttempt = 0;
          this.localSeat = msg.assignedSeat;
          this.players = msg.players;
          this.lastSyncedStateRev = msg.stateRev;
          this.status = 'connected';
          this.errorMessage = null;
          this.emitStatus();
          this.callbacks.onRemoteMessage(msg);
          return;
        }

        if (msg.type === 'roster_update') {
          this.players = msg.players;
          this.emitStatus();
          return;
        }

        if (msg.type === 'clock_heartbeat') {
          // Always reply with pong so Host knows this phone is alive and keeps NAT bindings open
          if (conn.open) {
            try {
              conn.send({ type: 'guest_pong', sentAt: msg.sentAt } satisfies JamMessage);
            } catch {
              // ignore
            }
          }
          // Auto-heal if any pad/mode/playhead event was missed during a brief mobile blip
          if (msg.stateRev > this.lastSyncedStateRev) {
            this.requestResync();
          }
          this.callbacks.onRemoteMessage(msg);
          return;
        }

        if (isRelayableActionMessage(msg) && msg.type !== 'ring_spin') {
          this.lastSyncedStateRev += 1;
        }
        this.callbacks.onRemoteMessage(msg);
      });

      const handleGuestDisconnect = (reason: string) => {
        clearJoinTimers();
        if (this.peer !== peer || this.guestConnection !== conn) return;
        if (this.status === 'room_full') return;

        // If we were connected (or mid-handshake) and haven't exhausted retries, auto-reconnect
        // so phones that briefly sleep/switch radios reclaim their exact seat automatically.
        if (this.role === 'guest' && this.guestReconnectAttempt < MAX_GUEST_AUTO_RECONNECTS) {
          this.scheduleGuestReconnect(code);
          return;
        }

        this.role = 'solo';
        this.status = 'error';
        this.roomCode = null;
        this.localSeat = 0;
        this.players = [{ seat: 0, peerId: 'local', isHost: true }];
        this.errorMessage = reason;
        this.emitStatus();
        this.destroyPeerOnly();
      };

      conn.on('close', () => handleGuestDisconnect('Host ended the jam session.'));
      conn.on('error', () => handleGuestDisconnect(`Connection to room "${code}" failed.`));
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.peer !== peer) return;
      // Ignore signaling disconnects if the direct WebRTC DataChannel to Host is still open!
      if (
        this.guestConnection?.open &&
        (err?.type === 'network' ||
          err?.type === 'server-error' ||
          err?.type === 'socket-error' ||
          err?.type === 'socket-closed' ||
          err?.type === 'disconnected')
      ) {
        return;
      }

      clearJoinTimers();

      if (
        err?.type !== 'peer-unavailable' &&
        this.role === 'guest' &&
        this.guestReconnectAttempt < MAX_GUEST_AUTO_RECONNECTS
      ) {
        this.scheduleGuestReconnect(code);
        return;
      }

      this.role = 'solo';
      this.status = 'error';
      this.roomCode = null;
      this.localSeat = 0;
      this.players = [{ seat: 0, peerId: 'local', isHost: true }];
      this.errorMessage =
        err?.type === 'peer-unavailable'
          ? `Room "${code}" not found. Check the 4-character code.`
          : err?.message || 'Unable to connect to room.';
      this.emitStatus();
      this.destroyPeerOnly();
    });
  }

  private monitorGuestIceState(peer: Peer, conn: DataConnection, code: string): void {
    const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
    if (!pc) return;
    pc.addEventListener('iceconnectionstatechange', () => {
      if (this.peer !== peer || this.guestConnection !== conn) return;
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
        if (this.role === 'guest' && this.guestReconnectAttempt < MAX_GUEST_AUTO_RECONNECTS) {
          this.scheduleGuestReconnect(code);
        }
      }
    });
  }

  private scheduleGuestReconnect(code: string): void {
    if (this.guestReconnectTimeoutId !== null) return;
    this.guestReconnectAttempt += 1;
    const delayMs = this.guestReconnectAttempt === 1 ? 1400 : 3200;
    this.destroyPeerOnly();
    this.role = 'guest';
    this.status = 'reconnecting';
    this.roomCode = code;
    this.errorMessage = null;
    this.emitStatus();

    this.guestReconnectTimeoutId = window.setTimeout(() => {
      this.guestReconnectTimeoutId = null;
      if (this.role !== 'guest' || this.roomCode !== code) return;
      this.connectAsGuest(code, true);
    }, delayMs);
  }

  public requestResync(): void {
    if (this.role !== 'guest' || !this.guestConnection?.open) return;
    try {
      this.guestConnection.send({ type: 'sync_request' } satisfies JamMessage);
    } catch {
      // ignore
    }
  }

  private handleIncomingGuest(conn: DataConnection): void {
    let registered = false;

    const sendFullSyncToGuest = (seat: PlayerSeat, isResync: boolean) => {
      if (!conn.open) return;
      const initMsg: JamMessage = {
        type: 'full_sync',
        assignedSeat: seat,
        players: this.players,
        state: this.callbacks.getAuthoritativeState(),
        sentAt: Date.now(),
        stateRev: this.stateRev,
        isResync,
      };
      try {
        conn.send(initMsg);
      } catch {
        // ignore
      }
    };

    const registerGuest = (explicitClientId?: string) => {
      if (this.role !== 'host') return;
      const existingByPeer = this.hostConnections.get(conn.peer);
      if (registered && existingByPeer && existingByPeer.conn === conn) {
        existingByPeer.lastSeenMs = Date.now();
        if (explicitClientId && !existingByPeer.clientId) {
          existingByPeer.clientId = explicitClientId;
          this.players = this.players.map((p) =>
            p.peerId === conn.peer ? { ...p, clientId: explicitClientId } : p,
          );
        }
        // Guest retried `guest_hello` because initial full_sync wasn't received yet; resend it
        sendFullSyncToGuest(existingByPeer.seat, false);
        return;
      }

      const clientId = explicitClientId ?? extractClientIdFromMetadata(conn.metadata);

      // Evict any dead ghost seats BEFORE deciding if the room is full
      this.pruneStaleGuests(false);

      const { seat, replacedPeerId } = allocateOrReclaimSeat(this.players, clientId);

      if (seat === null) {
        // Enforce strict 4-player cap across genuinely live peers
        try {
          conn.send({ type: 'room_full', maxPlayers: MAX_PLAYERS } satisfies JamMessage);
        } catch {
          // ignore
        }
        window.setTimeout(() => {
          try {
            conn.close();
          } catch {
            // ignore
          }
        }, 300);
        return;
      }

      // If this clientId reclaimed a seat from a stale/dropped connection, cleanly retire the old one
      if (replacedPeerId && replacedPeerId !== conn.peer) {
        const oldEntry = this.hostConnections.get(replacedPeerId);
        this.hostConnections.delete(replacedPeerId);
        if (oldEntry) {
          try {
            oldEntry.conn.close();
          } catch {
            // ignore
          }
        }
        this.players = this.players.filter((p) => p.peerId !== replacedPeerId);
      }

      registered = true;
      const entry: HostGuestEntry = {
        conn,
        seat,
        clientId,
        lastSeenMs: Date.now(),
        iceDisconnectedSinceMs: null,
      };
      this.hostConnections.set(conn.peer, entry);
      this.players = [
        ...this.players.filter((p) => p.peerId !== conn.peer && p.seat !== seat),
        { seat, peerId: conn.peer, isHost: false, clientId },
      ].sort((a, b) => a.seat - b.seat);

      this.monitorHostGuestIceState(conn, entry);

      // Send authoritative initial full state sync immediately to the joining guest
      sendFullSyncToGuest(seat, false);

      // Broadcast updated 4-player roster to everyone else
      this.broadcastFromHost({ type: 'roster_update', players: this.players }, conn.peer);
      this.emitStatus();
    };

    const cleanupGuest = () => {
      const current = this.hostConnections.get(conn.peer);
      // Guard against a stale closing connection deleting a newer reconnected entry
      if (!current || current.conn !== conn) return;
      this.hostConnections.delete(conn.peer);
      this.players = this.players.filter((p) => p.peerId !== conn.peer);
      this.broadcastFromHost({ type: 'roster_update', players: this.players });
      this.emitStatus();
    };

    conn.on('data', (raw) => {
      const msg = raw as JamMessage;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

      if (msg.type === 'guest_hello') {
        registerGuest(msg.clientId);
        return;
      }

      const entry = this.hostConnections.get(conn.peer);
      if (!entry || entry.conn !== conn) {
        // Data arrived before `open` fired (rare PeerJS timing race) — register cleanly first
        registerGuest();
      }

      const activeEntry = this.hostConnections.get(conn.peer);
      if (!activeEntry || activeEntry.conn !== conn) return;
      activeEntry.lastSeenMs = Date.now();
      activeEntry.iceDisconnectedSinceMs = null;

      if (msg.type === 'guest_pong') {
        return;
      }

      if (msg.type === 'sync_request') {
        sendFullSyncToGuest(activeEntry.seat, true);
        return;
      }

      // Only relay genuine musical/machine actions and stamp authoritative actorSeat
      if (!isRelayableActionMessage(msg)) return;
      const authoritativeMsg = stampAuthoritativeSeat(msg, activeEntry.seat);
      if (authoritativeMsg.type !== 'ring_spin') {
        this.stateRev += 1;
      }
      this.broadcastFromHost(authoritativeMsg, conn.peer);
      this.callbacks.onRemoteMessage(authoritativeMsg);
    });

    conn.on('close', cleanupGuest);
    conn.on('error', cleanupGuest);

    // Handle PeerJS race where `conn.open` is already true before listener attachment
    if (conn.open) {
      registerGuest();
    } else {
      conn.on('open', () => registerGuest());
    }
  }

  private monitorHostGuestIceState(conn: DataConnection, entry: HostGuestEntry): void {
    const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
    if (!pc) return;
    pc.addEventListener('iceconnectionstatechange', () => {
      const current = this.hostConnections.get(conn.peer);
      if (!current || current.conn !== conn) return;
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
        this.evictGuestPeer(conn.peer, true);
      } else if (pc.iceConnectionState === 'disconnected') {
        if (entry.iceDisconnectedSinceMs === null) {
          entry.iceDisconnectedSinceMs = Date.now();
        }
      } else if (
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed'
      ) {
        entry.iceDisconnectedSinceMs = null;
        entry.lastSeenMs = Date.now();
      }
    });
  }

  private evictGuestPeer(peerId: string, broadcastRoster: boolean): void {
    const entry = this.hostConnections.get(peerId);
    if (!entry) return;
    this.hostConnections.delete(peerId);
    try {
      entry.conn.close();
    } catch {
      // ignore
    }
    this.players = this.players.filter((p) => p.peerId !== peerId);
    if (broadcastRoster) {
      this.broadcastFromHost({ type: 'roster_update', players: this.players });
      this.emitStatus();
    }
  }

  private pruneStaleGuests(broadcastRoster: boolean): void {
    const now = Date.now();
    const stalePeerIds: string[] = [];

    for (const [peerId, entry] of this.hostConnections.entries()) {
      const pc = (entry.conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      const iceState = pc?.iceConnectionState;
      const isClosed = !entry.conn.open || iceState === 'failed' || iceState === 'closed';
      const isSilentTooLong = now - entry.lastSeenMs > GUEST_SILENCE_EVICT_MS;
      const isIceStuckDisconnected =
        entry.iceDisconnectedSinceMs !== null &&
        now - entry.iceDisconnectedSinceMs > GUEST_ICE_DISCONNECTED_EVICT_MS;

      if (isClosed || isSilentTooLong || isIceStuckDisconnected) {
        stalePeerIds.push(peerId);
      }
    }

    if (stalePeerIds.length === 0) return;

    for (const peerId of stalePeerIds) {
      this.evictGuestPeer(peerId, false);
    }

    if (broadcastRoster) {
      this.broadcastFromHost({ type: 'roster_update', players: this.players });
      this.emitStatus();
    }
  }

  private startHostHeartbeat(): void {
    this.stopHostHeartbeat();
    // Run every 2.2s even while paused so NAT bindings stay warm across 3-4 phones,
    // dead ghosts get evicted promptly, and missed state revisions auto-heal.
    this.heartbeatIntervalId = window.setInterval(() => {
      if (this.role !== 'host') return;
      this.pruneStaleGuests(true);
      if (this.hostConnections.size === 0) return;

      const state = this.callbacks.getAuthoritativeState();
      this.broadcastFromHost({
        type: 'clock_heartbeat',
        sentAt: Date.now(),
        isPlaying: state.isPlaying,
        bpm: state.bpm,
        rings: state.rings,
        stateRev: this.stateRev,
      });
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHostHeartbeat(): void {
    if (this.heartbeatIntervalId !== null) {
      window.clearInterval(this.heartbeatIntervalId);
      this.heartbeatIntervalId = null;
    }
  }

  private broadcastFromHost(msg: JamMessage, excludePeerId?: string): void {
    for (const [peerId, entry] of this.hostConnections.entries()) {
      if (excludePeerId && peerId === excludePeerId) continue;
      if (entry.conn.open) {
        try {
          entry.conn.send(msg);
        } catch {
          // ignore transient send failure; heartbeat/pruner will clean up dead links
        }
      }
    }
  }

  /**
   * Broadcasts a local user action to peers in the active jam room.
   * No-op when playing solo.
   */
  public sendAction(msg: JamMessage): void {
    if (this.status !== 'connected') return;
    if (this.role === 'host') {
      if (isRelayableActionMessage(msg)) {
        if (msg.type !== 'ring_spin') {
          this.stateRev += 1;
        }
        this.broadcastFromHost(stampAuthoritativeSeat(msg, 0));
      } else {
        this.broadcastFromHost(msg);
      }
    } else if (this.role === 'guest' && this.guestConnection?.open) {
      try {
        if (isRelayableActionMessage(msg) && msg.type !== 'ring_spin') {
          this.lastSyncedStateRev += 1;
        }
        this.guestConnection.send(msg);
      } catch {
        // ignore transient send failure
      }
    }
  }

  private clearAllTimers(): void {
    this.stopHostHeartbeat();
    if (this.hostReconnectTimeoutId !== null) {
      window.clearTimeout(this.hostReconnectTimeoutId);
      this.hostReconnectTimeoutId = null;
    }
    if (this.guestJoinTimeoutId !== null) {
      window.clearTimeout(this.guestJoinTimeoutId);
      this.guestJoinTimeoutId = null;
    }
    if (this.guestHelloIntervalId !== null) {
      window.clearInterval(this.guestHelloIntervalId);
      this.guestHelloIntervalId = null;
    }
    if (this.guestReconnectTimeoutId !== null) {
      window.clearTimeout(this.guestReconnectTimeoutId);
      this.guestReconnectTimeoutId = null;
    }
  }

  private destroyPeerOnly(): void {
    this.clearAllTimers();
    for (const entry of this.hostConnections.values()) {
      try {
        entry.conn.close();
      } catch {
        // ignore
      }
    }
    this.hostConnections.clear();
    if (this.guestConnection) {
      try {
        this.guestConnection.close();
      } catch {
        // ignore
      }
      this.guestConnection = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
  }

  public leaveRoom(emit = true): void {
    this.destroyPeerOnly();
    this.role = 'solo';
    this.status = 'idle';
    this.roomCode = null;
    this.localSeat = 0;
    this.stateRev = 0;
    this.lastSyncedStateRev = 0;
    this.hostReconnectAttempt = 0;
    this.guestReconnectAttempt = 0;
    this.guestReceivedInitialSync = false;
    this.errorMessage = null;
    this.players = [{ seat: 0, peerId: 'local', isHost: true }];
    if (emit) {
      this.emitStatus();
    }
  }

  public dispose(): void {
    this.removeNetworkLifecycleListeners();
    this.leaveRoom(false);
  }
}
