import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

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

export default defineConfig(({ mode }) => ({
  // npm run dev:https: certificado autoassinado para testar no iPhone pela rede local.
  // Sem contexto seguro não há isolamento de origem (threads), Cache Storage nem WebGPU.
  plugins: [react(), licenseFiles(), ...(mode === 'https' ? [basicSsl()] : [])],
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
