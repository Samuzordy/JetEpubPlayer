// Abstração do motor de síntese: a interface do app não conhece a Web Speech API diretamente.

export type Voice = {
  id: string; // voiceURI
  name: string;
  lang: string;
  isDefault: boolean;
  localService: boolean;
};

export type SpeakOptions = {
  voiceId?: string;
  lang?: string;
  rate: number; // 0.1–10 (usaremos 0.75–2)
  volume: number; // 0–1
};

export type StartInfo = {
  /** Duração do áudio do trecho em segundos "a 1x", quando o motor a conhece (Kokoro). */
  duration?: number;
};

export type SpeakHandlers = {
  onStart?: (info?: StartInfo) => void;
  onEnd?: () => void;
  onError?: (error: string) => void;
  /** O sistema pausou o áudio sem pedido do app (ligação, outro app, fone desconectado). */
  onInterrupt?: () => void;
};

/** O que o motor sabe fazer de verdade; a interface só oferece o que existe. */
export type EngineCapabilities = {
  /** Pausa e retoma no ponto exato do áudio. */
  exactPause: boolean;
  /** Velocidade aplicada ao áudio que já está tocando. */
  liveRate: boolean;
  /** Volume aplicado ao áudio que já está tocando. */
  liveVolume: boolean;
  /** Informa a posição dentro do trecho e permite buscar por tempo. */
  seekWithinSegment: boolean;
};

export const NO_CAPABILITIES: EngineCapabilities = {
  exactPause: false,
  liveRate: false,
  liveVolume: false,
  seekWithinSegment: false,
};

export interface SpeechEngine {
  readonly capabilities?: EngineCapabilities;
  isAvailable(): boolean;
  getVoices(): Voice[];
  /** Registra callback para mudanças na lista de vozes; retorna função de cancelamento. */
  onVoicesChanged(callback: () => void): () => void;
  /**
   * Fala um único trecho. Deve ser chamado (a 1ª vez) dentro de um gesto do usuário.
   * `startAt`: segundos (a 1x) a partir do início do trecho; ignorado por motores sem `seekWithinSegment`.
   */
  speak(text: string, options: SpeakOptions, handlers: SpeakHandlers, startAt?: number): void;
  /** Opcional: prepara os próximos trechos (em ordem). O motor decide quantos de fato gerar. */
  prefetch?(upcoming: string[], options: SpeakOptions): void;
  /** Interrompe a fala atual e descarta qualquer fila pendente. */
  cancel(): void;
  /** Pausa no ponto exato; retorna false se não havia áudio tocando. */
  pause?(): boolean;
  resume?(): void;
  setRate?(rate: number): void;
  setVolume?(volume: number): void;
  /** Posição (segundos a 1x) dentro do trecho atual, se houver áudio ativo. */
  getPosition?(): number | undefined;
  /** Busca dentro do trecho ativo; retorna false se não for possível. */
  seekTo?(seconds: number): boolean;
  /** Libera o áudio pré-gerado (troca de livro). */
  releaseBuffer?(): void;
}

/** Erros que a Web Speech emite quando NÓS cancelamos; não são falhas reais. */
export const CANCELLATION_ERRORS = new Set(['interrupted', 'canceled']);

/** Escolhe a voz: preferida (se existir) → idioma do livro → pt-BR → pt → padrão → primeira. */
export function pickVoice(voices: Voice[], preferredId?: string, bookLang?: string): Voice | undefined {
  if (preferredId) {
    const preferred = voices.find((v) => v.id === preferredId);
    if (preferred) return preferred;
  }
  const norm = (l: string) => l.toLowerCase().replace('_', '-');
  const byPrefix = (prefix: string) => voices.find((v) => norm(v.lang).startsWith(norm(prefix)));
  const candidates = [bookLang, bookLang?.split('-')[0], 'pt-BR', 'pt'].filter((x): x is string => !!x);
  for (const lang of candidates) {
    const v = byPrefix(lang);
    if (v) return v;
  }
  return voices.find((v) => v.isDefault) ?? voices[0];
}
