// Reprodução de PCM (Float32) via Web Audio, com volume por GainNode.
import type { AudioOutput } from './KokoroEngine';

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

export class WebAudioOutput implements AudioOutput {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;

  unlock(): void {
    if (!this.ctx) {
      // Safari 17+: categoria "playback" toca mesmo com a chave de silêncio do iPhone ativada.
      const nav = navigator as AudioSessionNavigator;
      if (nav.audioSession) {
        try {
          nav.audioSession.type = 'playback';
        } catch {
          // não suportado: segue com o padrão do sistema
        }
      }
      this.ctx = new AudioContext();
      this.gain = this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  play(samples: Float32Array, sampleRate: number, volume: number, onEnded: () => void): void {
    this.unlock();
    this.stop();
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    this.gain!.gain.value = Math.min(1, Math.max(0, volume));
    source.connect(this.gain!);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      onEnded();
    };
    this.source = source;
    source.start();
  }

  stop(): void {
    const source = this.source;
    this.source = null;
    if (!source) return;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // já parado
    }
    source.disconnect();
  }
}
