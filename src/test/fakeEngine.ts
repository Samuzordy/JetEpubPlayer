// Motor de narração simulado para testes de integração (sem áudio real).
import type { EngineCapabilities, SpeakHandlers, SpeakOptions, SpeechEngine, StartInfo, Voice } from '../lib/speech/SpeechEngine';

type Spoken = { text: string; options: SpeakOptions; handlers: SpeakHandlers; startAt: number };

/** `media=true` imita os motores neurais (pausa exata, posição dentro do áudio, busca); `false`, a Web Speech. */
export class FakeEngine implements SpeechEngine {
  capabilities?: EngineCapabilities;
  spoken: Spoken[] = [];
  active = false;
  position = 0;

  constructor(media: boolean) {
    if (media) this.capabilities = { exactPause: true, liveRate: true, liveVolume: true, seekWithinSegment: true };
  }
  isAvailable() { return true; }
  getVoices(): Voice[] { return []; }
  onVoicesChanged() { return () => {}; }
  speak(text: string, options: SpeakOptions, handlers: SpeakHandlers, startAt = 0) {
    this.spoken.push({ text, options: { ...options }, handlers, startAt });
    this.active = false;
    this.position = startAt;
  }
  cancel() { this.active = false; }
  get last() { return this.spoken[this.spoken.length - 1]!; }
  start(info?: StartInfo) { this.last.handlers.onStart?.(info); this.active = true; }
  end() { this.active = false; this.last.handlers.onEnd?.(); }
  pause() { return this.active; }
  resume() {}
  getPosition() { return this.active ? this.position : undefined; }
  seekTo(s: number) { if (!this.active) return false; this.position = s; return true; }
}
