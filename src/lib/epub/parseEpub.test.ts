// @vitest-environment jsdom
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildFixtureEpub, FIXTURE_FILES } from '../../test/fixtureEpub';
import { segmentParagraphs } from '../text/segment';
import { parseEpubData } from './parseEpub';
import { EpubError, validateFileMeta } from './validate';

const toArrayBuffer = (u8: Uint8Array) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;

async function zipWith(files: Record<string, string>): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  for (const [p, c] of Object.entries(files)) zip.file(p, c);
  return toArrayBuffer(await zip.generateAsync({ type: 'uint8array' }));
}

describe('parseEpubData com a fixture sintética', () => {
  it('lê metadados', async () => {
    const book = await parseEpubData(toArrayBuffer(await buildFixtureEpub()));
    expect(book.title).toBe('Livro Sintético de Teste');
    expect(book.author).toBe('Autora Fictícia');
    expect(book.language).toBe('pt-BR');
  });

  it('extrai capítulos na ordem do spine, ignorando nav e capítulo vazio', async () => {
    const book = await parseEpubData(toArrayBuffer(await buildFixtureEpub()));
    expect(book.chapters.map((c) => c.href)).toEqual(['cap1.xhtml', 'cap2.xhtml']);
    expect(book.chapters.map((c) => c.title)).toEqual(['Capítulo 1: A chegada', 'Capítulo 2: A partida']);
    expect(book.chapters[0]?.paragraphs.slice(0, 4)).toEqual([
      'A chegada',
      'Era uma manhã fria em São Paulo. A coruja piou três vezes, e ninguém respondeu!',
      'Você já ouviu falar de ações, informações e corações? Pois é: acentos importam.',
      'Terceiro parágrafo do primeiro capítulo com quebra de linha.',
    ]);
    expect(book.chapters[1]?.paragraphs).toEqual([
      'A partida',
      'O trem saiu às 18h30. Ela acenou da janela.',
      'Primeiro item da lista.',
      'Segundo item da lista.',
      'Fim do livro sintético.',
    ]);
  });

  it('não inclui script, style, título do head nem o sumário', async () => {
    const book = await parseEpubData(toArrayBuffer(await buildFixtureEpub()));
    const all = book.chapters.flatMap((c) => c.paragraphs).join('\n');
    for (const bad of ['alert', 'SCRIPT_NAO_DEVE_SER_LIDO', 'color: red', 'Sumário', 'CSS']) {
      expect(all).not.toContain(bad);
    }
    expect((globalThis as Record<string, unknown>).__executado).toBeUndefined();
  });

  it('gera segmentos curtos na ordem correta', async () => {
    const book = await parseEpubData(toArrayBuffer(await buildFixtureEpub()));
    const segs = segmentParagraphs(book.chapters[0]!.paragraphs, { locale: 'pt-BR' });
    expect(segs[0]?.text).toBe('A chegada');
    expect(segs[1]?.text).toBe('Era uma manhã fria em São Paulo.');
    expect(segs.every((s) => s.text.length <= 200)).toBe(true);
  });

  it('usa fallback de título quando ausente', async () => {
    const opf = FIXTURE_FILES['OEBPS/content.opf']!.replace(/<dc:title>.*<\/dc:title>/, '');
    const data = await zipWith({ ...FIXTURE_FILES, 'OEBPS/content.opf': opf });
    const book = await parseEpubData(data, 'meu-arquivo');
    expect(book.title).toBe('meu-arquivo');
  });
});

describe('validação e erros', () => {
  it('rejeita extensão errada, arquivo vazio e muito grande', () => {
    expect(() => validateFileMeta('livro.pdf', 10)).toThrow(EpubError);
    expect(() => validateFileMeta('livro.epub', 0)).toThrow(/vazio/);
    expect(() => validateFileMeta('livro.epub', 500 * 1024 * 1024)).toThrow(/muito grande/);
    expect(() => validateFileMeta('Livro.EPUB', 1000)).not.toThrow();
  });

  it('rejeita arquivo que não é ZIP', async () => {
    const data = new TextEncoder().encode('not a zip').buffer as ArrayBuffer;
    await expect(parseEpubData(data)).rejects.toThrow(/corrompido/);
  });

  it('rejeita ZIP sem container.xml', async () => {
    const data = await zipWith({ 'OEBPS/a.xhtml': '<html/>' });
    await expect(parseEpubData(data)).rejects.toThrow(/container\.xml/);
  });

  it('rejeita EPUB com DRM', async () => {
    const encryption = `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
      <enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></enc:EncryptedData></encryption>`;
    const data = await zipWith({ ...FIXTURE_FILES, 'META-INF/encryption.xml': encryption });
    await expect(parseEpubData(data)).rejects.toThrow(/DRM/);
  });

  it('aceita ofuscação de fontes (não é DRM)', async () => {
    const encryption = `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
      <enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/></enc:EncryptedData></encryption>`;
    const data = await zipWith({ ...FIXTURE_FILES, 'META-INF/encryption.xml': encryption });
    await expect(parseEpubData(data)).resolves.toMatchObject({ title: 'Livro Sintético de Teste' });
  });

  it('rejeita EPUB sem texto legível', async () => {
    const files = { ...FIXTURE_FILES };
    files['OEBPS/cap1.xhtml'] = files['OEBPS/vazio.xhtml']!;
    files['OEBPS/cap2.xhtml'] = files['OEBPS/vazio.xhtml']!;
    await expect(parseEpubData(await zipWith(files))).rejects.toThrow(/Nenhum texto/);
  });
});

describe('capa', () => {
  it('extrai a capa declarada (cover-image) como imagem', async () => {
    const book = await parseEpubData(toArrayBuffer(await buildFixtureEpub()));
    expect(book.cover?.type).toBe('image/png');
    expect(book.cover?.size).toBeGreaterThan(0);
  });

  it('ignora capa SVG ou ausente sem impedir a leitura', async () => {
    const files = { ...FIXTURE_FILES };
    files['OEBPS/content.opf'] = files['OEBPS/content.opf']!.replace('capa.png" media-type="image/png"', 'capa.svg" media-type="image/svg+xml"');
    files['OEBPS/capa.svg'] = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const svg = await parseEpubData(await zipWith(files));
    expect(svg.cover).toBeUndefined();
    expect(svg.chapters).toHaveLength(2);
    const semCapa = { ...FIXTURE_FILES };
    semCapa['OEBPS/content.opf'] = semCapa['OEBPS/content.opf']!.replace(/\s*<item id="capa"[^>]*\/>/, '');
    expect((await parseEpubData(await zipWith(semCapa))).cover).toBeUndefined();
  });
});
