import { PilotChatterMessage, PilotChatterType, PlayerId } from './types';

interface PlayerAudioNodes {
  varioOsc: OscillatorNode;
  varioModOsc: OscillatorNode | null;
  varioModGain: GainNode | null;
  varioGain: GainNode;
  motorOsc: OscillatorNode;
  motorGain: GainNode;
  beepTimer: number;
}

export class SoarAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windNoiseGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private players: Partial<Record<PlayerId, PlayerAudioNodes>> = {};
  private muted = false;
  private paused = true;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncMasterGain();
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.syncMasterGain();
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted || this.paused ? 0 : 0.35;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
  }

  public ensureStarted(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0;
        this.masterGain.connect(this.ctx.destination);

        // Shared subtle wind rush noise
        const bufferSize = this.ctx.sampleRate * 2;
        const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        let b0 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.96 * b0 + white * 0.04;
          data[i] = b0 * 2.5;
        }
        const noiseSrc = this.ctx.createBufferSource();
        noiseSrc.buffer = noiseBuffer;
        noiseSrc.loop = true;

        this.windFilter = this.ctx.createBiquadFilter();
        this.windFilter.type = 'bandpass';
        this.windFilter.frequency.value = 340;
        this.windFilter.Q.value = 0.8;

        this.windNoiseGain = this.ctx.createGain();
        this.windNoiseGain.gain.value = 0.01;

        noiseSrc.connect(this.windFilter);
        this.windFilter.connect(this.windNoiseGain);
        this.windNoiseGain.connect(this.masterGain);
        noiseSrc.start();

        this.players[1] = this.createPlayerNodes(1);
        this.players[2] = this.createPlayerNodes(2);
      } catch {
        this.ctx = null;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.syncMasterGain();
  }

  private createPlayerNodes(playerId: PlayerId): PlayerAudioNodes {
    const ctx = this.ctx!;
    const master = this.masterGain!;

    const varioOsc = ctx.createOscillator();
    const varioGain = ctx.createGain();
    varioGain.gain.value = 0;

    let varioModOsc: OscillatorNode | null = null;
    let varioModGain: GainNode | null = null;

    if (playerId === 1) {
      // P1: pure sine-wave variometer
      varioOsc.type = 'sine';
      varioOsc.frequency.value = 520;
    } else {
      // P2: distinct two-tone warble (triangle + FM warble)
      varioOsc.type = 'triangle';
      varioOsc.frequency.value = 660;
      varioModOsc = ctx.createOscillator();
      varioModOsc.type = 'square';
      varioModOsc.frequency.value = 9.5;
      varioModGain = ctx.createGain();
      varioModGain.gain.value = 48;
      varioModOsc.connect(varioModGain);
      varioModGain.connect(varioOsc.frequency);
      varioModOsc.start();
    }

    varioOsc.connect(varioGain);
    varioGain.connect(master);
    varioOsc.start();

    // Electric brushless motor hum
    const motorOsc = ctx.createOscillator();
    motorOsc.type = 'sawtooth';
    motorOsc.frequency.value = 110;
    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 380;
    const motorGain = ctx.createGain();
    motorGain.gain.value = 0;
    motorOsc.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(master);
    motorOsc.start();

    return {
      varioOsc,
      varioModOsc,
      varioModGain,
      varioGain,
      motorOsc,
      motorGain,
      beepTimer: 0,
    };
  }

  public update(
    dt: number,
    activePlayers: 1 | 2,
    p1State: { climbMs: number; airspeedMs: number; throttle: number; crashed: boolean },
    p2State?: { climbMs: number; airspeedMs: number; throttle: number; crashed: boolean }
  ): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    // Wind rush based on P1/max airspeed
    const maxSpeed = Math.max(p1State.airspeedMs, p2State?.airspeedMs ?? 0);
    if (this.windNoiseGain && this.windFilter) {
      const windVol = Math.min(0.14, Math.max(0.01, (maxSpeed - 6) * 0.005));
      this.windNoiseGain.gain.setTargetAtTime(windVol, now, 0.08);
      this.windFilter.frequency.setTargetAtTime(240 + maxSpeed * 22, now, 0.08);
    }

    this.updatePlayerAudio(1, dt, p1State, activePlayers === 2 ? 0.65 : 1.0);
    if (activePlayers === 2 && p2State) {
      this.updatePlayerAudio(2, dt, p2State, 0.65);
    } else if (this.players[2]) {
      this.players[2].varioGain.gain.setTargetAtTime(0, now, 0.05);
      this.players[2].motorGain.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  private updatePlayerAudio(
    playerId: PlayerId,
    dt: number,
    state: { climbMs: number; airspeedMs: number; throttle: number; crashed: boolean },
    mixScale: number
  ): void {
    const nodes = this.players[playerId];
    if (!nodes || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (state.crashed) {
      nodes.varioGain.gain.setTargetAtTime(0, now, 0.03);
      nodes.motorGain.gain.setTargetAtTime(0, now, 0.03);
      return;
    }

    // Motor hum
    if (state.throttle > 0.03) {
      const freq = (playerId === 1 ? 115 : 132) + state.throttle * 195;
      nodes.motorOsc.frequency.setTargetAtTime(freq, now, 0.05);
      nodes.motorGain.gain.setTargetAtTime(0.045 * state.throttle * mixScale, now, 0.05);
    } else {
      nodes.motorGain.gain.setTargetAtTime(0, now, 0.05);
    }

    // Variometer tone
    const climb = state.climbMs;
    if (climb > 0.3) {
      // Rising pulsed beeps in lift
      const rateHz = Math.min(7.5, 1.5 + climb * 1.1);
      nodes.beepTimer = (nodes.beepTimer + dt * rateHz) % 1;
      const beepOn = nodes.beepTimer < 0.48;
      const baseFreq = playerId === 1 ? 540 : 620;
      const freq = Math.min(1380, baseFreq + climb * 145);
      nodes.varioOsc.frequency.setTargetAtTime(freq, now, 0.02);
      nodes.varioGain.gain.setTargetAtTime(beepOn ? 0.065 * mixScale : 0, now, 0.015);
    } else if (climb < -0.85) {
      // Falling low continuous sink tone
      const baseFreq = playerId === 1 ? 290 : 330;
      const freq = Math.max(150, baseFreq + climb * 26);
      nodes.varioOsc.frequency.setTargetAtTime(freq, now, 0.04);
      nodes.varioGain.gain.setTargetAtTime(0.042 * mixScale, now, 0.05);
    } else {
      nodes.varioGain.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  public playImpactCrunch(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const dur = 0.24;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const env = Math.exp(-i / (data.length * 0.28));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  public playStampChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = this.ctx!.createGain();
      const start = now + i * 0.065;
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.12, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  }

  public playBlasterPew(isEnemy = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = isEnemy ? 'sawtooth' : 'triangle';
    const startFreq = isEnemy ? 640 : 880;
    const endFreq = isEnemy ? 210 : 290;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.085);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isEnemy ? 0.06 : 0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playHitPop(isTakedown: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = isTakedown ? 'square' : 'sine';
    osc.frequency.setValueAtTime(isTakedown ? 420 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(isTakedown ? 110 : 520, now + (isTakedown ? 0.22 : 0.07));

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isTakedown ? 0.18 : 0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isTakedown ? 0.24 : 0.08));

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isTakedown ? 0.25 : 0.09));
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
