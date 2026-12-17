// Smoke test em navegador real (Chrome instalado, headless) contra o build de produção (`vite preview`):
// cabeçalhos de segurança, biblioteca e persistência, EPUB hostil, livro grande, troca repetida de motores e
// balanço de blob URLs. Não baixa modelos (para isso: npm run bench:narration).
//
//   npm run build && npm run smoke            (CHROME_PATH=... para outro executável)
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { arg, openBrowser, reporter, ROOT, startPreview } from './lib/browser.mjs';
import { buildSyntheticEpub, HOSTILE_BODY, syntheticParagraphs } from './lib/synthetic.mjs';

const FIXTURE = path.join(ROOT, 'fixtures/livro-sintetico.epub');
const CORRUPT = path.join(ROOT, 'fixtures/corrompido.epub');
const LARGE_CHAPTERS = Number(arg('large-chapters', 80));
const LARGE_PARAGRAPHS = Number(arg('large-paragraphs', 400));

const tmp = (name, bytes) => {
  const f = path.join(tmpdir(), `${Date.now()}-${name}`);
  writeFileSync(f, bytes);
  return f;
};

const { url, stop } = await startPreview(Number(arg('port', 4199)));
const b = await openBrowser({ headless: arg('headed') !== true });
const { page, errors } = b;
const r = reporter();
const requests = [];
page.on('request', (req) => requests.push(req.url()));
const heading = (name) => page.getByRole('heading', { name }).waitFor({ timeout: 60000 });
const currentText = () => page.locator('blockquote.current').innerText();
const toLibrary = async () => {
  await page.getByRole('button', { name: 'Minha biblioteca' }).click();
  await page.getByRole('heading', { name: 'Minha biblioteca' }).waitFor();
};

