/** Motores de narração do app (D01, D02, D09). */
export type EngineKind = 'kokoro' | 'pocket' | 'webspeech';
export type NeuralKind = Exclude<EngineKind, 'webspeech'>;

export const ENGINE_KINDS: readonly EngineKind[] = ['kokoro', 'pocket', 'webspeech'];

export const isEngineKind = (x: unknown): x is EngineKind => typeof x === 'string' && (ENGINE_KINDS as string[]).includes(x);
