import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioMode,
  bpmToAngularVelocity,
  clonePads,
  createEmptyPads,
  createInitialRingPhysics,
  DEFAULT_BPM,
  generateRandomGroove,
  MAX_BPM,
  MIN_BPM,
  RingPhysicsState,
  SEQUENCER_PRESETS,
  SpinPhysicsMode,
  togglePlayhead as togglePlayheadSafe,
} from './engine/sequencerMath';
import { RecordingResult, synthEngine } from './audio/synthEngine';
import { DonerScene } from './scene/DonerScene';
import { MinimalHud } from './components/MinimalHud';

export default function App() {
  const initialPreset = SEQUENCER_PRESETS[0];

  const [presetIndex, setPresetIndex] = useState(0);
  const [presetLabel, setPresetLabel] = useState(initialPreset.name);
  const [pads, setPads] = useState<boolean[][]>(() => clonePads(initialPreset.pads));
  const [playheads, setPlayheads] = useState<[boolean, boolean, boolean, boolean]>([
    ...initialPreset.playheads,
  ]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [bpm, setBpm] = useState<number>(initialPreset.bpm || DEFAULT_BPM);
  const [audioMode, setAudioMode] = useState<AudioMode>(initialPreset.mode);
  const [spinMode, setSpinMode] = useState<SpinPhysicsMode>('lock');

  // 10-second loop recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordRemaining, setRecordRemaining] = useState(10.0);
  const [recording, setRecording] = useState<RecordingResult | null>(null);

  // Mutable refs for 60Hz ring turntable physics without React re-renders
  const ringPhysicsRef = useRef<RingPhysicsState[]>(createInitialRingPhysics());
  const ringSpeedRatiosRef = useRef<number[]>([1, 1, 1, 1, 1]);

  // Revoke old recording blob URLs on unmount or replacement
  useEffect(() => {
    return () => {
      if (recording?.url) {
        URL.revokeObjectURL(recording.url);
      }
    };
  }, [recording]);

  const handleTogglePlay = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(840, 0.06);
    setIsPlaying((prev) => {
      const next = !prev;
      if (next) {
        const baseVel = bpmToAngularVelocity(bpm);
        for (const ring of ringPhysicsRef.current) {
          if (Math.abs(ring.angularVelocity) < 0.1) {
            ring.angularVelocity =
              spinMode === 'lock' && ring.lockedSpeedRatio !== null
                ? baseVel * ring.lockedSpeedRatio
                : baseVel;
          }
        }
      }
      return next;
    });
  }, [bpm, spinMode]);

  const handleSetAudioMode = useCallback((mode: AudioMode) => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(mode === 1 ? 720 : 1080, 0.055);
    setAudioMode(mode);
  }, []);

  const handleToggleMode = useCallback(() => {
    synthEngine.ensureContext();
    setAudioMode((prev) => {
      const next: AudioMode = prev === 1 ? 2 : 1;
      synthEngine.playMechanicalClick(next === 1 ? 720 : 1080, 0.055);
      return next;
    });
  }, []);

  const handleSetSpinMode = useCallback((nextMode: SpinPhysicsMode) => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(920, 0.045);
    setSpinMode(nextMode);
    if (nextMode === 'friction') {
      for (const ring of ringPhysicsRef.current) {
        ring.lockedSpeedRatio = null;
      }
    }
  }, []);

  const handleSyncRingSpeeds = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(1040, 0.05);
    const baseVel = bpmToAngularVelocity(bpm);
    for (const ring of ringPhysicsRef.current) {
      ring.lockedSpeedRatio = null;
      ring.angularVelocity = isPlaying ? baseVel : 0;
    }
  }, [bpm, isPlaying]);

  const handleChangeBpm = useCallback((nextBpm: number) => {
    const clamped = Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(nextBpm)));
    setBpm(clamped);
  }, []);

  const handleTogglePad = useCallback(
    (ringIndex: number, stepIndex: number) => {
      synthEngine.ensureContext();
      setPads((prev) => {
        const next = prev.map((row) => [...row]);
        const nowActive = !next[ringIndex][stepIndex];
        next[ringIndex][stepIndex] = nowActive;
        if (nowActive) {
          // Instant musical audition preview when activating a pad
          synthEngine.triggerVoice(ringIndex, stepIndex, audioMode, 0.9);
        } else {
          synthEngine.playMechanicalClick(620, 0.04);
        }
        return next;
      });
    },
    [audioMode],
  );

  const handleTogglePlayhead = useCallback((playheadIndex: number) => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(1160, 0.05);
    setPlayheads((prev) => togglePlayheadSafe(prev, playheadIndex));
  }, []);

  const handleNextPreset = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(980, 0.055);
    const nextIdx = (presetIndex + 1) % SEQUENCER_PRESETS.length;
    const preset = SEQUENCER_PRESETS[nextIdx];
    setPresetIndex(nextIdx);
    setPresetLabel(preset.name);
    setPads(clonePads(preset.pads));
    setPlayheads([...preset.playheads]);
    setBpm(preset.bpm);
    setAudioMode(preset.mode);
    // Re-sync platter speeds cleanly on preset switch
    const baseVel = bpmToAngularVelocity(preset.bpm);
    for (const ring of ringPhysicsRef.current) {
      ring.lockedSpeedRatio = null;
      if (isPlaying) ring.angularVelocity = baseVel;
    }
  }, [presetIndex, isPlaying]);

  const handleRandomizePattern = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(1120, 0.055);
    setPads(generateRandomGroove(audioMode));
    setPresetLabel('Custom');
  }, [audioMode]);

  const handleClearPads = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(520, 0.05);
    setPads(createEmptyPads());
    setPresetLabel('Empty');
  }, []);

  const handleToggleRecord = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(780, 0.06);

    if (isRecording) {
      synthEngine.stopRecording();
      return;
    }

    // Automatically start playback if user hits Record while stopped so the captured loop has audio
    if (!isPlaying) {
      setIsPlaying(true);
      const baseVel = bpmToAngularVelocity(bpm);
      for (const ring of ringPhysicsRef.current) {
        if (Math.abs(ring.angularVelocity) < 0.1) {
          ring.angularVelocity = baseVel;
        }
      }
    }

    setRecording(null);
    setRecordRemaining(10.0);

    const started = synthEngine.startRecording(
      10.0,
      (remaining) => {
        setRecordRemaining(remaining);
      },
      (result) => {
        setIsRecording(false);
        setRecordRemaining(10.0);
        if (result) {
          setRecording(result);
        }
      },
    );
    if (started) {
      setIsRecording(true);
    }
  }, [isRecording, isPlaying, bpm]);

  const handleDismissRecording = useCallback(() => {
    setRecording(null);
  }, []);

  // Keyboard shortcuts: Space = Play/Stop, R = Record 10s, M = Toggle Audio Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        handleToggleRecord();
      } else if (e.key === 'm' || e.key === 'M') {
        handleToggleMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleToggleRecord, handleToggleMode]);

  const totalActivePads = useMemo(
    () => pads.reduce((acc, row) => acc + row.filter(Boolean).length, 0),
    [pads],
  );
  const activePlayheadCount = useMemo(
    () => playheads.filter(Boolean).length,
    [playheads],
  );

  return (
    <main
      className="relative w-screen h-screen overflow-hidden bg-[#c2bcb0]"
      data-playing={isPlaying ? 'true' : 'false'}
      data-audio-mode={audioMode}
      data-spin-mode={spinMode}
      data-playheads={activePlayheadCount}
      data-recording={isRecording ? 'true' : 'false'}
      data-has-recording={recording ? 'true' : 'false'}
      data-active-pads={totalActivePads}
      data-bpm={bpm}
    >
      <DonerScene
        pads={pads}
        playheads={playheads}
        isPlaying={isPlaying}
        bpm={bpm}
        audioMode={audioMode}
        spinMode={spinMode}
        isRecording={isRecording}
        recordRemaining={recordRemaining}
        ringPhysicsRef={ringPhysicsRef}
        ringSpeedRatiosRef={ringSpeedRatiosRef}
        onTogglePlay={handleTogglePlay}
        onToggleMode={handleToggleMode}
        onToggleRecord={handleToggleRecord}
        onChangeBpm={handleChangeBpm}
        onTogglePad={handleTogglePad}
        onTogglePlayhead={handleTogglePlayhead}
      />

      <MinimalHud
        isPlaying={isPlaying}
        bpm={bpm}
        audioMode={audioMode}
        spinMode={spinMode}
        playheads={playheads}
        presetName={presetLabel}
        isRecording={isRecording}
        recordRemaining={recordRemaining}
        recording={recording}
        onTogglePlay={handleTogglePlay}
        onSetAudioMode={handleSetAudioMode}
        onSetSpinMode={handleSetSpinMode}
        onTogglePlayhead={handleTogglePlayhead}
        onChangeBpm={handleChangeBpm}
        onNextPreset={handleNextPreset}
        onRandomizePattern={handleRandomizePattern}
        onClearPads={handleClearPads}
        onSyncRingSpeeds={handleSyncRingSpeeds}
        onToggleRecord={handleToggleRecord}
        onDismissRecording={handleDismissRecording}
      />
    </main>
  );
}