try {
  // ---- cabeçalhos e isolamento ----
  const resp = await page.goto(url);
  const h = resp.headers();
  r.check('CSP presente', /script-src 'self' 'wasm-unsafe-eval'/.test(h['content-security-policy'] ?? ''));
  r.check('COOP/COEP', h['cross-origin-opener-policy'] === 'same-origin' && h['cross-origin-embedder-policy'] === 'require-corp');
  r.check('crossOriginIsolated', await page.evaluate(() => crossOriginIsolated));
  await page.getByText('Nenhum livro ainda').waitFor();
  r.check('biblioteca vazia', true);

  // ---- biblioteca e persistência ----
  await page.locator('input[type=file]').setInputFiles(FIXTURE);
  await heading('Livro Sintético de Teste');
  r.check('importar → player, sem tocar', (await page.locator('p.status').innerText()).startsWith('Pronto'));
  await page.getByLabel('Voz do navegador', { exact: true }).check();
  await page.getByLabel('Velocidade').selectOption('1.5');
  await page.getByRole('button', { name: 'Próximo capítulo' }).click();
  await page.locator('.progress-panel input[type=range]').fill('3');
  await page.waitForTimeout(700);
  const saved = await currentText();
  await toLibrary();
  await page.reload();
  await page.getByRole('button', { name: /Continuar ouvindo/ }).click();
  await heading('Livro Sintético de Teste');
  r.check('recarregar → mesmo trecho', (await currentText()) === saved, saved.slice(0, 40));
  r.check('preferências restauradas', /voz do navegador · 1,5x/.test(await page.locator('p.status').innerText()));

  // ---- troca repetida entre os motores oferecidos (sem carregar modelos) ----
  // Build público: Pocket TTS desligado (VITE_ENABLE_POCKET ausente); com VITE_ENABLE_POCKET=true, os três motores.
  const pocketShown = (await page.getByLabel(/^Pocket TTS/).count()) > 0;
  r.check(
    pocketShown ? 'Pocket TTS oferecido (build com VITE_ENABLE_POCKET=true)' : 'Pocket TTS desligado no build público',
    pocketShown === (process.env.VITE_ENABLE_POCKET === 'true'),
  );
  const labels = pocketShown ? [/^Kokoro/, /^Pocket TTS/] : [/^Kokoro/];
  const before = await b.probe();
  for (let i = 0; i < 30; i++) {
    for (const label of labels) await page.getByLabel(label).check();
    await page.getByLabel('Voz do navegador', { exact: true }).check();
  }
  r.check(`${30 * (labels.length + 1)} trocas de motor: mesma frase`, (await currentText()) === saved);
  const after = await b.probe();
  r.check('trocas não criam blob URLs', after.live === before.live, `vivas ${before.live} → ${after.live}`);

  // ---- arquivos inválidos e hostis ----
  await toLibrary();
  await page.locator('input[type=file]').setInputFiles(CORRUPT);
  await page.locator('p.error').waitFor();
  r.check('EPUB corrompido: erro compreensível', /não é um EPUB válido/.test(await page.locator('p.error').innerText()));
  const hostile = tmp('hostil.epub', await buildSyntheticEpub({ title: 'Livro Hostil', chapters: 2, paragraphsPerChapter: 5, extraBody: HOSTILE_BODY, seed: 7 }));
  await page.locator('input[type=file]').setInputFiles(hostile);
  await heading('Livro Hostil');
  await page.waitForTimeout(500);
  r.check('EPUB hostil: nenhum script executou', (await page.evaluate(() => window.__xss)) === undefined);
  r.check('EPUB hostil: nenhum recurso externo pedido', !requests.some((u) => u.includes('exemplo.invalid')));

  // ---- livro grande ----
  const largeBytes = await buildSyntheticEpub({ title: 'Livro Grande', chapters: LARGE_CHAPTERS, paragraphsPerChapter: LARGE_PARAGRAPHS, seed: 3 });
  const large = tmp('grande.epub', largeBytes);
  let largeChars = 0;
  for (let c = 1; c <= LARGE_CHAPTERS; c++) for (const p of syntheticParagraphs(LARGE_PARAGRAPHS, 3 * 1000 + c)) largeChars += p.length;
  await toLibrary();
  let t = Date.now();
  await page.locator('input[type=file]').setInputFiles(large);
  await heading('Livro Grande');
  const importMs = Date.now() - t;
  const stats = await page.evaluate(() => ({
    chapters: document.querySelectorAll('select')[0]?.options.length ?? 0,
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
  }));
  r.check('livro grande importado', stats.chapters === LARGE_CHAPTERS, `${(largeChars / 1e6).toFixed(1)} mi caracteres · EPUB ${(largeBytes.length / 1048576).toFixed(1)} MB · ${importMs} ms · heap ${stats.heapMB} MB`);
  await toLibrary();
  await page.reload();
  await page.locator('.book-item').first().waitFor();
  t = Date.now();
  await page.getByRole('button', { name: 'Abrir Livro Grande' }).click();
  await heading('Livro Grande');
  r.check('livro grande reaberto da biblioteca', true, `${Date.now() - t} ms (inclui verificação do SHA-256)`);

  // ---- arquivo pesado: 60 MB incompressíveis (custo da descompactação em streaming na validação) ----
  const noise = new Uint8Array(60 * 1048576);
  for (let i = 0; i < noise.length; i += 65536) crypto.getRandomValues(noise.subarray(i, i + 65536));
  const heavyBytes = await buildSyntheticEpub({ title: 'Livro Pesado', chapters: 2, paragraphsPerChapter: 20, seed: 5, extraFiles: { 'OEBPS/midia.bin': noise } });
  await toLibrary();
  t = Date.now();
  await page.locator('input[type=file]').setInputFiles(tmp('pesado.epub', heavyBytes));
  await heading('Livro Pesado');
  r.check('arquivo pesado importado', true, `EPUB ${(heavyBytes.length / 1048576).toFixed(1)} MB · ${Date.now() - t} ms (validação, SHA-256 e gravação)`);
  await toLibrary();
  await page.getByRole('button', { name: 'Remover Livro Pesado' }).click();
  await page.getByRole('group', { name: /Confirmar remoção/ }).getByRole('button', { name: 'Remover' }).click();
  await page.locator('.book-item', { hasText: 'Livro Pesado' }).waitFor({ state: 'detached' });

  // ---- blob URLs após abrir vários livros ----
  for (const name of ['Livro Sintético de Teste', 'Livro Hostil', 'Livro Grande']) {
    await toLibrary();
    await page.getByRole('button', { name: `Abrir ${name}` }).click();
    await heading(name);
  }
  await toLibrary();
  const p = await b.probe();
  const books = await page.locator('.book-item').count();
  // Vivas esperadas: capas da lista (≤ livros) + capa do livro aberto.
  r.check('blob URLs revogadas', p.live <= books + 1, `criadas ${p.created}, revogadas ${p.revoked}, vivas ${p.live}, livros ${books}`);

  // ---- remoção ----
  await page.getByRole('button', { name: 'Remover Livro Hostil' }).click();
  await page.getByRole('group', { name: /Confirmar remoção/ }).getByRole('button', { name: 'Remover' }).click();
  await page.waitForTimeout(300);
  r.check('remoção com confirmação', (await page.locator('.book-item').count()) === books - 1);

  r.check('sem violações de CSP', p.csp.length === 0, p.csp.join(' | '));
  r.check('sem erros no console', errors.length === 0, errors.slice(0, 5).join(' || '));
} catch (err) {
  r.check('execução sem exceção', false, String(err));
} finally {
  await b.close();
  stop();
}
process.exit(r.summary() ? 1 : 0);
