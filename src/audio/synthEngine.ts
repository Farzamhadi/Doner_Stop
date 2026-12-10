import { AudioMode, getPentatonicFrequency } from '../engine/sequencerMath';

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
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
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

class DonerSynthEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private analyser: AnalyserNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private levelBuffer = new Uint8Array(32);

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
      compressor.threshold.value = -10;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.85;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;

      const mediaDest = ctx.createMediaStreamDestination();

      // Procedural short warm studio room reverb
      const reverb = ctx.createConvolver();
      reverb.buffer = this.createStudioImpulse(ctx, 1.35, 2.8);
      const reverbSend = ctx.createGain();
      reverbSend.gain.value = 0.24;

      reverbSend.connect(reverb);
      reverb.connect(compressor);
      compressor.connect(masterGain);
      masterGain.connect(analyser);
      analyser.connect(ctx.destination);
      masterGain.connect(mediaDest);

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

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.0;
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
        data[i] = (Math.random() * 2 - 1) * env * 0.6;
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
  public playMechanicalClick(pitch = 950, gainLevel = 0.06): void {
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
   * and normalized velocity (0.45 .. 2.0 derived from spin speed).
   */
  public triggerVoice(
    ringIndex: number,
    stepIndex: number,
    mode: AudioMode,
    velocity = 1.0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor || !this.reverbSend) return;

    const now = ctx.currentTime;
    const v = Math.max(0.45, Math.min(1.85, velocity));

    if (mode === 1) {
      switch (ringIndex) {
        case 0:
          this.playHiHat(ctx, now, v);
          break;
        case 1:
          this.playSnare(ctx, now, stepIndex, v);
          break;
        case 2:
          this.playAcidStab(ctx, now, stepIndex, v);
          break;
        case 3:
          this.playSubBassPluck(ctx, now, stepIndex, v);
          break;
        case 4:
        default:
          this.playKick(ctx, now, v);
          break;
      }
    } else {
      const freq = getPentatonicFrequency(ringIndex, stepIndex);
      switch (ringIndex) {
        case 0:
          this.playBellMarimba(ctx, now, freq, v);
          break;
        case 1:
          this.playPluckedSynth(ctx, now, freq, v);
          break;
        case 2:
          this.playElectricKeys(ctx, now, freq, v);
          break;
        case 3:
          this.playResonantPadCello(ctx, now, freq, v);
          break;
        case 4:
        default:
          this.playDeepBass(ctx, now, freq, v);
          break;
      }
    }
  }

  // ==================== MODE 1: DRUM MACHINE & GROOVEBOX ====================

  private playHiHat(ctx: AudioContext, now: number, velocity: number): void {
    const isOpen = velocity > 1.28;
    const duration = isOpen ? 0.24 : 0.06;

    const masterHat = ctx.createGain();
    masterHat.gain.setValueAtTime(0.24 * Math.min(1.2, velocity), now);
    masterHat.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(7400, now);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(10200, now);
    bp.Q.value = 1.4;

    // 6-oscillator 808-style metallic cluster
    const ratios = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
    for (const freq of ratios) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq * 1.45, now);
      osc.connect(bp);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    }

    // Crisp filtered noise layer
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0.55;
      noise.connect(noiseGain);
      noiseGain.connect(bp);
      noise.start(now);
      noise.stop(now + duration + 0.01);
    }

    bp.connect(hp);
    hp.connect(masterHat);
    masterHat.connect(this.compressor!);
    masterHat.connect(this.reverbSend!);
  }

  private playSnare(ctx: AudioContext, now: number, stepIndex: number, velocity: number): void {
    const isRimAccent = stepIndex % 4 === 3;
    const gainScale = Math.min(1.25, 0.75 + velocity * 0.25);

    // Body tone
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(isRimAccent ? 380 : 215, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(isRimAccent ? 195 : 118, now + 0.065);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.38 * gainScale, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + (isRimAccent ? 0.075 : 0.14));

    bodyOsc.connect(bodyGain);
    bodyGain.connect(this.compressor!);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.16);

    // Snare wires noise snap
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(isRimAccent ? 2400 : 1450, now);

      const snapGain = ctx.createGain();
      snapGain.gain.setValueAtTime((isRimAccent ? 0.24 : 0.36) * gainScale, now);
      snapGain.gain.exponentialRampToValueAtTime(0.001, now + (isRimAccent ? 0.06 : 0.17));

      noise.connect(hp);
      hp.connect(snapGain);
      snapGain.connect(this.compressor!);
      snapGain.connect(this.reverbSend!);
      noise.start(now);
      noise.stop(now + 0.2);
    }
  }

  private playAcidStab(ctx: AudioContext, now: number, stepIndex: number, velocity: number): void {
    const acidNotes = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66];
    const freq = acidNotes[(stepIndex * 3) % acidNotes.length];

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, now);

    // FM bite
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2.0, now);
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(freq * 0.85, now);
    modGain.gain.exponentialRampToValueAtTime(2, now + 0.11);
    mod.connect(modGain);
    modGain.connect(osc.frequency);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(7.2, now);
    const peakCutoff = Math.min(5400, 2400 * velocity);
    filter.frequency.setValueAtTime(peakCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.18);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.24, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.23);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.compressor!);
    env.connect(this.reverbSend!);

    osc.start(now);
    mod.start(now);
    osc.stop(now + 0.25);
    mod.stop(now + 0.25);
  }

  private playSubBassPluck(
    ctx: AudioContext,
    now: number,
    stepIndex: number,
    velocity: number,
  ): void {
    const bassNotes = [73.42, 87.31, 98.0, 110.0, 130.81];
    const freq = bassNotes[stepIndex % bassNotes.length];

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.01, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.03);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(860 * Math.min(1.5, velocity), now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.22);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.36, now + 0.007);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(env);
    env.connect(this.compressor!);

    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.3);
    sub.stop(now + 0.3);
  }

  private playKick(ctx: AudioContext, now: number, velocity: number): void {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(158, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.32);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.68 * Math.min(1.15, velocity), now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    // Punchy 909 beater click
    const click = ctx.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1600, now);
    click.frequency.exponentialRampToValueAtTime(180, now + 0.015);
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.22, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);

    osc.connect(env);
    click.connect(clickGain);
    clickGain.connect(this.compressor!);
    env.connect(this.compressor!);

    osc.start(now);
    click.start(now);
    osc.stop(now + 0.4);
    click.stop(now + 0.022);
  }

  // ==================== MODE 2: D MINOR PENTATONIC ENGINE ====================

  private playBellMarimba(
    ctx: AudioContext,
    now: number,
    freq: number,
    velocity: number,
  ): void {
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, now);

    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2.756, now);

    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(freq * 1.15 * Math.min(1.4, velocity), now);
    modGain.gain.exponentialRampToValueAtTime(1.5, now + 0.14);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.22, now + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(env);
    env.connect(this.compressor!);
    env.connect(this.reverbSend!);

    carrier.start(now);
    mod.start(now);
    carrier.stop(now + 0.68);
    mod.stop(now + 0.68);
  }

  private playPluckedSynth(
    ctx: AudioContext,
    now: number,
    freq: number,
    velocity: number,
  ): void {
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(freq * 1.004, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3.5;
    filter.frequency.setValueAtTime(Math.min(4800, 2600 * velocity), now);
    filter.frequency.exponentialRampToValueAtTime(380, now + 0.24);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.2, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.42);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(env);
    env.connect(this.compressor!);
    env.connect(this.reverbSend!);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.45);
    osc2.stop(now + 0.45);
  }

  private playElectricKeys(
    ctx: AudioContext,
    now: number,
    freq: number,
    velocity: number,
  ): void {
    const fund = ctx.createOscillator();
    fund.type = 'sine';
    fund.frequency.setValueAtTime(freq, now);

    const tine = ctx.createOscillator();
    tine.type = 'triangle';
    tine.frequency.setValueAtTime(freq * 2.0, now);

    const tineGain = ctx.createGain();
    tineGain.gain.setValueAtTime(0.11 * Math.min(1.4, velocity), now);
    tineGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.24, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);

    fund.connect(env);
    tine.connect(tineGain);
    tineGain.connect(env);
    env.connect(this.compressor!);
    env.connect(this.reverbSend!);

    fund.start(now);
    tine.start(now);
    fund.stop(now + 0.75);
    tine.stop(now + 0.75);
  }

  private playResonantPadCello(
    ctx: AudioContext,
    now: number,
    freq: number,
    velocity: number,
  ): void {
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq * 0.996, now);

    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.setValueAtTime(freq * 1.004, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 4.2;
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.linearRampToValueAtTime(1050 * Math.min(1.35, velocity), now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.82);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.16, now + 0.075);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.88);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(env);
    env.connect(this.compressor!);
    env.connect(this.reverbSend!);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + 0.92);
    oscB.stop(now + 0.92);
  }

  private playDeepBass(ctx: AudioContext, now: number, freq: number, velocity: number): void {
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, now);

    const over = ctx.createOscillator();
    over.type = 'sawtooth';
    over.frequency.setValueAtTime(freq, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.0;
    filter.frequency.setValueAtTime(360 * Math.min(1.4, velocity), now);
    filter.frequency.exponentialRampToValueAtTime(110, now + 0.36);

    const overGain = ctx.createGain();
    overGain.gain.value = 0.25;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.38, now + 0.014);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    sub.connect(env);
    over.connect(overGain);
    overGain.connect(filter);
    filter.connect(env);
    env.connect(this.compressor!);

    sub.start(now);
    over.start(now);
    sub.stop(now + 0.55);
    over.stop(now + 0.55);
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

        // Attempt clean WAV transcode for universal studio compatibility; fall back to WebM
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
