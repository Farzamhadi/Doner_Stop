import Peer, { DataConnection } from 'peerjs';
import {
  allocateSeat,
  FullMachineState,
  generateRoomCode,
  JamMessage,
  MAX_PLAYERS,
  PlayerInfo,
  PlayerSeat,
  roomCodeToHostPeerId,
  sanitizeRoomCode,
} from './jamProtocol';

export type JamRole = 'solo' | 'host' | 'guest';
export type JamConnectionStatus =
  | 'idle'
  | 'creating'
  | 'joining'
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

/**
 * Zero-backend PeerJS / WebRTC star-topology multiplayer manager for DÖNER-1.
 * - Host registers `doner1-jam-<CODE>` and acts as authoritative clock & state relay.
 * - Up to 3 Guests connect directly to the Host (4 total players max).
 */
export class JamSessionManager {
  private peer: Peer | null = null;
  private hostConnections = new Map<string, { conn: DataConnection; seat: PlayerSeat }>();
  private guestConnection: DataConnection | null = null;
  private heartbeatIntervalId: number | null = null;

  private role: JamRole = 'solo';
  private status: JamConnectionStatus = 'idle';
  private roomCode: string | null = null;
  private localSeat: PlayerSeat = 0;
  private players: PlayerInfo[] = [{ seat: 0, peerId: 'local', isHost: true }];
  private errorMessage: string | null = null;
  private callbacks: JamSessionCallbacks;

  constructor(callbacks: JamSessionCallbacks) {
    this.callbacks = callbacks;
  }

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

