import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { loadEnv, type Plugin } from 'vite';

import pkg from './package.json';
import securityHeaders from './security-headers.json';
import licenseFileMap from './license-files.json';

// Isolamento de origem (COOP/COEP): habilita SharedArrayBuffer → ONNX Runtime WASM multithread.
// Downloads do Hugging Face funcionam por serem CORS.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': securityHeaders['Cross-Origin-Opener-Policy'],
  'Cross-Origin-Embedder-Policy': securityHeaders['Cross-Origin-Embedder-Policy'],
};

// Licenças e código-fonte que acompanham o app publicado (GPL-3.0 §6(d): o fonte do espeak-ng fica no mesmo lugar que
// o binário): licença do projeto, créditos/atribuições (CC BY 4.0), licenças do espeak-ng e seu código-fonte
// correspondente com o patch e o script de build. Lista em license-files.json (destino no build → arquivo do
// repositório), conferida por src/test/buildLicenses.test.ts.
function licenseFiles(): Plugin {
  return {
    name: 'license-files',
    apply: 'build',
    generateBundle() {
      for (const [fileName, from] of Object.entries(licenseFileMap as Record<string, string>)) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(from) });
      }
    },
  };
}

// Pocket TTS desligado no build público (src/lib/features.ts): troca o motor pelo stub, para que o worker, o modelo e
// as vozes nem entrem no bundle. `VITE_ENABLE_POCKET=true npm run build` mantém o motor real; o dev e os testes também.
function pocketRelease(): Plugin {
  return {
    name: 'pocket-release',
    apply: (_config, { command, mode }) => command === 'build' && loadEnv(mode, process.cwd(), 'VITE_').VITE_ENABLE_POCKET !== 'true',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!source.endsWith('/pocket/PocketTTSEngine') && !source.endsWith('/pocket/PocketTTSEngine.ts')) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!resolved?.id.replace(/\\/g, '/').endsWith('/src/lib/pocket/PocketTTSEngine.ts')) return null;
      return this.resolve('./disabledEngine.ts', resolved.id, { ...options, skipSelf: true });
    },
  };
}

// Commit do build para o link "Código-fonte desta versão" (GPL-3.0 §6). Vercel com Git: VERCEL_GIT_COMMIT_SHA; build
// local/CI: o HEAD, só se a árvore estiver limpa (com alterações locais o commit não corresponde ao que foi
// compilado, e o link vai para a página do repositório).
function sourceCommit(): string {
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (fromEnv && /^[0-9a-f]{40}$/.test(fromEnv)) return fromEnv;
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim();
    return /^[0-9a-f]{40}$/.test(head) && !dirty ? head : '';
  } catch {
    return '';
  }
}

const repositoryUrl = (pkg.repository.url as string).replace(/^git\+/, '').replace(/\.git$/, '');

export default defineConfig(({ mode }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __SOURCE_REPO__: JSON.stringify(repositoryUrl),
    __SOURCE_COMMIT__: JSON.stringify(sourceCommit()),
  },
  // npm run dev:https: certificado autoassinado para testar no iPhone pela rede local.
  // Sem contexto seguro não há isolamento de origem (threads), Cache Storage nem WebGPU.
  plugins: [react(), licenseFiles(), pocketRelease(), ...(mode === 'https' ? [basicSsl()] : [])],
  // ONNX Runtime Web carrega .wasm via new URL(): não pré-empacotar no dev.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  worker: { format: 'es' },
  // Dev: só COOP/COEP (o HMR do Vite injeta estilos e scripts inline, incompatíveis com a CSP).
  // Preview e produção (vercel.json, conferido por teste): todos os cabeçalhos de security-headers.json.
  server: { headers: isolationHeaders },
  preview: { headers: securityHeaders },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
