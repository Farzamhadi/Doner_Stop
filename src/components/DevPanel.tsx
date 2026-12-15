import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Delete,
  Download,
  Lock,
  LogOut,
  PanelLeftClose,
  Play,
  Radio,
  RotateCcw,
  Shuffle,
  Square,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AudioMode,
  getRingActiveSteps,
  MAX_BPM,
  MIN_BPM,
  NUM_RINGS,
  RING_SPECS,
  RingPhysicsState,
  SpinPhysicsMode,
  STEPS_PER_RING,
} from '../engine/sequencerMath';
import { RecordingResult } from '../audio/synthEngine';
import { buildInviteLink, MAX_PLAYERS } from '../multiplayer/jamProtocol';
import { JamSessionSnapshot } from '../multiplayer/jamSessionManager';

export const DEV_PANEL_PASSCODE = '5555';

/**
 * Computes exact desktop left sidebar width (px) matching CSS `clamp(390px, 37vw, 480px)`
 * so the Three.js camera view offset centers the 3D DÖNER-1 in the right pane to the exact pixel.
 */
export function getDevSidebarWidthPx(viewportWidth: number): number {
  return Math.min(480, Math.max(390, Math.round(viewportWidth * 0.37)));
}

export interface DevPasscodeModalProps {
  open: boolean;
  onClose: () => void;
  onUnlocked: () => void;
}

export const DevPasscodeModal: React.FC<DevPasscodeModalProps> = ({
  open,
  onClose,
  onUnlocked,
}) => {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) {
      setDigits('');
      setError(false);
    }
  }, [open]);

  const appendDigit = (d: string) => {
    setError(false);
    setDigits((prev) => {
      if (prev.length >= 4) return prev;
      const next = prev + d;
      if (next.length === 4) {
        if (next === DEV_PANEL_PASSCODE) {
          window.setTimeout(() => onUnlocked(), 60);
        } else {
          setError(true);
          window.setTimeout(() => setDigits(''), 380);
        }
      }
      return next;
    });
  };

  const handleBackspace = () => {
    setError(false);
    setDigits((prev) => prev.slice(0, -1));
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      data-testid="dev-passcode-modal"
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#191816]/45 pointer-events-auto"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dev-passcode-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xs rounded-2xl bg-[#f4f1ea] border border-[#1e1d1a]/18 shadow-xl text-[#1e1d1a] overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#1e1d1a]/10">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#831420]" aria-hidden="true" />
            <h2 id="dev-passcode-title" className="text-xs font-semibold tracking-wide uppercase">
              Dev Panel Passcode
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close passcode prompt"
            className="p-1 rounded-md text-[#555048] hover:text-[#1e1d1a] hover:bg-[#e6e1d7] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-[#544f46] text-center">
            Enter 4-digit access code once this session to unlock full parameters &amp; 5×16 Launchpad Matrix.
          </p>

          {/* 4 Passcode Digit Slots */}
          <div className="flex items-center justify-center gap-3" aria-live="polite">
            {[0, 1, 2, 3].map((idx) => {
              const filled = idx < digits.length;
              return (
                <div
                  key={idx}
                  className={`w-11 h-12 rounded-xl border flex items-center justify-center font-mono-tech text-lg font-semibold transition-colors ${
                    error
                      ? 'bg-[#e53935]/12 border-[#e53935] text-[#991b1b]'
                      : filled
                        ? 'bg-[#1e1d1a] border-[#1e1d1a] text-[#f5f3ed]'
                        : 'bg-[#faf8f3] border-[#1e1d1a]/18 text-[#9e988d]'
                  }`}
                >
                  {filled ? '•' : ''}
                </div>
              );
            })}
          </div>

          {error ? (
            <p role="alert" className="text-[11px] font-medium text-[#b91c1c] text-center">
              Incorrect passcode. Try again.
            </p>
          ) : (
            <p className="text-[11px] text-[#736c61] text-center">
              Type digits on keyboard or tap keypad
            </p>
          )}

          {/* Tactile Numeric Keypad */}
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => appendDigit(n)}
                className="h-11 rounded-lg bg-[#eae5db] hover:bg-[#ded8cc] active:bg-[#d2cbbd] font-mono-tech text-sm font-semibold text-[#1e1d1a] border border-[#1e1d1a]/10 transition-colors cursor-pointer"
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setDigits('');
                setError(false);
              }}
              className="h-11 rounded-lg bg-[#e3ddd2] hover:bg-[#d8d1c4] text-[11px] font-semibold text-[#544f46] border border-[#1e1d1a]/10 transition-colors cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => appendDigit('0')}
              className="h-11 rounded-lg bg-[#eae5db] hover:bg-[#ded8cc] active:bg-[#d2cbbd] font-mono-tech text-sm font-semibold text-[#1e1d1a] border border-[#1e1d1a]/10 transition-colors cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace digit"
              className="h-11 rounded-lg bg-[#e3ddd2] hover:bg-[#d8d1c4] flex items-center justify-center text-[#544f46] border border-[#1e1d1a]/10 transition-colors cursor-pointer"
            >
              <Delete className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export interface DevPanelProps {
  open: boolean;
  pads: boolean[][];
  playheads: [boolean, boolean, boolean, boolean];
  isPlaying: boolean;
  bpm: number;
  audioMode: AudioMode;
  spinMode: SpinPhysicsMode;
  presetName: string;
  isRecording: boolean;
  recordRemaining: number;
  recording: RecordingResult | null;
  ringPhysicsRef: React.MutableRefObject<RingPhysicsState[]>;
  ringSpeedRatiosRef: React.MutableRefObject<number[]>;
  ringVolumes: number[];
  ringMutes: boolean[];
  jamSession: JamSessionSnapshot;
  onHidePanel: () => void;
  onTogglePad: (ringIndex: number, stepIndex: number) => void;
  onTogglePlay: () => void;
  onChangeBpm: (bpm: number) => void;
  onSetAudioMode: (mode: AudioMode) => void;
  onSetSpinMode: (mode: SpinPhysicsMode) => void;
  onTogglePlayhead: (index: number) => void;
  onSetRingSpeedMultiplier: (ringIndex: number, multiplier: number) => void;
  onResetRingSpeed: (ringIndex: number) => void;
  onSyncAllRingSpeeds: () => void;
  onSetRingVolume: (ringIndex: number, volume: number) => void;
  onToggleRingMute: (ringIndex: number) => void;
  onNextPreset: () => void;
  onRandomizePattern: () => void;
  onClearPads: () => void;
  onResetDefaults: () => void;
  onToggleRecord: () => void;
  onOpenJamModal: () => void;
  onCreateJamRoom: () => void;
  onLeaveJamRoom: () => void;
}

