// Gera fixtures/livro-sintetico.epub a partir da fixture usada nos testes.
// Uso: npm run fixture  (Node >= 22.18, que executa TypeScript "apagável" nativamente)
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildFixtureEpub } from '../src/test/fixtureEpub.ts';

const bytes = await buildFixtureEpub();
mkdirSync('fixtures', { recursive: true });
writeFileSync('fixtures/livro-sintetico.epub', bytes);
console.log(`fixtures/livro-sintetico.epub gerado (${bytes.byteLength} bytes)`);
