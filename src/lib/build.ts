// Identificação do build (constantes injetadas pelo Vite em vite.config.ts, a partir do package.json e do Git).
// A GPL-3.0 pede que quem recebe o app possa obter o código-fonte correspondente: o rodapé aponta para o commit
// exato do build.

declare const __APP_VERSION__: string;
declare const __SOURCE_REPO__: string;
declare const __SOURCE_COMMIT__: string;

export const APP_VERSION = __APP_VERSION__;
/** Commit do build ('' se desconhecido ou se o build tinha alterações não commitadas). */
export const SOURCE_COMMIT = __SOURCE_COMMIT__;
/** Código-fonte exato desta versão; sem commit conhecido, a página do repositório. */
export const SOURCE_URL = SOURCE_COMMIT ? `${__SOURCE_REPO__}/tree/${SOURCE_COMMIT}` : __SOURCE_REPO__;