  public createRoom(preferredCode?: string): void {
    this.leaveRoom(false);
    const code = preferredCode ? sanitizeRoomCode(preferredCode) : generateRoomCode();
    const peerId = roomCodeToHostPeerId(code);

    this.role = 'host';
    this.status = 'creating';
    this.roomCode = code;
    this.localSeat = 0;
    this.errorMessage = null;
    this.players = [{ seat: 0, peerId, isHost: true }];
    this.emitStatus();

    const peer = new Peer(peerId, { debug: 0 });
    this.peer = peer;

    peer.on('open', (id) => {
      if (this.peer !== peer) return;
      this.status = 'connected';
      this.players = [{ seat: 0, peerId: id, isHost: true }];
      this.startHostHeartbeat();
      this.emitStatus();
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      this.handleIncomingGuest(conn);
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (this.peer !== peer) return;
      if (err?.type === 'unavailable-id' && !preferredCode) {
        // Rare collision on random 4-char code: retry automatically with a fresh code
        this.createRoom();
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
        try {
          peer.reconnect();
        } catch {
          // Ignore reconnect error if already closed
        }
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

    this.leaveRoom(false);
    this.role = 'guest';
    this.status = 'joining';
    this.roomCode = code;
    this.errorMessage = null;
    this.emitStatus();

    const peer = new Peer({ debug: 0 });
    this.peer = peer;
    const hostPeerId = roomCodeToHostPeerId(code);

    const joinTimeout = window.setTimeout(() => {
      if (this.peer === peer && this.status === 'joining') {
        this.status = 'error';
        this.errorMessage = `Room "${code}" did not respond. Verify the code and make sure the host is active.`;
        this.emitStatus();
        this.destroyPeerOnly();
      }
    }, 10000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(hostPeerId, { reliable: true });
      this.guestConnection = conn;

      conn.on('data', (raw) => {
        if (this.peer !== peer) return;
        const msg = raw as JamMessage;
        if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

        if (msg.type === 'room_full') {
          window.clearTimeout(joinTimeout);
          this.status = 'room_full';
          this.errorMessage = `Room Full (${msg.maxPlayers}/${msg.maxPlayers})`;
          this.role = 'solo';
          this.localSeat = 0;
          this.players = [{ seat: 0, peerId: 'local', isHost: true }];
          this.emitStatus();
          this.destroyPeerOnly();
          return;
        }

        if (msg.type === 'full_sync') {
          window.clearTimeout(joinTimeout);
          this.localSeat = msg.assignedSeat;
          this.players = msg.players;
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

        this.callbacks.onRemoteMessage(msg);
      });

      conn.on('close', () => {
        window.clearTimeout(joinTimeout);
        if (this.peer !== peer) return;
        if (this.status !== 'room_full') {
          this.role = 'solo';
          this.status = 'error';
          this.roomCode = null;
          this.localSeat = 0;
          this.players = [{ seat: 0, peerId: 'local', isHost: true }];
          this.errorMessage = 'Host ended the jam session.';
          this.emitStatus();
        }
        this.destroyPeerOnly();
      });

      conn.on('error', () => {
        window.clearTimeout(joinTimeout);
        if (this.peer !== peer) return;
        this.status = 'error';
        this.errorMessage = `Connection to room "${code}" failed.`;
        this.emitStatus();
      });
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      window.clearTimeout(joinTimeout);
      if (this.peer !== peer) return;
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

  private handleIncomingGuest(conn: DataConnection): void {
    conn.on('open', () => {
      const occupiedSeats = this.players.map((p) => p.seat);
      const seat = allocateSeat(occupiedSeats);

      if (seat === null) {
        // Enforce strict 4-player cap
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
        }, 250);
        return;
      }

      this.hostConnections.set(conn.peer, { conn, seat });
      this.players = [
        ...this.players.filter((p) => p.peerId !== conn.peer),
        { seat, peerId: conn.peer, isHost: false },
      ].sort((a, b) => a.seat - b.seat);

      // Send authoritative initial full state sync immediately to the joining guest
      const initMsg: JamMessage = {
        type: 'full_sync',
        assignedSeat: seat,
        players: this.players,
        state: this.callbacks.getAuthoritativeState(),
        sentAt: Date.now(),
      };
      try {
        conn.send(initMsg);
      } catch {
        // ignore
      }

      // Broadcast updated 4-player roster to everyone else
      this.broadcastFromHost({ type: 'roster_update', players: this.players }, conn.peer);
      this.emitStatus();
    });

    conn.on('data', (raw) => {
      const msg = raw as JamMessage;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;
      // Relay guest action to all OTHER guests and apply locally on Host
      this.broadcastFromHost(msg, conn.peer);
      this.callbacks.onRemoteMessage(msg);
    });

    const cleanupGuest = () => {
      if (!this.hostConnections.has(conn.peer)) return;
      this.hostConnections.delete(conn.peer);
      this.players = this.players.filter((p) => p.peerId !== conn.peer);
      this.broadcastFromHost({ type: 'roster_update', players: this.players });
      this.emitStatus();
    };

    conn.on('close', cleanupGuest);
    conn.on('error', cleanupGuest);
  }

  private startHostHeartbeat(): void {
    this.stopHostHeartbeat();
    // Every 2 seconds while playing, Host broadcasts authoritative clock + ring angles
    this.heartbeatIntervalId = window.setInterval(() => {
      if (this.role !== 'host' || this.hostConnections.size === 0) return;
      const state = this.callbacks.getAuthoritativeState();
      if (!state.isPlaying) return;
      this.broadcastFromHost({
        type: 'clock_heartbeat',
        sentAt: Date.now(),
        isPlaying: state.isPlaying,
        bpm: state.bpm,
        rings: state.rings,
      });
    }, 2000);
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
          // ignore transient send failure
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
      this.broadcastFromHost(msg);
    } else if (this.role === 'guest' && this.guestConnection?.open) {
      try {
        this.guestConnection.send(msg);
      } catch {
        // ignore transient send failure
      }
    }
  }

  private destroyPeerOnly(): void {
    this.stopHostHeartbeat();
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
    this.errorMessage = null;
    this.players = [{ seat: 0, peerId: 'local', isHost: true }];
    if (emit) {
      this.emitStatus();
    }
  }

  public dispose(): void {
    this.leaveRoom(false);
  }
}
