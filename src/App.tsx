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
  NUM_RINGS,
  resetRingPhysicsToOrigin,
  resetSingleRingToOrigin,
  RingPhysicsState,
  SEQUENCER_PRESETS,
  SpinPhysicsMode,
  STEPS_PER_RING,
  togglePlayhead as togglePlayheadSafe,
} from './engine/sequencerMath';
import { RecordingResult, synthEngine } from './audio/synthEngine';
import {
  computeAngularDriftDelta,
  FullMachineState,
  JamMessage,
  parseRoomCodeFromSearch,
  PLAYER_SEATS,
  PlayerSeat,
  RingSyncSnapshot,
} from './multiplayer/jamProtocol';
import { JamSessionManager, JamSessionSnapshot } from './multiplayer/jamSessionManager';
import { DonerScene } from './scene/DonerScene';
import { RemotePadHighlightState, RemoteRingHighlightState } from './scene/SequencerStack';
import { MinimalHud } from './components/MinimalHud';
import { JamSessionModal } from './components/JamSessionModal';
import { DevPanel, DevPasscodeModal } from './components/DevPanel';

function snapshotRings(rings: RingPhysicsState[]): RingSyncSnapshot[] {
  return rings.map((r) => ({
    rotation: r.rotation,
    angularVelocity: r.angularVelocity,
    lockedSpeedRatio: r.lockedSpeedRatio,
  }));
}

