import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

import securityHeaders from './security-headers.json';

// Isolamento de origem (COOP/COEP): habilita SharedArrayBuffer → ONNX Runtime WASM multithread.
// Downloads do Hugging Face funcionam por serem CORS.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': securityHeaders['Cross-Origin-Opener-Policy'],
  'Cross-Origin-Embedder-Policy': securityHeaders['Cross-Origin-Embedder-Policy'],
};

// Licenças que acompanham o app publicado: créditos/atribuições (CC BY 4.0) e o texto da GPL do espeak-ng empacotado.
function licenseFiles(): Plugin {
  const files: Record<string, string> = {
    'THIRD_PARTY_LICENSES.md': 'THIRD_PARTY_LICENSES.md',
    'licenses/espeak-ng-COPYING.txt': 'node_modules/@echogarden/espeak-ng-emscripten/COPYING',
  };
  return {
    name: 'license-files',
    apply: 'build',
    generateBundle() {
      for (const [fileName, from] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(from, 'utf8') });
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  // npm run dev:https: certificado autoassinado para testar no iPhone pela rede local.
  // Sem contexto seguro não há isolamento de origem (threads), Cache Storage nem WebGPU.
  plugins: [react(), licenseFiles(), ...(mode === 'https' ? [basicSsl()] : [])],
  // ONNX Runtime Web e espeak-ng carregam .wasm/.data via new URL(): não pré-empacotar no dev.
  optimizeDeps: { exclude: ['onnxruntime-web', '@echogarden/espeak-ng-emscripten'] },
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
