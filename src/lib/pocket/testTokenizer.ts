// Só para testes: o tokenizador SentencePiece do Pocket TTS (Kyutai) não é versionado no repositório (Etapa 5).
// `npm run fixtures:fetch` o baixa para .local/fixtures/ (revisão fixa, SHA-256 conferido); o CI sempre baixa, e lá a
// ausência faz os testes falharem em vez de serem pulados.
import { existsSync, readFileSync } from 'node:fs';
import { SentencePiece } from './sentencepiece';

const PATH = new URL('../../../.local/fixtures/pocket-pt-tokenizer.model', import.meta.url);

export const tokenizerBytes: Uint8Array | null = existsSync(PATH) ? new Uint8Array(readFileSync(PATH)) : null;
export const tokenizer: SentencePiece | null = tokenizerBytes ? new SentencePiece(tokenizerBytes) : null;
/** Pular os testes que dependem do tokenizador (só fora do CI, com aviso). */
export const skipWithoutTokenizer = !tokenizer && !process.env.CI;

if (skipWithoutTokenizer) console.warn('Tokenizador do Pocket TTS ausente: rode "npm run fixtures:fetch" (o CI roda).');
