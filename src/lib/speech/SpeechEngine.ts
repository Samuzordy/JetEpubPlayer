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

export type SpeakHandlers = {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: string) => void;
};

export interface SpeechEngine {
  isAvailable(): boolean;
  getVoices(): Voice[];
  /** Registra callback para mudanças na lista de vozes; retorna função de cancelamento. */
  onVoicesChanged(callback: () => void): () => void;
  /** Fala um único trecho. Deve ser chamado (a 1ª vez) dentro de um gesto do usuário. */
  speak(text: string, options: SpeakOptions, handlers: SpeakHandlers): void;
  /** Opcional: prepara antecipadamente um trecho que provavelmente será falado a seguir. */
  prefetch?(text: string, options: SpeakOptions): void;
  /** Interrompe a fala atual e descarta qualquer fila do navegador. */
  cancel(): void;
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
