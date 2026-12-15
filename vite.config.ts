import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Isolamento de origem (COOP/COEP): habilita SharedArrayBuffer → ONNX Runtime WASM multithread.
// Os mesmos cabeçalhos estão em vercel.json. Downloads do Hugging Face funcionam por serem CORS.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig(({ mode }) => ({
  // npm run dev:https: certificado autoassinado para testar no iPhone pela rede local.
  // Sem contexto seguro não há isolamento de origem (threads), Cache Storage nem WebGPU.
  plugins: [react(), ...(mode === 'https' ? [basicSsl()] : [])],
  // ONNX Runtime Web e espeak-ng carregam .wasm/.data via new URL(): não pré-empacotar no dev.
  optimizeDeps: { exclude: ['onnxruntime-web', '@echogarden/espeak-ng-emscripten'] },
  worker: { format: 'es' },
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
