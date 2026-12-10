import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Play,
  RotateCcw,
  Shuffle,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  AudioMode,
  MAX_BPM,
  MIN_BPM,
  SpinPhysicsMode,
} from '../engine/sequencerMath';
import { RecordingResult } from '../audio/synthEngine';

export interface MinimalHudProps {
  isPlaying: boolean;
  bpm: number;
  audioMode: AudioMode;
  spinMode: SpinPhysicsMode;
  playheads: [boolean, boolean, boolean, boolean];
  presetName: string;
  isRecording: boolean;
  recordRemaining: number;
  recording: RecordingResult | null;
  onTogglePlay: () => void;
  onSetAudioMode: (mode: AudioMode) => void;
  onSetSpinMode: (mode: SpinPhysicsMode) => void;
  onTogglePlayhead: (index: number) => void;
  onChangeBpm: (bpm: number) => void;
  onNextPreset: () => void;
  onRandomizePattern: () => void;
  onClearPads: () => void;
  onSyncRingSpeeds: () => void;
  onToggleRecord: () => void;
  onDismissRecording: () => void;
}

export const MinimalHud: React.FC<MinimalHudProps> = ({
  isPlaying,
  bpm,
  audioMode,
  spinMode,
  playheads,
  presetName,
  isRecording,
  recordRemaining,
  recording,
  onTogglePlay,
  onSetAudioMode,
  onSetSpinMode,
  onTogglePlayhead,
  onChangeBpm,
  onNextPreset,
  onRandomizePattern,
  onClearPads,
  onSyncRingSpeeds,
  onToggleRecord,
  onDismissRecording,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 640,
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const handleChange = (e: MediaQueryListEvent) => {
      setDockCollapsed(e.matches);
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const activePlayheadCount = playheads.filter(Boolean).length;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row: Quiet Brand Title & Helper Hint (Left) + Recording/Download Action (Right) */}
      <div className="flex items-start justify-between gap-3">
        <header className="pointer-events-auto">
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[#1e1d1a] leading-none">
            DÖNER-1
          </h1>
          <p className="hidden sm:block mt-1.5 text-xs text-[#3f3b34] leading-snug whitespace-nowrap">
            Click pads to sequence · Drag rings to spin independently · Drag backdrop to orbit
          </p>
        </header>

        {/* Live Recording Countdown or Completed Loop Download */}
        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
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
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#f4f1ea] text-[#1e1d1a] border border-[#1e1d1a]/15 shadow-sm">
              <a
                href={recording.url}
                download={recording.filename}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#e53935] hover:bg-[#cf2e2a] text-white rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download Loop ({recording.durationSec.toFixed(1)}s)
              </a>
              <button
                type="button"
                onClick={onDismissRecording}
                aria-label="Dismiss loop download"
                className="p-1.5 text-[#5a564f] hover:text-[#1e1d1a] rounded transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Center: Collapsible Unified Control Dock (Zero Center Occlusion) */}
      <div className="pointer-events-none flex flex-col items-center w-full">
        <div className="pointer-events-auto flex flex-col items-center max-w-[min(1220px,97vw)]">
          {/* Collapse / Expand Tab */}
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            aria-expanded={!dockCollapsed}
            aria-label={dockCollapsed ? 'Show hardware controls' : 'Hide hardware controls'}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-[#3f3b34] hover:text-[#1e1d1a] bg-[#f4f1ea]/95 border border-b-0 border-[#1e1d1a]/14 rounded-t-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                Show Controls
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                Hide Controls
              </>
            )}
          </button>

          {/* Unified Compact Bottom Dock */}
          {!dockCollapsed && (
            <div
              role="toolbar"
              aria-label="DÖNER-1 sequencer controls"
              className="flex flex-wrap lg:flex-nowrap items-center justify-center gap-x-2 gap-y-2 px-3 py-2 rounded-xl bg-[#f4f1ea]/95 border border-[#1e1d1a]/15 shadow-md text-[#1e1d1a]"
            >
              {/* Play / Stop */}
              <button
                type="button"
                onClick={onTogglePlay}
                aria-pressed={isPlaying}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isPlaying
                    ? 'bg-[#1e1d1a] text-[#f5f3ed] hover:bg-[#33312d]'
                    : 'bg-[#e53935] text-white hover:bg-[#cf2e2a]'
                }`}
              >
                {isPlaying ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    Stop
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    Play
                  </>
                )}
              </button>

              {/* Record 10s */}
              <button
                type="button"
                onClick={onToggleRecord}
                aria-pressed={isRecording}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isRecording
                    ? 'bg-[#c82521] text-white border-[#a81d1a]'
                    : 'bg-[#ebe7dd] text-[#24221e] border-[#1e1d1a]/14 hover:bg-[#e1dcd0]'
                }`}
              >
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    isRecording ? 'bg-white' : 'bg-[#d92626]'
                  }`}
                  aria-hidden="true"
                />
                {isRecording ? `Rec ${recordRemaining.toFixed(1)}s` : 'Rec 10s'}
              </button>

              <span className="hidden sm:inline-block h-5 w-px bg-[#1e1d1a]/12" aria-hidden="true" />

              {/* Audio Mode Switch: Mode 1 Drums vs Mode 2 D Minor Pentatonic */}
              <div
                role="group"
                aria-label="Audio synthesizer mode"
                className="flex items-center p-0.5 rounded-lg bg-[#e5e0d5] border border-[#1e1d1a]/10 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => onSetAudioMode(1)}
                  aria-pressed={audioMode === 1}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    audioMode === 1
                      ? 'bg-[#faf8f3] text-[#1e1d1a] shadow-xs'
                      : 'text-[#5a554c] hover:text-[#1e1d1a]'
                  }`}
                >
                  Drums
                </button>
                <button
                  type="button"
                  onClick={() => onSetAudioMode(2)}
                  aria-pressed={audioMode === 2}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    audioMode === 2
                      ? 'bg-[#faf8f3] text-[#1e1d1a] shadow-xs'
                      : 'text-[#5a554c] hover:text-[#1e1d1a]'
                  }`}
                >
                  D Minor
                </button>
              </div>

              {/* Spin Physics Toggle: Friction Decay vs Lock Custom Spin Speed */}
              <div
                role="group"
                aria-label="Ring spin physics"
                className="flex items-center p-0.5 rounded-lg bg-[#e5e0d5] border border-[#1e1d1a]/10 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => onSetSpinMode('friction')}
                  aria-pressed={spinMode === 'friction'}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    spinMode === 'friction'
                      ? 'bg-[#faf8f3] text-[#1e1d1a] shadow-xs'
                      : 'text-[#5a554c] hover:text-[#1e1d1a]'
                  }`}
                >
                  Friction Decay
                </button>
                <button
                  type="button"
                  onClick={() => onSetSpinMode('lock')}
                  aria-pressed={spinMode === 'lock'}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    spinMode === 'lock'
                      ? 'bg-[#faf8f3] text-[#1e1d1a] shadow-xs'
                      : 'text-[#5a554c] hover:text-[#1e1d1a]'
                  }`}
                >
                  Lock Spin
                </button>
              </div>

              <span className="hidden sm:inline-block h-5 w-px bg-[#1e1d1a]/12" aria-hidden="true" />

              {/* Top-Cap Playhead Quick Selector (1x - 4x) */}
              <div
                role="group"
                aria-label="Active playheads"
                className="flex items-center gap-1 shrink-0"
              >
                <span className="text-[11px] font-medium text-[#575249] mr-0.5 whitespace-nowrap">
                  Heads {activePlayheadCount}x
                </span>
                {[0, 1, 2, 3].map((idx) => {
                  const active = playheads[idx];
                  const deg = idx * 90;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onTogglePlayhead(idx)}
                      aria-pressed={active}
                      aria-label={`Toggle playhead ${idx + 1} at ${deg} degrees`}
                      className={`w-6 h-6 rounded text-[11px] font-mono-tech font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1f1e1b] text-[#f5f3ed] border border-[#1f1e1b]'
                          : 'bg-[#e6e1d7] text-[#666057] border border-[#1e1d1a]/12 hover:text-[#1e1d1a]'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              <span className="hidden sm:inline-block h-5 w-px bg-[#1e1d1a]/12" aria-hidden="true" />

              {/* Compact BPM Stepper */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onChangeBpm(Math.max(MIN_BPM, bpm - 4))}
                  aria-label="Decrease BPM"
                  className="w-6 h-6 rounded bg-[#e6e1d7] hover:bg-[#dcd6c9] text-xs font-semibold text-[#24221e] cursor-pointer"
                >
                  -
                </button>
                <span className="font-mono-tech text-xs font-medium text-[#1e1d1a] min-w-[54px] text-center whitespace-nowrap">
                  {bpm} BPM
                </span>
                <button
                  type="button"
                  onClick={() => onChangeBpm(Math.min(MAX_BPM, bpm + 4))}
                  aria-label="Increase BPM"
                  className="w-6 h-6 rounded bg-[#e6e1d7] hover:bg-[#dcd6c9] text-xs font-semibold text-[#24221e] cursor-pointer"
                >
                  +
                </button>
              </div>

              <span className="hidden sm:inline-block h-5 w-px bg-[#1e1d1a]/12" aria-hidden="true" />

              {/* Preset Pattern, Randomize, Sync Speeds & Clear */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onNextPreset}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#e6e1d7] hover:bg-[#dcd6c9] text-[#1e1d1a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Preset: {presetName}
                </button>
                <button
                  type="button"
                  onClick={onRandomizePattern}
                  aria-label="Generate random groove pattern"
                  title="Randomize pattern"
                  className="p-1.5 rounded-lg bg-[#e6e1d7] hover:bg-[#dcd6c9] text-[#2c2924] transition-colors cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onSyncRingSpeeds}
                  aria-label="Sync all ring speeds to master BPM"
                  title="Sync ring speeds"
                  className="p-1.5 rounded-lg bg-[#e6e1d7] hover:bg-[#dcd6c9] text-[#2c2924] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onClearPads}
                  aria-label="Clear all pads"
                  title="Clear all pads"
                  className="p-1.5 rounded-lg bg-[#e6e1d7] hover:bg-[#dcd6c9] text-[#2c2924] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
