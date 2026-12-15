import {
  AudioMode,
  getAmbientDrumStepKind,
  getMode1MarimbaFrequency,
  getMode2Frequency,
  getMode2PadChordFrequencies,
  NUM_RINGS,
} from '../engine/sequencerMath';

export interface RecordingResult {
  url: string;
  filename: string;
  durationSec: number;
  mimeType: string;
}

/**
 * Encodes an AudioBuffer into a standard 16-bit PCM WAV Blob.
 */
function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const totalSize = 44 + dataSize;

  const arrayBuffer = new ArrayBuffer(totalSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

interface FormantProfile {
  f1: number;
  f2: number;
  f3: number;
}

// Expressive human vowel formant bands ("Ooh", "Oh", "Ah", "Eh") for Ring 1 Theremin Voice
const VOWEL_FORMANTS: readonly FormantProfile[] = [
  { f1: 360, f2: 880, f3: 2400 }, // Ooh
  { f1: 500, f2: 1020, f3: 2550 }, // Oh
  { f1: 710, f2: 1180, f3: 2650 }, // Ah
  { f1: 540, f2: 1680, f3: 2600 }, // Eh
];

class DonerSynthEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private ringDryGains: GainNode[] = [];
  private ringWetGains: GainNode[] = [];
  private ringVolumes: number[] = new Array(NUM_RINGS).fill(1.0);
  private ringMutes: boolean[] = new Array(NUM_RINGS).fill(false);

  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private analyser: AnalyserNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private levelBuffer = new Uint8Array(32);

  // Portamento pitch memory for Ring 1 Theremin / Human Voice Formant synth
  private lastThereminFreq: number | null = null;

  // Recorder state
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordIntervalId: number | null = null;
  private recordStartMs = 0;
  private isRecordingFlag = false;
  private activeOnComplete: ((result: RecordingResult | null) => void) | null = null;

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -11;
      compressor.knee.value = 18;
      compressor.ratio.value = 3.8;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.18;

      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.88;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;

      const mediaDest = ctx.createMediaStreamDestination();

      // Lush warm studio hall reverb for acoustic marimba & harmonic pads
      const reverb = ctx.createConvolver();
      reverb.buffer = this.createStudioImpulse(ctx, 2.05, 2.6);
      const reverbSend = ctx.createGain();
      reverbSend.gain.value = 0.32;

      reverbSend.connect(reverb);
      reverb.connect(compressor);
      compressor.connect(masterGain);
      masterGain.connect(analyser);
      analyser.connect(ctx.destination);
      masterGain.connect(mediaDest);

      // Per-ring dry & reverb-send mixer channels so individual volume/mute works cleanly
      this.ringDryGains = [];
      this.ringWetGains = [];
      for (let r = 0; r < NUM_RINGS; r++) {
        const dry = ctx.createGain();
        const wet = ctx.createGain();
        const effective = this.ringMutes[r] ? 0 : this.ringVolumes[r];
        dry.gain.value = effective;
        wet.gain.value = effective;
        dry.connect(compressor);
        wet.connect(reverbSend);
        this.ringDryGains.push(dry);
        this.ringWetGains.push(wet);
      }

      this.compressor = compressor;
      this.masterGain = masterGain;
      this.reverbNode = reverb;
      this.reverbSend = reverbSend;
      this.mediaDest = mediaDest;
      this.analyser = analyser;
      this.noiseBuffer = this.createNoiseBuffer(ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Autoplay policy will unlock on first user pointer interaction
      });
    }
    return this.ctx;
  }

  public setRingVolume(ringIndex: number, volume: number): void {
    if (ringIndex < 0 || ringIndex >= NUM_RINGS) return;
    const clamped = Math.max(0, Math.min(1.5, volume));
    this.ringVolumes[ringIndex] = clamped;
    this.applyRingMix(ringIndex);
  }

  public setRingMuted(ringIndex: number, muted: boolean): void {
    if (ringIndex < 0 || ringIndex >= NUM_RINGS) return;
    this.ringMutes[ringIndex] = muted;
    this.applyRingMix(ringIndex);
  }

  private applyRingMix(ringIndex: number): void {
    if (!this.ctx || !this.ringDryGains[ringIndex] || !this.ringWetGains[ringIndex]) return;
    const now = this.ctx.currentTime;
    const target = this.ringMutes[ringIndex] ? 0 : this.ringVolumes[ringIndex];
    this.ringDryGains[ringIndex].gain.setTargetAtTime(target, now, 0.015);
    this.ringWetGains[ringIndex].gain.setTargetAtTime(target, now, 0.015);
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createStudioImpulse(ctx: AudioContext, duration: number, decay: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * duration);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        data[i] = (Math.random() * 2 - 1) * env * 0.55;
      }
    }
    return impulse;
  }

  /**
   * Returns 8 normalized audio level bars (0..1) for the 3D OLED display.
   */
  public getMeterLevels(): number[] {
    if (!this.analyser) return [0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08];
    this.analyser.getByteFrequencyData(this.levelBuffer);
    const bars: number[] = [];
    for (let i = 0; i < 8; i++) {
      const v = this.levelBuffer[i * 2] / 255;
      bars.push(Math.max(0.06, Math.min(1, v)));
    }
    return bars;
  }

  /**
   * Subtle tactile mechanical switch click when toggling hardware buttons/pads.
   */
  public playMechanicalClick(pitch = 950, gainLevel = 0.055): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.35, now + 0.018);

    gain.gain.setValueAtTime(gainLevel, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.025);
  }

  /**
   * Triggers a voice for a given ring (0=Top .. 4=Bottom), step (0..15), audio mode (1 | 2),
   * and normalized velocity (0.45 .. 1.85 derived from spin speed).
   */
  public triggerVoice(
    ringIndex: number,
    stepIndex: number,
    mode: AudioMode,
    velocity = 1.0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || ringIndex < 0 || ringIndex >= NUM_RINGS) return;
    if (this.ringMutes[ringIndex] || this.ringVolumes[ringIndex] <= 0.001) return;

    const dryBus = this.ringDryGains[ringIndex];
    const wetBus = this.ringWetGains[ringIndex];
    if (!dryBus || !wetBus) return;

    const now = ctx.currentTime;
    const v = Math.max(0.45, Math.min(1.85, velocity));

    if (mode === 1) {
      // Mode_1: Acoustic Marimba / Ugandan Amadinda (F Minor Pentatonic)
      const freq = getMode1MarimbaFrequency(ringIndex);
      this.playAmadindaMarimba(ctx, now, freq, ringIndex, v, dryBus, wetBus);
    } else {
      // Mode_2: Harmonic Composition Mode (4-Flat Relative Modes)
      switch (ringIndex) {
        case 4:
          // Ring 5 (Bottom) — Ambient Drums
          this.playAmbientDrum(ctx, now, stepIndex, v, dryBus, wetBus);
          break;
        case 3:
          // Ring 4 — Analog Sub-Bass (F Aeolian)
          this.playAnalogSubBass(ctx, now, getMode2Frequency(3, stepIndex), v, dryBus, wetBus);
          break;
        case 2:
          // Ring 3 — Lush Stereo-Chorused Pad (G Phrygian)
          this.playLushPhrygianPad(
            ctx,
            now,
            getMode2PadChordFrequencies(stepIndex),
            v,
            dryBus,
            wetBus,
          );
          break;
        case 1:
          // Ring 2 — Expressive Lead Synth (Db Lydian)
          this.playLydianLead(ctx, now, getMode2Frequency(1, stepIndex), v, dryBus, wetBus);
          break;
        case 0:
        default:
          // Ring 1 (Top) — Theremin / Human Voice Formant Synth (Bb Dorian)
          this.playThereminVoice(
            ctx,
            now,
            getMode2Frequency(0, stepIndex),
            stepIndex,
            v,
            dryBus,
            wetBus,
          );
          break;
      }
    }
  }

  // ==================== MODE_1: MARIMBA / UGANDAN AMADINDA (F MINOR PENTATONIC) ====================

  private playAmadindaMarimba(
    ctx: AudioContext,
    now: number,
    freq: number,
    ringIndex: number,
    velocity: number,
    dryBus: GainNode,
    wetBus: GainNode,
  ): void {
    const velScale = Math.min(1.3, 0.72 + velocity * 0.28);
    // Lower wooden log bars ring slightly longer than higher top bars
    const decaySec = 0.38 + ringIndex * 0.065;

    // 1. Warm acoustic fundamental bar body (sine + subtle triangle resonance)
    const fundSine = ctx.createOscillator();
    fundSine.type = 'sine';
    fundSine.frequency.setValueAtTime(freq, now);

    const fundTri = ctx.createOscillator();
    fundTri.type = 'triangle';
    fundTri.frequency.setValueAtTime(freq, now);

    const triFilter = ctx.createBiquadFilter();
    triFilter.type = 'lowpass';
    triFilter.frequency.setValueAtTime(freq * 2.8, now);

    const triGain = ctx.createGain();
    triGain.gain.value = 0.26;

    const fundEnv = ctx.createGain();
    fundEnv.gain.setValueAtTime(0.0008, now);
    fundEnv.gain.linearRampToValueAtTime(0.36 * velScale, now + 0.004);
    fundEnv.gain.exponentialRampToValueAtTime(0.0008, now + decaySec);

    fundSine.connect(fundEnv);
    fundTri.connect(triFilter);
    triFilter.connect(triGain);
    triGain.connect(fundEnv);

    // 2. Classic arched marimba 4x overtone + woody amadinda 3x log-bar harmonic
    const over4 = ctx.createOscillator();
    over4.type = 'sine';
    over4.frequency.setValueAtTime(freq * 4.0, now);
    const over4Env = ctx.createGain();
    over4Env.gain.setValueAtTime(0.0005, now);
    over4Env.gain.linearRampToValueAtTime(0.11 * velScale, now + 0.003);
    over4Env.gain.exponentialRampToValueAtTime(0.0005, now + decaySec * 0.32);
    over4.connect(over4Env);

    const over3 = ctx.createOscillator();
    over3.type = 'sine';
    over3.frequency.setValueAtTime(freq * 2.99, now);
    const over3Env = ctx.createGain();
    over3Env.gain.setValueAtTime(0.0005, now);
    over3Env.gain.linearRampToValueAtTime(0.075 * velScale, now + 0.003);
    over3Env.gain.exponentialRampToValueAtTime(0.0005, now + decaySec * 0.22);
    over3.connect(over3Env);

    // 3. Pitched wooden mallet strike transient (hollow wood knock)
    const knockOsc = ctx.createOscillator();
    knockOsc.type = 'triangle';
    knockOsc.frequency.setValueAtTime(freq * 2.65, now);
    knockOsc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + 0.016);
    const knockEnv = ctx.createGain();
    knockEnv.gain.setValueAtTime(0.2 * velScale, now);
    knockEnv.gain.exponentialRampToValueAtTime(0.0008, now + 0.022);
    knockOsc.connect(knockEnv);

    if (this.noiseBuffer) {
      const malletNoise = ctx.createBufferSource();
      malletNoise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(Math.min(3400, freq * 5.2), now);
      bp.Q.value = 3.2;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.18 * velScale, now);
      nEnv.gain.exponentialRampToValueAtTime(0.0008, now + 0.016);
      malletNoise.connect(bp);
      bp.connect(nEnv);
      nEnv.connect(dryBus);
      malletNoise.start(now);
      malletNoise.stop(now + 0.025);
    }

    // Mix bar voices to dry + subtle warm wooden hall reverb
    const barOut = ctx.createGain();
    barOut.gain.value = 1.0;
    const revAmt = ctx.createGain();
    revAmt.gain.value = 0.42;

    fundEnv.connect(barOut);
    over4Env.connect(barOut);
    over3Env.connect(barOut);
    knockEnv.connect(barOut);

    barOut.connect(dryBus);
    barOut.connect(revAmt);
    revAmt.connect(wetBus);

    const stopTime = now + decaySec + 0.04;
    fundSine.start(now);
    fundTri.start(now);
    over4.start(now);
    over3.start(now);
    knockOsc.start(now);

    fundSine.stop(stopTime);
    fundTri.stop(stopTime);
    over4.stop(now + decaySec * 0.38);
    over3.stop(now + decaySec * 0.28);
    knockOsc.stop(now + 0.03);
  }

  // ==================== MODE_2: HARMONIC COMPOSITION MODE (4-FLAT RELATIVE MODES) ====================

  // Ring 5 (Bottom) — Ambient Drums
  private playAmbientDrum(
    ctx: AudioContext,
    now: number,
    stepIndex: number,
    velocity: number,
    dryBus: GainNode,
    wetBus: GainNode,
  ): void {
    const kind = getAmbientDrumStepKind(stepIndex);
    const velScale = Math.min(1.25, 0.75 + velocity * 0.25);

    if (kind === 'subKick') {
      // Deep warm F-tuned sub-kick
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(43.65, now + 0.075);
      osc.frequency.exponentialRampToValueAtTime(41.2, now + 0.42);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.58 * velScale, now + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0008, now + 0.48);

      // Soft felt mallet thump
      const thump = ctx.createOscillator();
      thump.type = 'triangle';
      thump.frequency.setValueAtTime(240, now);
      thump.frequency.exponentialRampToValueAtTime(75, now + 0.025);
      const thumpEnv = ctx.createGain();
      thumpEnv.gain.setValueAtTime(0.14 * velScale, now);
      thumpEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

      osc.connect(env);
      thump.connect(thumpEnv);
      env.connect(dryBus);
      thumpEnv.connect(dryBus);

      osc.start(now);
      thump.start(now);
      osc.stop(now + 0.52);
      thump.stop(now + 0.04);
      return;
    }

    if (kind === 'brushedSnare') {
      // Brushed / filtered atmospheric snare
      const body = ctx.createOscillator();
      body.type = 'sine';
      body.frequency.setValueAtTime(192, now);
      body.frequency.exponentialRampToValueAtTime(128, now + 0.09);
      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.18 * velScale, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
      body.connect(bodyGain);
      bodyGain.connect(dryBus);
      body.start(now);
      body.stop(now + 0.16);

      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2100, now);
        bp.frequency.exponentialRampToValueAtTime(980, now + 0.24);
        bp.Q.value = 0.9;

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.24 * velScale, now + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);

        const revSend = ctx.createGain();
        revSend.gain.value = 0.72;

        noise.connect(bp);
        bp.connect(env);
        env.connect(dryBus);
        env.connect(revSend);
        revSend.connect(wetBus);

        noise.start(now);
        noise.stop(now + 0.32);
      }
      return;
    }

    if (kind === 'rim') {
      // Crisp atmospheric rim click
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(940, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.025);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1650, now);
      bp.Q.value = 4.2;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.28 * velScale, now);
      env.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);

      const revSend = ctx.createGain();
      revSend.gain.value = 0.55;

      osc.connect(bp);
      bp.connect(env);
      env.connect(dryBus);
      env.connect(revSend);
      revSend.connect(wetBus);

      osc.start(now);
      osc.stop(now + 0.065);
      return;
    }

    // Airy ambient percussion / brushed shaker texture
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(5200, now);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(7600 + (stepIndex % 4) * 450, now);
      bp.Q.value = 1.6;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0008, now);
      env.gain.linearRampToValueAtTime(0.11 * velScale, now + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0006, now + 0.16);

      const revSend = ctx.createGain();
      revSend.gain.value = 0.6;

      noise.connect(hp);
      hp.connect(bp);
      bp.connect(env);
      env.connect(dryBus);
      env.connect(revSend);
      revSend.connect(wetBus);

      noise.start(now);
      noise.stop(now + 0.2);
    }
  }

  // Ring 4 — Warm Analog Sub-Bass (F Aeolian: F2..F3)
  private playAnalogSubBass(
    ctx: AudioContext,
    now: number,
    freq: number,
    velocity: number,
    dryBus: GainNode,
    wetBus: GainNode,
  ): void {
    const velScale = Math.min(1.25, 0.78 + velocity * 0.22);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, now);

    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(freq * 1.0025, now);

    const tri = ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(freq * 0.9975, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.4;
    filter.frequency.setValueAtTime(Math.min(1400, 620 * velocity), now);
    filter.frequency.exponentialRampToValueAtTime(145, now + 0.44);

    const sawMix = ctx.createGain();
    sawMix.gain.value = 0.26;
    const triMix = ctx.createGain();
    triMix.gain.value = 0.22;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.38 * velScale, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.68);

    const revSend = ctx.createGain();
    revSend.gain.value = 0.12;

    saw.connect(sawMix);
    tri.connect(triMix);
    sawMix.connect(filter);
    triMix.connect(filter);
    filter.connect(env);
    sub.connect(env);

    env.connect(dryBus);
    env.connect(revSend);
    revSend.connect(wetBus);

    sub.start(now);
    saw.start(now);
    tri.start(now);
    sub.stop(now + 0.72);
    saw.stop(now + 0.72);
    tri.stop(now + 0.72);
  }

  // Ring 3 — Lush Stereo-Chorused Pad (G Phrygian: G3..G4 diatonic triad voicings)
  private playLushPhrygianPad(
    ctx: AudioContext,
    now: number,
    chordFreqs: [number, number, number],
    velocity: number,
    dryBus: GainNode,
    wetBus: GainNode,
  ): void {
    const velScale = Math.min(1.2, 0.75 + velocity * 0.2);
    const padSum = ctx.createGain();
    padSum.gain.setValueAtTime(0.0008, now);
    padSum.gain.linearRampToValueAtTime(0.16 * velScale, now + 0.22);
    padSum.gain.exponentialRampToValueAtTime(0.0008, now + 1.55);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.linearRampToValueAtTime(1450 * Math.min(1.25, velocity), now + 0.36);
    filter.frequency.exponentialRampToValueAtTime(480, now + 1.48);

    // Subtle stereo chorus spread across the 3 diatonic voicing notes
    const pans = [-0.48, 0.48, 0.0];
    const detunes = [-5.5, 5.5, 2.0];

    chordFreqs.forEach((f, idx) => {
      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.setValueAtTime(f, now);
      oscA.detune.setValueAtTime(detunes[idx], now);

      const oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.setValueAtTime(f, now);
      oscB.detune.setValueAtTime(-detunes[idx], now);

      const voiceGain = ctx.createGain();
      voiceGain.gain.value = idx === 0 ? 0.42 : 0.3;

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = pans[idx];
        oscA.connect(voiceGain);
        oscB.connect(voiceGain);
        voiceGain.connect(panner);
        panner.connect(filter);
      } else {
        oscA.connect(voiceGain);
        oscB.connect(voiceGain);
        voiceGain.connect(filter);
      }

      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + 1.62);
      oscB.stop(now + 1.62);
    });

    const revSend = ctx.createGain();
    revSend.gain.value = 0.85;

    filter.connect(padSum);
    padSum.connect(dryBus);
    padSum.connect(revSend);
    revSend.connect(wetBus);
  }

  // Ring 2 — Expressive Plucked / Analog Lead Synth (Db Lydian: Db4..Db5)
  private playLydianLead(
    ctx: AudioContext,
    now: number,
    freq: number,
    velocity: number,
    dryBus: GainNode,
    wetBus: GainNode,
  ): void {
    const velScale = Math.min(1.25, 0.78 + velocity * 0.25);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, now);
    osc1.detune.setValueAtTime(-4, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq, now);
    osc2.detune.setValueAtTime(4, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3.4;
    filter.frequency.setValueAtTime(Math.min(5200, 2900 * velocity), now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.34);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.21 * velScale, now + 0.009);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.56);

    const revSend = ctx.createGain();
    revSend.gain.value = 0.52;

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(env);
    env.connect(dryBus);
    env.connect(revSend);
    revSend.connect(wetBus);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.6);
    osc2.stop(now + 0.6);
  }

  // Ring 1 (Top) — Theremin / Human Voice Formant Synth (Bb Dorian: Bb4..Bb5)
  private playThereminVoice(
    ctx: AudioContext,
    now: number,
    targetFreq: number,
    stepIndex: number,
    velocity: number,
    dryBus: GainNode,
    wetBus: GainNode,
  ): void {
    const velScale = Math.min(1.2, 0.75 + velocity * 0.22);
    const startFreq = this.lastThereminFreq ?? targetFreq * 0.94;
    this.lastThereminFreq = targetFreq;

    // Harmonic carrier (sawtooth + pure theremin sine) with smooth portamento pitch glide
    const carrierSaw = ctx.createOscillator();
    carrierSaw.type = 'sawtooth';
    carrierSaw.frequency.setValueAtTime(startFreq, now);
    carrierSaw.frequency.exponentialRampToValueAtTime(targetFreq, now + 0.11);

    const carrierSine = ctx.createOscillator();
    carrierSine.type = 'sine';
    carrierSine.frequency.setValueAtTime(startFreq, now);
    carrierSine.frequency.exponentialRampToValueAtTime(targetFreq, now + 0.11);

    // Expressive vocal vibrato LFO (5.6 Hz) fading in gently after portamento
    const vibrato = ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.setValueAtTime(5.6, now);
    const vibGain = ctx.createGain();
    vibGain.gain.setValueAtTime(0.2, now);
    vibGain.gain.linearRampToValueAtTime(targetFreq * 0.012, now + 0.18);
    vibrato.connect(vibGain);
    vibGain.connect(carrierSaw.frequency);
    vibGain.connect(carrierSine.frequency);

    // Parallel 3-band human voice formant filter bank
    const vowel = VOWEL_FORMANTS[stepIndex % VOWEL_FORMANTS.length];
    const formantSum = ctx.createGain();
    formantSum.gain.value = 1.0;

    const formants: Array<{ freq: number; q: number; gain: number }> = [
      { freq: vowel.f1, q: 5.0, gain: 0.95 },
      { freq: vowel.f2, q: 6.2, gain: 0.72 },
      { freq: vowel.f3, q: 7.5, gain: 0.34 },
    ];

    for (const f of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f.freq, now);
      bp.Q.value = f.q;
      const fg = ctx.createGain();
      fg.gain.value = f.gain;
      carrierSaw.connect(bp);
      bp.connect(fg);
      fg.connect(formantSum);
    }

    // Pure theremin sine shimmer blended gently with vocal formants
    const sineBlend = ctx.createGain();
    sineBlend.gain.value = 0.24;
    carrierSine.connect(sineBlend);
    sineBlend.connect(formantSum);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0008, now);
    env.gain.linearRampToValueAtTime(0.2 * velScale, now + 0.085);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.92);

    const revSend = ctx.createGain();
    revSend.gain.value = 0.82;

    formantSum.connect(env);
    env.connect(dryBus);
    env.connect(revSend);
    revSend.connect(wetBus);

    carrierSaw.start(now);
    carrierSine.start(now);
    vibrato.start(now);

    carrierSaw.stop(now + 0.96);
    carrierSine.stop(now + 0.96);
    vibrato.stop(now + 0.96);
  }

  // ==================== 10-SECOND RECORDER & EXPORT ====================

  public startRecording(
    durationSec: number,
    onTick: (remainingSec: number) => void,
    onComplete: (result: RecordingResult | null) => void,
  ): boolean {
    if (this.isRecordingFlag) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.mediaDest) return false;

    this.recordedChunks = [];
    this.activeOnComplete = onComplete;

    let mimeType = 'audio/webm';
    if (typeof MediaRecorder !== 'undefined') {
      if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
        mimeType = 'audio/webm;codecs=opus';
      } else if (MediaRecorder.isTypeSupported('audio/webm')) {
        mimeType = 'audio/webm';
      } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
        mimeType = 'audio/mp4';
      } else {
        mimeType = '';
      }
    }

    try {
      const recorder = mimeType
        ? new MediaRecorder(this.mediaDest.stream, { mimeType })
        : new MediaRecorder(this.mediaDest.stream);

      this.mediaRecorder = recorder;
      this.isRecordingFlag = true;
      this.recordStartMs = performance.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.recordedChunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        this.cleanupRecordTimer();
        this.isRecordingFlag = false;
        const elapsed = Math.min(durationSec, (performance.now() - this.recordStartMs) / 1000);
        const rawBlob = new Blob(this.recordedChunks, {
          type: recorder.mimeType || 'audio/webm',
        });
        this.recordedChunks = [];
        this.mediaRecorder = null;

        const cb = this.activeOnComplete;
        this.activeOnComplete = null;
        if (!cb) return;

        if (rawBlob.size === 0) {
          cb(null);
          return;
        }

        try {
          const arrayBuf = await rawBlob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
          const wavBlob = encodeAudioBufferToWav(decoded);
          const url = URL.createObjectURL(wavBlob);
          cb({
            url,
            filename: `doner-1-loop-${Date.now().toString().slice(-5)}.wav`,
            durationSec: Math.max(0.2, decoded.duration),
            mimeType: 'audio/wav',
          });
        } catch {
          const ext = rawBlob.type.includes('mp4') ? 'm4a' : 'webm';
          const url = URL.createObjectURL(rawBlob);
          cb({
            url,
            filename: `doner-1-loop-${Date.now().toString().slice(-5)}.${ext}`,
            durationSec: Math.max(0.2, elapsed),
            mimeType: rawBlob.type || 'audio/webm',
          });
        }
      };

      recorder.start(100);
      onTick(durationSec);

      this.recordIntervalId = window.setInterval(() => {
        const elapsedSec = (performance.now() - this.recordStartMs) / 1000;
        const remaining = Math.max(0, durationSec - elapsedSec);
        onTick(remaining);
        if (remaining <= 0) {
          this.stopRecording();
        }
      }, 50);

      return true;
    } catch {
      this.isRecordingFlag = false;
      this.cleanupRecordTimer();
      return false;
    }
  }

  public stopRecording(): void {
    this.cleanupRecordTimer();
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        this.isRecordingFlag = false;
      }
    } else {
      this.isRecordingFlag = false;
    }
  }

  private cleanupRecordTimer(): void {
    if (this.recordIntervalId !== null) {
      window.clearInterval(this.recordIntervalId);
      this.recordIntervalId = null;
    }
  }
}

export const synthEngine = new DonerSynthEngine();