export default function App() {
  // Startup Defaults: 40 BPM, all 80 pads cleared/OFF, Mode_1 (Marimba / Amadinda), Dev Panel hidden
  const [presetIndex, setPresetIndex] = useState(-1);
  const [presetLabel, setPresetLabel] = useState('Empty');
  const [pads, setPads] = useState<boolean[][]>(() => createEmptyPads());
  const [playheads, setPlayheads] = useState<[boolean, boolean, boolean, boolean]>([
    true,
    false,
    false,
    false,
  ]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [bpm, setBpm] = useState<number>(DEFAULT_BPM);
  const [audioMode, setAudioMode] = useState<AudioMode>(1);
  const [spinMode, setSpinMode] = useState<SpinPhysicsMode>('lock');

  // Individual ring mixer state (Dev Panel)
  const [ringVolumes, setRingVolumes] = useState<number[]>([1, 1, 1, 1, 1]);
  const [ringMutes, setRingMutes] = useState<boolean[]>([false, false, false, false, false]);

  // Passcode-locked Dev Panel state (hidden by default; unlocks once per session via sessionStorage)
  const [isDevUnlocked, setIsDevUnlocked] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('doner1_dev_unlocked') === '1';
    } catch {
      return false;
    }
  });
  const [devPasscodeOpen, setDevPasscodeOpen] = useState(false);
  const [devPanelOpen, setDevPanelOpen] = useState(false);

  // 10-second loop recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordRemaining, setRecordRemaining] = useState(10.0);
  const [recording, setRecording] = useState<RecordingResult | null>(null);
  const [audioRunning, setAudioRunning] = useState<boolean>(() => synthEngine.isAudioRunning());

  // Multiplayer Jam Session state
  const [jamModalOpen, setJamModalOpen] = useState(false);
  const [jamSession, setJamSession] = useState<JamSessionSnapshot>({
    role: 'solo',
    status: 'idle',
    roomCode: null,
    localSeat: 0,
    players: [{ seat: 0, peerId: 'local', isHost: true }],
    errorMessage: null,
  });
  const [cameraSeatRequest, setCameraSeatRequest] = useState<{
    seat: PlayerSeat;
    nonce: number;
  } | null>(null);
  const seatNonceRef = useRef(0);

  // Mutable refs for 60Hz ring turntable physics & remote collaborative visual feedback
  const ringPhysicsRef = useRef<RingPhysicsState[]>(createInitialRingPhysics());
  const ringSpeedRatiosRef = useRef<number[]>([1, 1, 1, 1, 1]);
  const ringDriftCorrectionRef = useRef<number[]>([0, 0, 0, 0, 0]);
  const remotePadHighlightRef = useRef<(RemotePadHighlightState | null)[][]>(
    Array.from({ length: NUM_RINGS }, () =>
      new Array<RemotePadHighlightState | null>(STEPS_PER_RING).fill(null),
    ),
  );
  const remoteRingHighlightRef = useRef<(RemoteRingHighlightState | null)[]>(
    new Array<RemoteRingHighlightState | null>(NUM_RINGS).fill(null),
  );

  // Latest state ref so JamSessionManager callbacks never read stale closures
  const stateRef = useRef({
    pads,
    playheads,
    bpm,
    isPlaying,
    audioMode,
    spinMode,
    presetLabel,
    localSeat: jamSession.localSeat,
  });
  stateRef.current = {
    pads,
    playheads,
    bpm,
    isPlaying,
    audioMode,
    spinMode,
    presetLabel,
    localSeat: jamSession.localSeat,
  };

  const jamManagerRef = useRef<JamSessionManager | null>(null);

  const requestSeatCamera = useCallback((seat: PlayerSeat) => {
    seatNonceRef.current += 1;
    setCameraSeatRequest({ seat, nonce: seatNonceRef.current });
  }, []);

  // Initialize PeerJS JamSessionManager once & handle ?room=CODE invite auto-join
  useEffect(() => {
    const applyRemoteMessage = (msg: JamMessage) => {
      switch (msg.type) {
        case 'full_sync': {
          const { state, assignedSeat, sentAt } = msg;
          setPads(clonePads(state.pads));
          setPlayheads([...state.playheads] as [boolean, boolean, boolean, boolean]);
          setBpm(state.bpm);
          setIsPlaying(state.isPlaying);
          setAudioMode(state.audioMode);
          setSpinMode(state.spinMode);
          setPresetLabel(state.presetName);

          const elapsedSec = state.isPlaying
            ? Math.min(0.35, Math.max(0, (Date.now() - sentAt) / 1000))
            : 0;
          for (let i = 0; i < NUM_RINGS; i++) {
            const snap = state.rings[i];
            if (!snap) continue;
            ringPhysicsRef.current[i] = {
              rotation: snap.rotation + snap.angularVelocity * elapsedSec,
              angularVelocity: snap.angularVelocity,
              lockedSpeedRatio: snap.lockedSpeedRatio,
              isDragging: false,
            };
            ringDriftCorrectionRef.current[i] = 0;
          }
          if (!msg.isResync) {
            requestSeatCamera(assignedSeat);
          }
          break;
        }

        case 'pad_toggle': {
          const { ringIndex, stepIndex, active, actorSeat } = msg;
          if (
            ringIndex < 0 ||
            ringIndex >= NUM_RINGS ||
            stepIndex < 0 ||
            stepIndex >= STEPS_PER_RING
          ) {
            return;
          }
          setPads((prev) => {
            if (prev[ringIndex][stepIndex] === active) return prev;
            const next = prev.map((row) => [...row]);
            next[ringIndex][stepIndex] = active;
            return next;
          });
          const color = PLAYER_SEATS[actorSeat]?.color ?? PLAYER_SEATS[0].color;
          remotePadHighlightRef.current[ringIndex][stepIndex] = {
            color,
            intensity: 1.0,
          };
          if (active) {
            synthEngine.triggerVoice(ringIndex, stepIndex, stateRef.current.audioMode, 0.72);
          }
          break;
        }

        case 'ring_spin': {
          const { ringIndex, rotation, angularVelocity, lockedSpeedRatio, isDragging, actorSeat } =
            msg;
          if (ringIndex < 0 || ringIndex >= NUM_RINGS) return;
          const localRing = ringPhysicsRef.current[ringIndex];
          if (!localRing.isDragging) {
            localRing.rotation = rotation;
            localRing.angularVelocity = angularVelocity;
            localRing.lockedSpeedRatio = lockedSpeedRatio;
            ringDriftCorrectionRef.current[ringIndex] = 0;
          }
          const color = PLAYER_SEATS[actorSeat]?.color ?? PLAYER_SEATS[0].color;
          remoteRingHighlightRef.current[ringIndex] = {
            color,
            intensity: 1.0,
            holding: isDragging,
          };
          break;
        }

        case 'playhead_toggle': {
          setPlayheads([...msg.playheads] as [boolean, boolean, boolean, boolean]);
          break;
        }

        case 'transport': {
          setIsPlaying(msg.isPlaying);
          for (let i = 0; i < NUM_RINGS; i++) {
            const snap = msg.rings[i];
            const localRing = ringPhysicsRef.current[i];
            if (!snap || localRing.isDragging) continue;
            localRing.rotation = snap.rotation;
            localRing.angularVelocity = snap.angularVelocity;
            localRing.lockedSpeedRatio = snap.lockedSpeedRatio;
            ringDriftCorrectionRef.current[i] = 0;
          }
          break;
        }

        case 'bpm_change': {
          setBpm(Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(msg.bpm))));
          break;
        }

        case 'mode_change': {
          setAudioMode(msg.audioMode);
          break;
        }

        case 'spin_mode_change': {
          setSpinMode(msg.spinMode);
          if (msg.spinMode === 'friction') {
            for (const ring of ringPhysicsRef.current) {
              ring.lockedSpeedRatio = null;
            }
          }
          break;
        }

        case 'preset_sync': {
          setPads(clonePads(msg.pads));
          setPlayheads([...msg.playheads] as [boolean, boolean, boolean, boolean]);
          setBpm(msg.bpm);
          setAudioMode(msg.audioMode);
          setPresetLabel(msg.presetName);
          for (let i = 0; i < NUM_RINGS; i++) {
            const snap = msg.rings[i];
            const localRing = ringPhysicsRef.current[i];
            if (!snap || localRing.isDragging) continue;
            localRing.rotation = snap.rotation;
            localRing.angularVelocity = snap.angularVelocity;
            localRing.lockedSpeedRatio = snap.lockedSpeedRatio;
            ringDriftCorrectionRef.current[i] = 0;
          }
          break;
        }

        case 'sync_speeds': {
          for (let i = 0; i < NUM_RINGS; i++) {
            const snap = msg.rings[i];
            const localRing = ringPhysicsRef.current[i];
            if (!snap || localRing.isDragging) continue;
            localRing.rotation = snap.rotation;
            localRing.lockedSpeedRatio = null;
            localRing.angularVelocity = snap.angularVelocity;
            ringDriftCorrectionRef.current[i] = 0;
          }
          break;
        }

        case 'clock_heartbeat': {
          if (msg.bpm !== stateRef.current.bpm) {
            setBpm(msg.bpm);
          }
          if (msg.isPlaying !== stateRef.current.isPlaying) {
            setIsPlaying(msg.isPlaying);
          }
          const elapsedSec = Math.min(0.25, Math.max(0, (Date.now() - msg.sentAt) / 1000));
          for (let i = 0; i < NUM_RINGS; i++) {
            const remote = msg.rings[i];
            const local = ringPhysicsRef.current[i];
            if (!remote || local.isDragging) continue;
            const targetRotation = remote.rotation + remote.angularVelocity * elapsedSec;
            const delta = computeAngularDriftDelta(local.rotation, targetRotation);
            ringDriftCorrectionRef.current[i] = delta;
            local.lockedSpeedRatio = remote.lockedSpeedRatio;
            local.angularVelocity = local.angularVelocity * 0.65 + remote.angularVelocity * 0.35;
          }
          break;
        }

        default:
          break;
      }
    };

    const manager = new JamSessionManager({
      onStatusChange: (snapshot) => {
        setJamSession(snapshot);
      },
      onRemoteMessage: applyRemoteMessage,
      getAuthoritativeState: (): FullMachineState => ({
        pads: clonePads(stateRef.current.pads),
        rings: snapshotRings(ringPhysicsRef.current),
        playheads: [...stateRef.current.playheads] as [boolean, boolean, boolean, boolean],
        bpm: stateRef.current.bpm,
        isPlaying: stateRef.current.isPlaying,
        audioMode: stateRef.current.audioMode,
        spinMode: stateRef.current.spinMode,
        presetName: stateRef.current.presetLabel,
      }),
    });

    jamManagerRef.current = manager;

    // Auto-join if friend opened an invite link (?room=XXXX)
    const inviteCode = parseRoomCodeFromSearch(window.location.search);
    if (inviteCode) {
      setJamModalOpen(true);
      manager.joinRoom(inviteCode);
    }

    return () => {
      manager.dispose();
      jamManagerRef.current = null;
    };
  }, [requestSeatCamera]);

  // Track Web Audio running state so mobile devices show a 1-tap unlock prompt if interrupted/locked
  useEffect(() => {
    return synthEngine.subscribeAudioState(setAudioRunning);
  }, []);

  // Revoke old recording blob URLs on unmount or replacement
  useEffect(() => {
    return () => {
      if (recording?.url) {
        URL.revokeObjectURL(recording.url);
      }
    };
  }, [recording]);

  const handleResumeAudio = useCallback(() => {
    synthEngine.unlockFromUserGesture();
    synthEngine.playMechanicalClick(920, 0.045);
  }, []);

  const handleRequestResync = useCallback(() => {
    synthEngine.unlockFromUserGesture();
    jamManagerRef.current?.requestResync();
  }, []);

  const handleCreateJamRoom = useCallback(() => {
    jamManagerRef.current?.createRoom();
    requestSeatCamera(0);
  }, [requestSeatCamera]);

  const handleJoinJamRoom = useCallback((code: string) => {
    jamManagerRef.current?.joinRoom(code);
  }, []);

  const handleLeaveJamRoom = useCallback(() => {
    jamManagerRef.current?.leaveRoom();
    if (window.location.search.includes('room=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const handleTogglePlay = useCallback(() => {
    synthEngine.unlockFromUserGesture();
    synthEngine.playMechanicalClick(840, 0.06);
    const next = !stateRef.current.isPlaying;
    if (next) {
      const baseVel = bpmToAngularVelocity(stateRef.current.bpm);
      for (const ring of ringPhysicsRef.current) {
        if (Math.abs(ring.angularVelocity) < 0.05) {
          ring.angularVelocity =
            stateRef.current.spinMode === 'lock' && ring.lockedSpeedRatio !== null
              ? baseVel * ring.lockedSpeedRatio
              : baseVel;
        }
      }
    }
    setIsPlaying(next);
    jamManagerRef.current?.sendAction({
      type: 'transport',
      isPlaying: next,
      rings: snapshotRings(ringPhysicsRef.current),
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleSetAudioMode = useCallback((mode: AudioMode) => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(mode === 1 ? 720 : 1080, 0.055);
    setAudioMode(mode);
    jamManagerRef.current?.sendAction({
      type: 'mode_change',
      audioMode: mode,
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleToggleMode = useCallback(() => {
    synthEngine.ensureContext();
    const next: AudioMode = stateRef.current.audioMode === 1 ? 2 : 1;
    synthEngine.playMechanicalClick(next === 1 ? 720 : 1080, 0.055);
    setAudioMode(next);
    jamManagerRef.current?.sendAction({
      type: 'mode_change',
      audioMode: next,
      actorSeat: stateRef.current.localSeat,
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
    jamManagerRef.current?.sendAction({
      type: 'spin_mode_change',
      spinMode: nextMode,
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleSetRingSpeedMultiplier = useCallback((ringIndex: number, multiplier: number) => {
    if (ringIndex < 0 || ringIndex >= NUM_RINGS) return;
    const clamped = Math.max(-3.0, Math.min(3.0, Math.round(multiplier * 20) / 20));
    const baseVel = bpmToAngularVelocity(stateRef.current.bpm);
    const ring = ringPhysicsRef.current[ringIndex];
    ring.lockedSpeedRatio = clamped;
    ring.angularVelocity = stateRef.current.isPlaying ? baseVel * clamped : 0;
    if (stateRef.current.spinMode !== 'lock') {
      setSpinMode('lock');
      jamManagerRef.current?.sendAction({
        type: 'spin_mode_change',
        spinMode: 'lock',
        actorSeat: stateRef.current.localSeat,
      });
    }
    jamManagerRef.current?.sendAction({
      type: 'ring_spin',
      ringIndex,
      rotation: ring.rotation,
      angularVelocity: ring.angularVelocity,
      lockedSpeedRatio: ring.lockedSpeedRatio,
      isDragging: false,
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleResetRingSpeed = useCallback((ringIndex: number) => {
    if (ringIndex < 0 || ringIndex >= NUM_RINGS) return;
    synthEngine.playMechanicalClick(1020, 0.04);
    const resetRing = resetSingleRingToOrigin(stateRef.current.isPlaying, stateRef.current.bpm);
    ringPhysicsRef.current[ringIndex] = resetRing;
    ringDriftCorrectionRef.current[ringIndex] = 0;
    ringSpeedRatiosRef.current[ringIndex] = 1;
    jamManagerRef.current?.sendAction({
      type: 'ring_spin',
      ringIndex,
      rotation: resetRing.rotation,
      angularVelocity: resetRing.angularVelocity,
      lockedSpeedRatio: null,
      isDragging: false,
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleSyncRingSpeeds = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(1040, 0.05);
    ringPhysicsRef.current = resetRingPhysicsToOrigin(
      stateRef.current.isPlaying,
      stateRef.current.bpm,
    );
    ringDriftCorrectionRef.current = [0, 0, 0, 0, 0];
    ringSpeedRatiosRef.current = [1, 1, 1, 1, 1];
    jamManagerRef.current?.sendAction({
      type: 'sync_speeds',
      rings: snapshotRings(ringPhysicsRef.current),
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleSetRingVolume = useCallback((ringIndex: number, volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    synthEngine.setRingVolume(ringIndex, clamped);
    setRingVolumes((prev) => {
      const next = [...prev];
      next[ringIndex] = clamped;
      return next;
    });
  }, []);

  const handleToggleRingMute = useCallback((ringIndex: number) => {
    synthEngine.playMechanicalClick(740, 0.04);
    setRingMutes((prev) => {
      const next = [...prev];
      next[ringIndex] = !next[ringIndex];
      synthEngine.setRingMuted(ringIndex, next[ringIndex]);
      return next;
    });
  }, []);

  const handleChangeBpm = useCallback((nextBpm: number) => {
    const clamped = Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(nextBpm)));
    setBpm(clamped);
    jamManagerRef.current?.sendAction({
      type: 'bpm_change',
      bpm: clamped,
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleTogglePad = useCallback((ringIndex: number, stepIndex: number) => {
    synthEngine.unlockFromUserGesture();
    const nowActive = !stateRef.current.pads[ringIndex][stepIndex];
    setPads((prev) => {
      const next = prev.map((row) => [...row]);
      next[ringIndex][stepIndex] = nowActive;
      return next;
    });
    if (nowActive) {
      synthEngine.triggerVoice(ringIndex, stepIndex, stateRef.current.audioMode, 0.9);
    } else {
      synthEngine.playMechanicalClick(620, 0.04);
    }
    jamManagerRef.current?.sendAction({
      type: 'pad_toggle',
      ringIndex,
      stepIndex,
      active: nowActive,
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleRingSpinBroadcast = useCallback(
    (
      ringIndex: number,
      rotation: number,
      angularVelocity: number,
      lockedSpeedRatio: number | null,
      isDragging: boolean,
    ) => {
      jamManagerRef.current?.sendAction({
        type: 'ring_spin',
        ringIndex,
        rotation,
        angularVelocity,
        lockedSpeedRatio,
        isDragging,
        actorSeat: stateRef.current.localSeat,
      });
    },
    [],
  );

  const handleTogglePlayhead = useCallback((playheadIndex: number) => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(1160, 0.05);
    const nextPlayheads = togglePlayheadSafe(stateRef.current.playheads, playheadIndex);
    setPlayheads(nextPlayheads);
    jamManagerRef.current?.sendAction({
      type: 'playhead_toggle',
      playheadIndex,
      playheads: nextPlayheads,
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleNextPreset = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(980, 0.055);
    const nextIdx = (presetIndex + 1) % SEQUENCER_PRESETS.length;
    const preset = SEQUENCER_PRESETS[nextIdx];
    const nextPads = clonePads(preset.pads);
    const nextHeads = [...preset.playheads] as [boolean, boolean, boolean, boolean];
    setPresetIndex(nextIdx);
    setPresetLabel(preset.name);
    setPads(nextPads);
    setPlayheads(nextHeads);
    setBpm(preset.bpm);
    setAudioMode(preset.mode);
    const baseVel = bpmToAngularVelocity(preset.bpm);
    for (const ring of ringPhysicsRef.current) {
      ring.lockedSpeedRatio = null;
      if (stateRef.current.isPlaying) ring.angularVelocity = baseVel;
    }
    jamManagerRef.current?.sendAction({
      type: 'preset_sync',
      pads: nextPads,
      playheads: nextHeads,
      bpm: preset.bpm,
      audioMode: preset.mode,
      presetName: preset.name,
      rings: snapshotRings(ringPhysicsRef.current),
      actorSeat: stateRef.current.localSeat,
    });
  }, [presetIndex]);

  const handleRandomizePattern = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(1120, 0.055);
    const nextPads = generateRandomGroove(stateRef.current.audioMode);
    setPads(nextPads);
    setPresetLabel('Custom');
    jamManagerRef.current?.sendAction({
      type: 'preset_sync',
      pads: nextPads,
      playheads: stateRef.current.playheads,
      bpm: stateRef.current.bpm,
      audioMode: stateRef.current.audioMode,
      presetName: 'Custom',
      rings: snapshotRings(ringPhysicsRef.current),
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleClearPads = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(520, 0.05);
    const nextPads = createEmptyPads();
    setPads(nextPads);
    setPresetLabel('Empty');
    jamManagerRef.current?.sendAction({
      type: 'preset_sync',
      pads: nextPads,
      playheads: stateRef.current.playheads,
      bpm: stateRef.current.bpm,
      audioMode: stateRef.current.audioMode,
      presetName: 'Empty',
      rings: snapshotRings(ringPhysicsRef.current),
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleResetDefaults = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(600, 0.055);
    const emptyPads = createEmptyPads();
    const defaultHeads: [boolean, boolean, boolean, boolean] = [true, false, false, false];
    setIsPlaying(false);
    setPresetIndex(-1);
    setPresetLabel('Empty');
    setPads(emptyPads);
    setPlayheads(defaultHeads);
    setBpm(DEFAULT_BPM);
    setAudioMode(1);
    setSpinMode('lock');
    setRingVolumes([1, 1, 1, 1, 1]);
    setRingMutes([false, false, false, false, false]);
    ringPhysicsRef.current = resetRingPhysicsToOrigin(false, DEFAULT_BPM);
    ringDriftCorrectionRef.current = [0, 0, 0, 0, 0];
    ringSpeedRatiosRef.current = [1, 1, 1, 1, 1];
    for (let i = 0; i < NUM_RINGS; i++) {
      synthEngine.setRingVolume(i, 1);
      synthEngine.setRingMuted(i, false);
    }
    const zeroedRings = snapshotRings(ringPhysicsRef.current);
    jamManagerRef.current?.sendAction({
      type: 'preset_sync',
      pads: emptyPads,
      playheads: defaultHeads,
      bpm: DEFAULT_BPM,
      audioMode: 1,
      presetName: 'Empty',
      rings: zeroedRings,
      actorSeat: stateRef.current.localSeat,
    });
    jamManagerRef.current?.sendAction({
      type: 'transport',
      isPlaying: false,
      rings: zeroedRings,
      actorSeat: stateRef.current.localSeat,
    });
  }, []);

  const handleToggleDevPanel = useCallback(() => {
    if (!isDevUnlocked) {
      setDevPasscodeOpen(true);
      return;
    }
    setDevPanelOpen((prev) => !prev);
  }, [isDevUnlocked]);

  const handleDevUnlocked = useCallback(() => {
    setIsDevUnlocked(true);
    try {
      window.sessionStorage.setItem('doner1_dev_unlocked', '1');
    } catch {
      // ignore sandbox storage restrictions
    }
    setDevPasscodeOpen(false);
    setDevPanelOpen(true);
  }, []);

  const handleToggleRecord = useCallback(() => {
    synthEngine.ensureContext();
    synthEngine.playMechanicalClick(780, 0.06);

    if (isRecording) {
      synthEngine.stopRecording();
      return;
    }

    if (!stateRef.current.isPlaying) {
      setIsPlaying(true);
      const baseVel = bpmToAngularVelocity(stateRef.current.bpm);
      for (const ring of ringPhysicsRef.current) {
        if (Math.abs(ring.angularVelocity) < 0.05) {
          ring.angularVelocity = baseVel;
        }
      }
      jamManagerRef.current?.sendAction({
        type: 'transport',
        isPlaying: true,
        rings: snapshotRings(ringPhysicsRef.current),
        actorSeat: stateRef.current.localSeat,
      });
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
  }, [isRecording]);

  const handleDismissRecording = useCallback(() => {
    setRecording(null);
  }, []);

  // Keyboard shortcuts: Space = Play/Stop, R = Record 10s, M = Toggle Audio Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (devPasscodeOpen) return;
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
  }, [devPasscodeOpen, handleTogglePlay, handleToggleRecord, handleToggleMode]);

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
      data-dev-unlocked={isDevUnlocked ? 'true' : 'false'}
      data-dev-panel={devPanelOpen ? 'open' : 'closed'}
      data-jam-role={jamSession.role}
      data-jam-status={jamSession.status}
      data-jam-players={jamSession.players.length}
      data-jam-seat={jamSession.localSeat}
      data-jam-room={jamSession.roomCode ?? ''}
      data-audio-running={audioRunning ? 'true' : 'false'}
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
        devPanelOpen={devPanelOpen}
        ringPhysicsRef={ringPhysicsRef}
        ringSpeedRatiosRef={ringSpeedRatiosRef}
        ringDriftCorrectionRef={ringDriftCorrectionRef}
        remotePadHighlightRef={remotePadHighlightRef}
        remoteRingHighlightRef={remoteRingHighlightRef}
        cameraSeatRequest={cameraSeatRequest}
        onTogglePlay={handleTogglePlay}
        onToggleMode={handleToggleMode}
        onToggleRecord={handleToggleRecord}
        onChangeBpm={handleChangeBpm}
        onTogglePad={handleTogglePad}
        onTogglePlayhead={handleTogglePlayhead}
        onRingSpinBroadcast={handleRingSpinBroadcast}
      />

      <MinimalHud
        isRecording={isRecording}
        recordRemaining={recordRemaining}
        recording={recording}
        jamSession={jamSession}
        devPanelOpen={devPanelOpen}
        isDevUnlocked={isDevUnlocked}
        audioLocked={isPlaying && !audioRunning}
        onResumeAudio={handleResumeAudio}
        onOpenJamModal={() => setJamModalOpen(true)}
        onToggleDevPanel={handleToggleDevPanel}
        onToggleRecord={handleToggleRecord}
        onDismissRecording={handleDismissRecording}
      />

      <DevPasscodeModal
        open={devPasscodeOpen}
        onClose={() => setDevPasscodeOpen(false)}
        onUnlocked={handleDevUnlocked}
      />

      <DevPanel
        open={devPanelOpen}
        pads={pads}
        playheads={playheads}
        isPlaying={isPlaying}
        bpm={bpm}
        audioMode={audioMode}
        spinMode={spinMode}
        presetName={presetLabel}
        isRecording={isRecording}
        recordRemaining={recordRemaining}
        recording={recording}
        ringPhysicsRef={ringPhysicsRef}
        ringSpeedRatiosRef={ringSpeedRatiosRef}
        ringVolumes={ringVolumes}
        ringMutes={ringMutes}
        jamSession={jamSession}
        onHidePanel={() => setDevPanelOpen(false)}
        onTogglePad={handleTogglePad}
        onTogglePlay={handleTogglePlay}
        onChangeBpm={handleChangeBpm}
        onSetAudioMode={handleSetAudioMode}
        onSetSpinMode={handleSetSpinMode}
        onTogglePlayhead={handleTogglePlayhead}
        onSetRingSpeedMultiplier={handleSetRingSpeedMultiplier}
        onResetRingSpeed={handleResetRingSpeed}
        onSyncAllRingSpeeds={handleSyncRingSpeeds}
        onSetRingVolume={handleSetRingVolume}
        onToggleRingMute={handleToggleRingMute}
        onNextPreset={handleNextPreset}
        onRandomizePattern={handleRandomizePattern}
        onClearPads={handleClearPads}
        onResetDefaults={handleResetDefaults}
        onToggleRecord={handleToggleRecord}
        onOpenJamModal={() => setJamModalOpen(true)}
        onCreateJamRoom={handleCreateJamRoom}
        onLeaveJamRoom={handleLeaveJamRoom}
      />

      <JamSessionModal
        open={jamModalOpen}
        session={jamSession}
        onClose={() => setJamModalOpen(false)}
        onCreateRoom={handleCreateJamRoom}
        onJoinRoom={handleJoinJamRoom}
        onLeaveRoom={handleLeaveJamRoom}
        onResync={handleRequestResync}
        onFocusSeatCamera={(seat) => {
          requestSeatCamera(seat);
          setJamModalOpen(false);
        }}
      />
    </main>
  );
}
