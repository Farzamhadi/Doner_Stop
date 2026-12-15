import React from 'react';
import {
  Download,
  Lock,
  PanelLeftClose,
  SlidersHorizontal,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { RecordingResult } from '../audio/synthEngine';
import { MAX_PLAYERS, PLAYER_SEATS } from '../multiplayer/jamProtocol';
import { JamSessionSnapshot } from '../multiplayer/jamSessionManager';

export interface MinimalHudProps {
  isRecording: boolean;
  recordRemaining: number;
  recording: RecordingResult | null;
  jamSession: JamSessionSnapshot;
  devPanelOpen: boolean;
  isDevUnlocked: boolean;
  audioLocked: boolean;
  onResumeAudio: () => void;
  onOpenJamModal: () => void;
  onToggleDevPanel: () => void;
  onToggleRecord: () => void;
  onDismissRecording: () => void;
}

export const MinimalHud: React.FC<MinimalHudProps> = ({
  isRecording,
  recordRemaining,
  recording,
  jamSession,
  devPanelOpen,
  isDevUnlocked,
  audioLocked,
  onResumeAudio,
  onOpenJamModal,
  onToggleDevPanel,
  onToggleRecord,
  onDismissRecording,
}) => {
  const occupiedSeats = new Set(jamSession.players.map((p) => p.seat));
  const connectedCount = jamSession.players.length;
  const isInJamRoom =
    (jamSession.role === 'host' || jamSession.role === 'guest') && Boolean(jamSession.roomCode);

  return (
    <div
      className={`pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5 transition-[padding] duration-200 ${
        devPanelOpen ? 'md:pl-[calc(clamp(390px,37vw,480px)+20px)]' : ''
      }`}
    >
      {/* Top Row: Quiet Brand Title & Helper Hint (Left) + Recording/Jam Session Pill (Right) */}
      <div className="flex items-start justify-between gap-3">
        <header className="pointer-events-auto min-w-0">
          {!devPanelOpen ? (
            <>
              <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[#1e1d1a] leading-none">
                DÖNER-1
              </h1>
              <p className="hidden md:block mt-1.5 text-xs text-[#3f3b34] leading-snug whitespace-nowrap">
                Click pads to sequence · Drag rings to spin independently · Drag backdrop to orbit
              </p>
            </>
          ) : (
            <p className="hidden lg:block text-xs text-[#3f3b34] leading-snug whitespace-nowrap pt-1.5">
              Click pads or matrix · Drag rings to spin · Drag backdrop to orbit
            </p>
          )}
        </header>

        {/* Top-Right Controls: Recording/Download + Compact JAM SESSION (N/4) Pill */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2 shrink-0">
          {isRecording && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 px-3.5 py-2 rounded-lg bg-[#1d1c1a] text-[#f5f3ed] border border-[#3a3733] shadow-sm"
            >
              <span className="inline-block w-2 h-2 rounded-full bg-[#ef4444]" aria-hidden="true" />
              <span className="font-mono-tech text-xs font-medium whitespace-nowrap">
                REC {recordRemaining.toFixed(1)}s
              </span>
              <button
                type="button"
                onClick={onToggleRecord}
                className="px-2 py-0.5 text-xs font-medium bg-[#35322e] hover:bg-[#47433e] text-[#f5f3ed] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Stop
              </button>
            </div>
          )}

          {!isRecording && recording && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#f4f1ea] text-[#1e1d1a] border border-[#1e1d1a]/15 shadow-sm">
              <a
                href={recording.url}
                download={recording.filename}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium bg-[#831420] hover:bg-[#9b1927] text-white rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download Loop ({recording.durationSec.toFixed(1)}s)
              </a>
              <button
                type="button"
                onClick={onDismissRecording}
                aria-label="Dismiss loop download"
                className="p-1 text-[#5a564f] hover:text-[#1e1d1a] rounded transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {audioLocked && (
            <button
              type="button"
              data-testid="resume-audio-button"
              onClick={onResumeAudio}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#831420] hover:bg-[#9b1927] text-white border border-[#5d0d16] shadow-sm text-[11px] font-mono-tech font-semibold tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Tap for Audio
            </button>
          )}

          {/* Compact JAM SESSION (N/4) Pill + 4 Static Player Indicator Dots */}
          <button
            type="button"
            data-testid="jam-session-button"
            onClick={onOpenJamModal}
            aria-label={`Open Jam Session lobby, ${connectedCount} of ${MAX_PLAYERS} players connected`}
            className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-[#f4f1ea] hover:bg-[#faf8f3] text-[#1e1d1a] border border-[#1e1d1a]/18 shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-[#38342e] shrink-0" aria-hidden="true" />
            <span className="font-mono-tech text-[11px] font-semibold tracking-wide">
              <span className="hidden sm:inline">
                {isInJamRoom ? `JAM ${jamSession.roomCode}` : 'JAM SESSION'} ({connectedCount}/
                {MAX_PLAYERS})
              </span>
              <span className="sm:hidden">
                {isInJamRoom ? jamSession.roomCode : 'JAM'} ({connectedCount}/{MAX_PLAYERS})
              </span>
            </span>
            <span
              className="inline-flex items-center gap-1 pl-1.5 border-l border-[#1e1d1a]/14"
              aria-hidden="true"
            >
              {PLAYER_SEATS.map((seat) => {
                const isConnected = occupiedSeats.has(seat.seat);
                return (
                  <span
                    key={seat.seat}
                    title={`Player ${seat.seat + 1} (${seat.colorName}): ${isConnected ? 'Connected' : 'Open'}`}
                    className="inline-block w-2 h-2 rounded-full transition-colors"
                    style={{
                      backgroundColor: isConnected ? seat.color : '#c8c3b8',
                    }}
                  />
                );
              })}
            </span>
          </button>
        </div>
      </div>

      {/* Bottom Corner: Discreet "Dev Panel" Toggle Button (asks passcode once, then toggles freely) */}
      <div className="flex items-end justify-end">
        <button
          type="button"
          data-testid="dev-panel-button"
          onClick={onToggleDevPanel}
          aria-expanded={devPanelOpen}
          aria-label={
            !isDevUnlocked
              ? 'Open passcode-locked Dev Panel'
              : devPanelOpen
                ? 'Collapse Dev Panel'
                : 'Reopen Dev Panel'
          }
          className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border shadow-xs text-[11px] font-mono-tech font-semibold tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
            devPanelOpen
              ? 'bg-[#1e1d1a] hover:bg-[#32302b] text-[#f5f3ed] border-[#1e1d1a]'
              : 'bg-[#f4f1ea]/92 hover:bg-[#faf8f3] text-[#3a3630] hover:text-[#1e1d1a] border-[#1e1d1a]/16'
          }`}
        >
          {!isDevUnlocked ? (
            <Lock className="w-3 h-3 text-[#831420]" aria-hidden="true" />
          ) : devPanelOpen ? (
            <PanelLeftClose className="w-3 h-3 text-[#f5f3ed]" aria-hidden="true" />
          ) : (
            <SlidersHorizontal className="w-3 h-3 text-[#831420]" aria-hidden="true" />
          )}
          Dev Panel
        </button>
      </div>
    </div>
  );
};