export const DevPanel: React.FC<DevPanelProps> = ({
  open,
  pads,
  playheads,
  isPlaying,
  bpm,
  audioMode,
  spinMode,
  presetName,
  isRecording,
  recordRemaining,
  recording,
  ringPhysicsRef,
  ringSpeedRatiosRef,
  ringVolumes,
  ringMutes,
  jamSession,
  onHidePanel,
  onTogglePad,
  onTogglePlay,
  onChangeBpm,
  onSetAudioMode,
  onSetSpinMode,
  onTogglePlayhead,
  onSetRingSpeedMultiplier,
  onResetRingSpeed,
  onSyncAllRingSpeeds,
  onSetRingVolume,
  onToggleRingMute,
  onNextPreset,
  onRandomizePattern,
  onClearPads,
  onResetDefaults,
  onToggleRecord,
  onOpenJamModal,
  onCreateJamRoom,
  onLeaveJamRoom,
}) => {
  // Live playhead columns, angles, and speed multipliers synced via lightweight rAF when panel is open
  const [activeStepsByRing, setActiveStepsByRing] = useState<number[][]>(() =>
    Array.from({ length: NUM_RINGS }, () => [0]),
  );
  const [liveRatios, setLiveRatios] = useState<number[]>([1, 1, 1, 1, 1]);
  const [ringAnglesDeg, setRingAnglesDeg] = useState<number[]>([0, 0, 0, 0, 0]);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!copiedLink) return;
    const id = window.setTimeout(() => setCopiedLink(false), 1800);
    return () => window.clearTimeout(id);
  }, [copiedLink]);

  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    let lastKey = '';
    let lastRatioSample = 0;

    const tick = (now: number) => {
      const nextSteps: number[][] = [];
      let key = '';
      for (let r = 0; r < NUM_RINGS; r++) {
        const rot = ringPhysicsRef.current[r]?.rotation ?? 0;
        const steps = getRingActiveSteps(rot, playheads);
        nextSteps.push(steps);
        key += `${steps.join(',')}|`;
      }
      if (key !== lastKey) {
        lastKey = key;
        setActiveStepsByRing(nextSteps);
      }

      if (now - lastRatioSample > 120) {
        lastRatioSample = now;
        const ratios = ringPhysicsRef.current.map((ring, idx) => {
          if (ring.lockedSpeedRatio !== null && spinMode === 'lock') {
            return ring.lockedSpeedRatio;
          }
          if (!isPlaying) {
            return 1.0;
          }
          const live = ringSpeedRatiosRef.current[idx];
          return Number.isFinite(live) ? Math.round(live * 20) / 20 : 1;
        });
        setLiveRatios(ratios);

        const degs = ringPhysicsRef.current.map((ring) => {
          const deg = Math.round(((ring.rotation * 180) / Math.PI) % 360);
          return Object.is(deg, -0) ? 0 : deg;
        });
        setRingAnglesDeg(degs);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, isPlaying, playheads, ringPhysicsRef, ringSpeedRatiosRef, spinMode]);

  if (!open) return null;

  const isInRoom =
    (jamSession.role === 'host' || jamSession.role === 'guest') && Boolean(jamSession.roomCode);

  const handleCopyInvite = async () => {
    if (!jamSession.roomCode) return;
    const url = buildInviteLink(window.location.href, jamSession.roomCode);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
    } catch {
      const temp = document.createElement('input');
      temp.value = url;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
      setCopiedLink(true);
    }
  };

  return (
    <aside
      data-testid="dev-panel"
      aria-label="DÖNER-1 Dev Panel"
      className="pointer-events-auto fixed z-20 inset-x-0 bottom-0 h-[56vh] rounded-t-2xl border-t md:inset-x-auto md:top-0 md:bottom-0 md:left-0 md:h-screen md:w-[clamp(390px,37vw,480px)] md:rounded-none md:border-t-0 md:border-r flex flex-col bg-[#f4f1ea] border-[#1e1d1a]/18 shadow-2xl text-[#1e1d1a] overflow-hidden"
    >
      {/* Left Sidebar Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-3 bg-[#eae6dc] border-b border-[#1e1d1a]/12 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="inline-block w-2.5 h-2.5 rounded-full bg-[#831420] shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="font-mono-tech text-xs font-semibold tracking-wider uppercase text-[#1e1d1a] leading-none">
              DÖNER-1 · Dev Panel
            </h2>
            <p className="font-mono-tech text-[10px] text-[#5c564d] mt-0.5 truncate">
              {bpm} BPM · {audioMode === 1 ? 'Mode_1 Marimba / Amadinda' : 'Mode_2 Harmonic 4-Flat'}
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="hide-dev-panel-btn"
          onClick={onHidePanel}
          aria-label="Hide Dev Panel"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md bg-[#1e1d1a] hover:bg-[#32302b] text-[#f5f3ed] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <PanelLeftClose className="w-3.5 h-3.5" aria-hidden="true" />
          Hide Panel
        </button>
      </div>

      {/* Scrollable Sidebar Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Section 1: Transport & Master Tempo */}
        <div className="space-y-2 pb-2.5 border-b border-[#1e1d1a]/10">
          <div className="flex items-center gap-2">
            {/* Play / Pause */}
            <button
              type="button"
              data-testid="dev-play-btn"
              onClick={onTogglePlay}
              aria-pressed={isPlaying}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isPlaying
                  ? 'bg-[#1e1d1a] text-[#f5f3ed] hover:bg-[#33312d]'
                  : 'bg-[#831420] text-white hover:bg-[#9b1927]'
              }`}
            >
              {isPlaying ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  Play
                </>
              )}
            </button>

            {/* Master BPM Slider + Numeric Input (20-240 BPM) */}
            <div className="flex-1 flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#eae5db] border border-[#1e1d1a]/10 min-w-0">
              <label htmlFor="dev-bpm-slider" className="text-[11px] font-semibold text-[#4b463e] shrink-0">
                BPM
              </label>
              <input
                id="dev-bpm-slider"
                type="range"
                min={MIN_BPM}
                max={MAX_BPM}
                value={bpm}
                onChange={(e) => onChangeBpm(Number(e.target.value))}
                className="flex-1 min-w-0 accent-[#831420] cursor-pointer"
              />
              <input
                type="number"
                aria-label="Master BPM numeric input"
                min={MIN_BPM}
                max={MAX_BPM}
                value={bpm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isNaN(val)) onChangeBpm(val);
                }}
                className="w-12 px-1 py-0.5 rounded bg-[#faf8f3] border border-[#1e1d1a]/16 font-mono-tech text-xs font-semibold text-center text-[#1e1d1a] shrink-0"
              />
            </div>

            {/* Record 10s */}
            <button
              type="button"
              onClick={onToggleRecord}
              aria-pressed={isRecording}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isRecording
                  ? 'bg-[#c82521] text-white border-[#a81d1a]'
                  : 'bg-[#faf8f3] text-[#1e1d1a] border-[#1e1d1a]/15 hover:bg-white'
              }`}
            >
              <span
                className={`inline-block w-2 h-2 rounded-full ${
                  isRecording ? 'bg-white' : 'bg-[#d92626]'
                }`}
                aria-hidden="true"
              />
              {isRecording ? `${recordRemaining.toFixed(1)}s` : 'Rec 10s'}
            </button>
          </div>

          {!isRecording && recording && (
            <a
              href={recording.url}
              download={recording.filename}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#831420] hover:bg-[#9b1927] text-white transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Recorded Loop ({recording.durationSec.toFixed(1)}s)
            </a>
          )}

          {/* Audio Mode + Spin Physics + Playheads */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="Audio synthesizer mode"
              className="flex-1 flex items-center p-0.5 rounded-lg bg-[#e4dfd4] border border-[#1e1d1a]/10 min-w-[205px]"
            >
              <button
                type="button"
                onClick={() => onSetAudioMode(1)}
                aria-pressed={audioMode === 1}
                className={`flex-1 px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  audioMode === 1
                    ? 'bg-[#faf8f3] text-[#1e1d1a] shadow-xs'
                    : 'text-[#5a554c] hover:text-[#1e1d1a]'
                }`}
              >
                Mode_1 · Marimba
              </button>
              <button
                type="button"
                onClick={() => onSetAudioMode(2)}
                aria-pressed={audioMode === 2}
                className={`flex-1 px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  audioMode === 2
                    ? 'bg-[#faf8f3] text-[#1e1d1a] shadow-xs'
                    : 'text-[#5a554c] hover:text-[#1e1d1a]'
                }`}
              >
                Mode_2 · Harmonic
              </button>
            </div>

            <div
              role="group"
              aria-label="Ring spin physics"
              className="flex items-center p-0.5 rounded-lg bg-[#e4dfd4] border border-[#1e1d1a]/10 shrink-0"
            >
              <button
                type="button"
                onClick={() => onSetSpinMode('lock')}
                aria-pressed={spinMode === 'lock'}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  spinMode === 'lock'
                    ? 'bg-[#faf8f3] text-[#1e1d1a] shadow-xs'
                    : 'text-[#5a554c] hover:text-[#1e1d1a]'
                }`}
              >
                Lock
              </button>
              <button
                type="button"
                onClick={() => onSetSpinMode('friction')}
                aria-pressed={spinMode === 'friction'}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  spinMode === 'friction'
                    ? 'bg-[#faf8f3] text-[#1e1d1a] shadow-xs'
                    : 'text-[#5a554c] hover:text-[#1e1d1a]'
                }`}
              >
                Friction
              </button>
            </div>
          </div>

          {/* Playheads + Pattern & Reset Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="Top cap playhead toggles"
              className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#eae5db] border border-[#1e1d1a]/10 shrink-0"
            >
              <span className="text-[10px] font-semibold uppercase tracking-wide text-[#544f46] mr-0.5">
                Heads
              </span>
              {[0, 1, 2, 3].map((idx) => {
                const active = playheads[idx];
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onTogglePlayhead(idx)}
                    aria-pressed={active}
                    aria-label={`Toggle playhead ${idx + 1}`}
                    className={`w-6 h-6 rounded text-[11px] font-mono-tech font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1e1d1a] text-[#f5f3ed]'
                        : 'bg-[#faf8f3] text-[#6b655c] border border-[#1e1d1a]/12 hover:text-[#1e1d1a]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onNextPreset}
              className="px-2 py-1.5 text-[11px] font-semibold rounded-lg bg-[#e6e1d7] hover:bg-[#dbd5c8] text-[#1e1d1a] transition-colors whitespace-nowrap cursor-pointer"
            >
              Preset: {presetName}
            </button>
            <button
              type="button"
              onClick={onRandomizePattern}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-lg bg-[#e6e1d7] hover:bg-[#dbd5c8] text-[#1e1d1a] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Shuffle className="w-3 h-3" aria-hidden="true" />
              Random
            </button>
            <button
              type="button"
              data-testid="sync-rings-btn"
              onClick={onSyncAllRingSpeeds}
              title="Reset all 5 rings to 0° alignment and 1.0x speed"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-lg bg-[#e6e1d7] hover:bg-[#dbd5c8] text-[#1e1d1a] transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Sync 1x
            </button>
            <button
              type="button"
              onClick={onClearPads}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-lg bg-[#e6e1d7] hover:bg-[#dbd5c8] text-[#1e1d1a] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              Clear
            </button>
            <button
              type="button"
              data-testid="reset-machine-btn"
              onClick={onResetDefaults}
              title="Reset machine defaults and align all 5 rings to 0°"
              className="px-2 py-1.5 text-[11px] font-semibold rounded-lg bg-[#dfd7c9] hover:bg-[#d3c9b7] text-[#1e1d1a] transition-colors whitespace-nowrap cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

        {/* Section 2: Interactive 5x16 Color-Coded Launchpad Matrix (2-Tier Zero-Overflow Cards) */}
        <div className="space-y-1.5" data-testid="launchpad-grid">
          <div className="flex items-center justify-between px-1">
            <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#666057]">
              5×16 Launchpad Matrix
            </span>
            <span className="font-mono-tech text-[10px] text-[#756e64]">
              Speed · Vol / Mute
            </span>
          </div>

          {/* Step Index Strip 1..16 */}
          <div className="grid grid-cols-16 gap-0.5 sm:gap-1 px-2">
            {Array.from({ length: STEPS_PER_RING }).map((_, s) => (
              <span
                key={s}
                className={`text-center font-mono-tech text-[9px] font-medium ${
                  s % 4 === 0 ? 'text-[#2e2b26] font-semibold' : 'text-[#81796e]'
                }`}
              >
                {s + 1}
              </span>
            ))}
          </div>

          {/* 5 Ring Cards (Ring 1 Top -> Ring 5 Bottom) */}
          {RING_SPECS.map((spec, rIdx) => {
            const activeSteps = activeStepsByRing[rIdx] ?? [];
            const isMuted = ringMutes[rIdx] ?? false;
            const vol = ringVolumes[rIdx] ?? 1;
            const speedRatio = liveRatios[rIdx] ?? 1;
            const angleDeg = ringAnglesDeg[rIdx] ?? 0;
            const instrumentLabel = audioMode === 1 ? spec.mode1Label : spec.mode2Label;

            return (
              <div
                key={spec.index}
                data-testid={`lp-ring-${rIdx}`}
                data-rotation-deg={angleDeg}
                className={`p-2 rounded-xl border space-y-1.5 transition-opacity ${
                  isMuted
                    ? 'bg-[#e9e5dc]/60 border-[#1e1d1a]/8 opacity-65'
                    : 'bg-[#eae6dc]/90 border-[#1e1d1a]/12'
                }`}
              >
                {/* Ring Top Strip: Label + Per-Ring Speed Multiplier + Volume/Mute */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0 border border-[#1e1d1a]/25"
                      style={{ backgroundColor: spec.glowColor }}
                      aria-hidden="true"
                    />
                    <span className="text-[11px] font-semibold text-[#1e1d1a] leading-tight truncate">
                      R{rIdx + 1} · {instrumentLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Speed Multiplier Stepper */}
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          onSetRingSpeedMultiplier(
                            rIdx,
                            Math.max(-2.5, Math.round((speedRatio - 0.25) * 20) / 20),
                          )
                        }
                        aria-label={`Decrease Ring ${rIdx + 1} speed`}
                        className="w-5 h-5 rounded bg-[#faf8f3] hover:bg-white border border-[#1e1d1a]/14 text-[11px] font-semibold leading-none cursor-pointer"
                      >
                        -
                      </button>
                      <span className="font-mono-tech text-[10px] font-semibold w-9 text-center text-[#1e1d1a]">
                        {speedRatio.toFixed(2).replace(/\.00$/, '.0')}x
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onSetRingSpeedMultiplier(
                            rIdx,
                            Math.min(2.5, Math.round((speedRatio + 0.25) * 20) / 20),
                          )
                        }
                        aria-label={`Increase Ring ${rIdx + 1} speed`}
                        className="w-5 h-5 rounded bg-[#faf8f3] hover:bg-white border border-[#1e1d1a]/14 text-[11px] font-semibold leading-none cursor-pointer"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={() => onResetRingSpeed(rIdx)}
                        title={`Reset Ring ${rIdx + 1} to 0° & 1.0x`}
                        aria-label={`Reset Ring ${rIdx + 1} speed to sync`}
                        className="px-1 h-5 rounded bg-[#ded9cd] hover:bg-[#d2ccc0] font-mono-tech text-[10px] font-semibold text-[#2d2a25] cursor-pointer"
                      >
                        1x
                      </button>
                    </div>

                    {/* Volume Slider + Mute */}
                    <div className="flex items-center gap-1">
                      <input
                        type="range"
                        aria-label={`Ring ${rIdx + 1} volume`}
                        min={0}
                        max={100}
                        value={Math.round(vol * 100)}
                        onChange={(e) => onSetRingVolume(rIdx, Number(e.target.value) / 100)}
                        className="w-11 accent-[#1e1d1a] cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => onToggleRingMute(rIdx)}
                        aria-pressed={isMuted}
                        aria-label={isMuted ? `Unmute Ring ${rIdx + 1}` : `Mute Ring ${rIdx + 1}`}
                        className={`p-1 rounded border transition-colors cursor-pointer ${
                          isMuted
                            ? 'bg-[#831420] text-white border-[#6b0f19]'
                            : 'bg-[#faf8f3] text-[#1e1d1a] border-[#1e1d1a]/14 hover:bg-white'
                        }`}
                      >
                        {isMuted ? (
                          <VolumeX className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <Volume2 className="w-3 h-3" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* 16 Interactive Launchpad Pad Cells */}
                <div className="grid grid-cols-16 gap-0.5 sm:gap-1">
                  {Array.from({ length: STEPS_PER_RING }).map((_, sIdx) => {
                    const isLit = pads[rIdx]?.[sIdx] ?? false;
                    const isPlayhead = activeSteps.includes(sIdx);
                    const isBeatMarker = sIdx % 4 === 0;

                    return (
                      <button
                        key={sIdx}
                        type="button"
                        data-testid={`lp-cell-${rIdx}-${sIdx}`}
                        data-playhead={isPlayhead ? 'true' : 'false'}
                        aria-pressed={isLit}
                        aria-label={`Ring ${rIdx + 1} Step ${sIdx + 1} (${instrumentLabel})`}
                        onClick={() => onTogglePad(rIdx, sIdx)}
                        className={`relative h-7 rounded-md transition-transform active:scale-95 cursor-pointer border ${
                          isPlayhead
                            ? 'ring-2 ring-[#e53935] ring-offset-1 ring-offset-[#eae6dc] z-10'
                            : ''
                        }`}
                        style={{
                          backgroundColor: isLit
                            ? spec.glowColor
                            : isBeatMarker
                              ? '#dad4c8'
                              : '#e2ddd2',
                          borderColor: isLit ? 'rgba(20,18,16,0.35)' : 'rgba(30,29,26,0.14)',
                        }}
                      >
                        {isPlayhead && (
                          <span
                            className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[#e53935]"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Section 3: Compact Multiplayer Controls Footer */}
        <div className="pt-2 border-t border-[#1e1d1a]/10 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#666057]">
            Multiplayer Jam ({jamSession.players.length}/{MAX_PLAYERS})
          </span>
          <div className="flex items-center gap-1.5">
            {isInRoom && jamSession.roomCode ? (
              <>
                <button
                  type="button"
                  onClick={onOpenJamModal}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono-tech font-semibold rounded-md bg-[#faf8f3] border border-[#1e1d1a]/15 hover:bg-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Users className="w-3 h-3" aria-hidden="true" />
                  Room {jamSession.roomCode}
                </button>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-[#1e1d1a] text-[#f5f3ed] hover:bg-[#33312c] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3 h-3" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      Invite
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onLeaveJamRoom}
                  aria-label="Leave multiplayer room"
                  className="p-1 text-[#991b1b] hover:bg-[#e53935]/12 rounded-md transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onCreateJamRoom}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#faf8f3] border border-[#1e1d1a]/15 hover:bg-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Radio className="w-3 h-3 text-[#831420]" aria-hidden="true" />
                  Host Jam
                </button>
                <button
                  type="button"
                  onClick={onOpenJamModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#faf8f3] border border-[#1e1d1a]/15 hover:bg-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Users className="w-3 h-3" aria-hidden="true" />
                  Join Room
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
