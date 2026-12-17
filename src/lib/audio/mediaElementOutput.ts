// Reprodução do áudio gerado pelo Kokoro num único elemento <audio> (WAV em memória, via object URL).
// Por que <audio> e não Web Audio (etapa 1.1):
// - pausa/retomada no ponto exato e busca por tempo (currentTime);
// - velocidade com o tom preservado (playbackRate + preservesPitch), sem gerar o áudio de novo;
// - integra com a Media Session (controles na tela bloqueada/central de mídia) e é o caminho com mais chance
//   de continuar tocando em segundo plano no iOS;
// - um único elemento: depois do primeiro play() num gesto do usuário, o iOS permite trocar a fonte e tocar
//   os trechos seguintes sem novo gesto.
import { wavBlob } from '../audio/wav';
import type { AudioOutput, PlayRequest } from '../neural/NeuralEngine';

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };
type PitchAudio = HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean };

/** 0,1 s de silêncio: usado só para "desbloquear" o elemento no gesto do usuário (iOS). */
let silentUrl: string | null = null;
const silentWavUrl = () => (silentUrl ??= URL.createObjectURL(wavBlob(new Float32Array(2400), 24_000)));

export class MediaElementOutput implements AudioOutput {
  private el: PitchAudio | null = null;
  private url: string | null = null;
  private token = 0;
  private unlocked = false;
  private expectingPause = false;
  private onError: ((error: string) => void) | null = null;
  private volumeSupport: boolean | null = null;

  private ensure(): PitchAudio {
    if (this.el) return this.el;
    const el = new Audio() as PitchAudio;
    el.preload = 'auto';
    el.preservesPitch = true;
    el.webkitPreservesPitch = true;
    this.el = el;
    return el;
  }

  unlock(): void {
    const nav = navigator as AudioSessionNavigator;
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback'; // Safari 17+: toca mesmo com a chave de silêncio do iPhone
      } catch {
        // não suportado: segue com o padrão do sistema
      }
    }
    const el = this.ensure();
    if (this.unlocked) return;
    this.unlocked = true;
    if (el.src) return;
    const t = ++this.token;
    el.src = silentWavUrl();
    el.play().then(
      () => {
        if (this.token === t) {
          this.expectingPause = true;
          el.pause();
        }
      },
      () => {
        if (this.token === t) this.unlocked = false; // tenta de novo no próximo gesto
      },
    );
  }

  play(req: PlayRequest): void {
    const el = this.ensure();
    this.stop();
    const t = ++this.token;
    this.url = URL.createObjectURL(req.wav);
    this.onError = req.onError;
    el.onended = () => {
      if (t === this.token) req.onEnded();
    };
    el.onerror = () => {
      if (t === this.token) req.onError('media-error');
    };
    el.onpause = () => {
      // Pausa que não pedimos e que não é o fim do áudio = interrupção do sistema (ligação, outro app…).
      if (t !== this.token || el.ended) return;
      if (this.expectingPause) {
        this.expectingPause = false;
        return;
      }
      req.onInterrupt();
    };
    el.src = this.url;
    el.defaultPlaybackRate = req.rate; // o Safari volta playbackRate para o default ao trocar a fonte
    el.playbackRate = req.rate;
    el.volume = req.volume;
    if (req.startAt > 0) {
      // Com readyState HAVE_NOTHING, currentTime vira a posição inicial aplicada ao carregar (spec HTML).
      el.currentTime = req.startAt;
      el.addEventListener(
        'loadedmetadata',
        () => {
          if (t === this.token && Math.abs(el.currentTime - req.startAt) > 0.25) el.currentTime = req.startAt;
        },
        { once: true },
      );
    }
    this.resume();
  }

  pause(): void {
    const el = this.el;
    if (!el || el.paused) return;
    this.expectingPause = true;
    el.pause();
  }

  resume(): void {
    const el = this.el;
    if (!el) return;
    const t = this.token;
    this.expectingPause = false;
    el.play().catch((err: unknown) => {
      if (t !== this.token) return;
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'AbortError') return; // fonte trocada durante o play(): esperado
      this.onError?.(name === 'NotAllowedError' ? 'not-allowed' : 'play-failed');
    });
  }

  stop(): void {
    this.token += 1;
    const el = this.el;
    if (el) {
      el.onended = el.onerror = el.onpause = null;
      if (!el.paused) el.pause();
      el.removeAttribute('src');
      el.load();
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.onError = null;
  }

  setRate(rate: number): void {
    if (!this.el) return;
    this.el.defaultPlaybackRate = rate;
    this.el.playbackRate = rate;
  }

  setVolume(volume: number): void {
    if (this.el) this.el.volume = volume;
  }

  currentTime(): number {
    return this.el?.currentTime ?? 0;
  }

  seek(seconds: number): void {
    if (this.el) this.el.currentTime = seconds;
  }

  /** No iOS, `volume` de elementos de mídia é somente leitura (sempre 1): o volume é o do aparelho. */
  volumeControllable(): boolean {
    if (this.volumeSupport === null) {
      const probe = new Audio();
      probe.volume = 0.5;
      this.volumeSupport = probe.volume === 0.5;
    }
    return this.volumeSupport;
  }
}
