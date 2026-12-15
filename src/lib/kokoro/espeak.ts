// Carrega o espeak-ng (build Emscripten do projeto Echogarden, GPL-3.0) e expõe uma função texto → IPA pt-BR.
// No navegador, os dados (espeak-ng.data) são baixados pelo worker e entregues via getPreloadedPackage:
// o pre.js do pacote sobrescreve locateFile e sempre procuraria o arquivo ao lado do JS (sem o hash do Vite).
import { ESPEAK_LANGUAGE } from './config';
import type { EspeakIpa } from './phonemize';

type EspeakWorker = {
  set_voice(name: string): number;
  synthesize_ipa(text: string): { code: number; ipa: string };
};
type EspeakModule = { eSpeakNGWorker: new () => EspeakWorker };
type EspeakFactory = (options?: { getPreloadedPackage?: (name: string, size: number) => ArrayBuffer }) => Promise<EspeakModule>;

export async function loadEspeak(data?: ArrayBuffer): Promise<EspeakIpa> {
  const { default: factory } = (await import('@echogarden/espeak-ng-emscripten')) as unknown as { default: EspeakFactory };
  const module = await factory(
    data ? { getPreloadedPackage: () => data } : undefined,
  );
  const worker = new module.eSpeakNGWorker();
  if (worker.set_voice(ESPEAK_LANGUAGE) !== 0) {
    throw new Error(`espeak-ng: idioma ${ESPEAK_LANGUAGE} indisponível`);
  }
  return (text: string) => {
    const { code, ipa } = worker.synthesize_ipa(text);
    if (code !== 0) throw new Error(`espeak-ng falhou (código ${code})`);
    return ipa;
  };
}
