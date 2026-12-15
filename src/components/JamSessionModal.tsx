import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, LogOut, Radio, RefreshCw, Users, X } from 'lucide-react';
import {
  buildInviteLink,
  MAX_PLAYERS,
  PLAYER_SEATS,
  PlayerSeat,
  sanitizeRoomCode,
} from '../multiplayer/jamProtocol';
import { JamSessionSnapshot } from '../multiplayer/jamSessionManager';

export interface JamSessionModalProps {
  open: boolean;
  session: JamSessionSnapshot;
  onClose: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onResync?: () => void;
  onFocusSeatCamera: (seat: PlayerSeat) => void;
}

export const JamSessionModal: React.FC<JamSessionModalProps> = ({
  open,
  session,
  onClose,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onResync,
  onFocusSeatCamera,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (!open) return null;

  const isInRoom = session.role === 'host' || session.role === 'guest';
  const occupiedMap = new Map(session.players.map((p) => [p.seat, p]));

  const handleCopyLink = async () => {
    if (!session.roomCode) return;
    const link = buildInviteLink(window.location.href, session.roomCode);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Fallback copy via temporary input
      const temp = document.createElement('input');
      temp.value = link;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
      setCopied(true);
    }
  };

  const handleSubmitJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeRoomCode(joinCode);
    if (cleaned.length === 4) {
      onJoinRoom(cleaned);
    } else {
      inputRef.current?.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#191816]/45 pointer-events-auto"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="jam-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#f4f1ea] border border-[#1e1d1a]/18 shadow-xl text-[#1e1d1a] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1e1d1a]/10">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-[#1e1d1a]" aria-hidden="true" />
            <h2 id="jam-modal-title" className="text-sm font-semibold tracking-tight">
              Jam Session ({session.players.length}/{MAX_PLAYERS})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close jam session modal"
            className="p-1.5 rounded-lg text-[#555048] hover:text-[#1e1d1a] hover:bg-[#e7e2d7] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Status / Error Banner (including Room Full 4/4 notice) */}
          {(session.status === 'room_full' || session.status === 'error') && session.errorMessage && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-lg bg-[#e53935]/12 border border-[#e53935]/30 text-xs font-medium text-[#991b1b]"
            >
              {session.errorMessage}
            </div>
          )}

          {/* Active Room Panel OR Host / Join Options */}
          {isInRoom && session.roomCode ? (
            <div className="space-y-3.5 p-4 rounded-xl bg-[#eae6dc] border border-[#1e1d1a]/10">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium text-[#5c564d]">
                    {session.role === 'host' ? 'Hosting Room' : 'Connected to Room'}
                    {' · '}
                    {session.status === 'connected'
                      ? 'Live Sync'
                      : session.status === 'creating'
                        ? 'Opening...'
                        : session.status === 'reconnecting'
                          ? 'Reconnecting...'
                          : 'Connecting...'}
                  </p>
                  <p
                    data-testid="jam-room-code"
                    className="mt-1 font-mono-tech text-2xl font-semibold tracking-[0.22em] text-[#1a1917]"
                  >
                    {session.roomCode}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#1e1d1a] hover:bg-[#32302b] text-[#f5f3ed] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Copied Link
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        Copy Invite Link
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[#1e1d1a]/10">
                <span className="text-xs text-[#544f46]">
                  You are{' '}
                  <strong className="font-semibold text-[#1e1d1a]">
                    Player {session.localSeat + 1} ({PLAYER_SEATS[session.localSeat].colorName})
                  </strong>
                </span>
                <div className="flex items-center gap-1.5">
                  {session.role === 'guest' && session.status === 'connected' && onResync && (
                    <button
                      type="button"
                      onClick={onResync}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#3b3730] hover:bg-[#1e1d1a]/10 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      Resync
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#991b1b] hover:bg-[#e53935]/10 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    Leave Room
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Option 1: Create Room (Host) */}
              <div className="p-4 rounded-xl bg-[#eae6dc] border border-[#1e1d1a]/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[#1e1d1a]">Create Room (Host)</h3>
                    <p className="text-xs text-[#575249] mt-0.5">
                      Start a 4-player P2P jam and share a 4-letter invite code.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onCreateRoom}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#e53935] hover:bg-[#cf2e2a] text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                  Create Jam Room
                </button>
              </div>

              {/* Option 2: Join Room (Guest) */}
              <form
                onSubmit={handleSubmitJoin}
                className="p-4 rounded-xl bg-[#eae6dc] border border-[#1e1d1a]/10 space-y-2.5"
              >
                <div>
                  <label
                    htmlFor="jam-room-code-input"
                    className="block text-xs font-semibold text-[#1e1d1a]"
                  >
                    Join Room (Guest)
                  </label>
                  <p className="text-xs text-[#575249] mt-0.5">
                    Enter a friend&apos;s 4-character Room Code (max 4 players).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={inputRef}
                    id="jam-room-code-input"
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(sanitizeRoomCode(e.target.value))}
                    placeholder="DNR1"
                    maxLength={4}
                    autoComplete="off"
                    spellCheck={false}
                    className="flex-1 px-3 py-2 rounded-lg bg-[#faf8f3] border border-[#1e1d1a]/18 font-mono-tech text-sm font-semibold tracking-[0.22em] uppercase text-[#1e1d1a] placeholder:text-[#a6a095] focus:outline-none focus:border-[#1e1d1a]"
                  />
                  <button
                    type="submit"
                    disabled={joinCode.length !== 4}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#1e1d1a] hover:bg-[#32302b] disabled:opacity-40 text-[#f5f3ed] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    Join Room
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* 4-Seat Cardinal Perspectives & Live Player Roster */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#1e1d1a]">
                Player Seats &amp; 90° Perspectives
              </h3>
              <span className="text-[11px] text-[#5c564d]">Click seat to jump view</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {PLAYER_SEATS.map((meta) => {
                const occupant = occupiedMap.get(meta.seat);
                const isLocal = meta.seat === session.localSeat;
                return (
                  <button
                    key={meta.seat}
                    type="button"
                    onClick={() => onFocusSeatCamera(meta.seat)}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      occupant
                        ? 'bg-[#faf8f3] border-[#1e1d1a]/16 hover:border-[#1e1d1a]/35'
                        : 'bg-[#ede9df]/70 border-[#1e1d1a]/8 hover:border-[#1e1d1a]/25'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: occupant ? meta.color : '#bdb7ac',
                        }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#1e1d1a] truncate">
                          Player {meta.seat + 1}
                          {isLocal ? ' (You)' : ''}
                        </div>
                        <div className="text-[11px] text-[#5e584f] truncate">
                          {meta.cardinalLabel}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-[#5e584f] shrink-0 ml-1">
                      {occupant ? (occupant.isHost ? 'Host' : 'Live') : 'Open'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
