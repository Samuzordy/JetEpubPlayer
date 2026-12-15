// Implementação do SpeechEngine sobre a Web Speech API do navegador.
import type { SpeakHandlers, SpeakOptions, SpeechEngine, Voice } from './SpeechEngine';

export class WebSpeechEngine implements SpeechEngine {
  // Mantém referência ao utterance atual: no Chrome, utterances coletados pelo GC
  // podem deixar de disparar `onend`.
  private current: SpeechSynthesisUtterance | null = null;

  private get synth(): SpeechSynthesis | undefined {
    return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined;
  }

  isAvailable(): boolean {
    return !!this.synth && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  private rawVoices(): SpeechSynthesisVoice[] {
    return this.synth?.getVoices() ?? [];
  }

  getVoices(): Voice[] {
    return this.rawVoices().map((v) => ({
      id: v.voiceURI,
      name: v.name,
      lang: v.lang,
      isDefault: v.default,
      localService: v.localService,
    }));
  }

  onVoicesChanged(callback: () => void): () => void {
    const synth = this.synth;
    if (!synth) return () => {};
    synth.addEventListener('voiceschanged', callback);
    // Alguns navegadores (ex.: Safari iOS) nem sempre disparam `voiceschanged`: consulta algumas vezes.
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      callback();
      if (tries >= 10 || synth.getVoices().length > 0) clearInterval(timer);
    }, 300);
    return () => {
      synth.removeEventListener('voiceschanged', callback);
      clearInterval(timer);
    };
  }

  speak(text: string, options: SpeakOptions, handlers: SpeakHandlers): void {
    const synth = this.synth;
    if (!synth) {
      handlers.onError?.('unavailable');
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    const voice = options.voiceId ? this.rawVoices().find((v) => v.voiceURI === options.voiceId) : undefined;
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? options.lang ?? '';
    u.rate = options.rate;
    u.volume = options.volume;
    u.onstart = () => handlers.onStart?.();
    u.onend = () => {
      if (this.current === u) this.current = null;
      handlers.onEnd?.();
    };
    u.onerror = (e) => {
      if (this.current === u) this.current = null;
      handlers.onError?.(e.error);
    };
    this.current = u;
    // Chrome pode ficar "travado" em pausa; resume() é inofensivo se não estiver.
    if (synth.paused) synth.resume();
    synth.speak(u);
  }

  cancel(): void {
    this.current = null;
    this.synth?.cancel();
  }
}
