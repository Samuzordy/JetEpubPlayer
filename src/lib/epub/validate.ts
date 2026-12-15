// Validação defensiva do arquivo antes de entregá-lo ao EPUB.js.
// EPUB é conteúdo não confiável: limitar tamanho, expansão (ZIP bomb) e rejeitar DRM.
import JSZip from 'jszip';
import { EpubError } from './errors';

export { EpubError };

export const LIMITS = {
  /** Tamanho máximo do arquivo .epub (compactado). */
  maxFileBytes: 100 * 1024 * 1024,
  /** Soma máxima declarada dos arquivos descompactados. */
  maxUncompressedBytes: 400 * 1024 * 1024,
  /** Razão máxima descompactado/compactado (proteção extra contra ZIP bomb). */
  maxCompressionRatio: 100,
  /** Número máximo de entradas no ZIP. */
  maxEntries: 10_000,
} as const;

/** Algoritmos de "ofuscação de fontes" permitidos: não são DRM do texto. */
const FONT_OBFUSCATION = [
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
];

const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** Checagens baratas antes de ler o arquivo. */
export function validateFileMeta(name: string, size: number): void {
  if (!/\.epub$/i.test(name)) {
    throw new EpubError('O arquivo selecionado não tem extensão .epub.');
  }
  if (size === 0) throw new EpubError('O arquivo está vazio.');
  if (size > LIMITS.maxFileBytes) {
    throw new EpubError(`Arquivo muito grande (${MB(size)}). O limite é ${MB(LIMITS.maxFileBytes)}.`);
  }
}

type ZipEntryInternal = { _data?: { uncompressedSize?: number } };

/** Abre o ZIP, verifica estrutura EPUB, limites de expansão e presença de DRM. */
export async function validateEpubArchive(data: ArrayBuffer): Promise<void> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new EpubError('O arquivo não é um EPUB válido (não foi possível abrir como ZIP). Ele pode estar corrompido.');
  }

  const entries = Object.values(zip.files);
  if (entries.length > LIMITS.maxEntries) {
    throw new EpubError(`O EPUB tem arquivos internos demais (${entries.length}).`);
  }

  // JSZip expõe o tamanho declarado no diretório central apenas em campo interno.
  let total = 0;
  for (const entry of entries) {
    total += (entry as unknown as ZipEntryInternal)._data?.uncompressedSize ?? 0;
  }
  if (total > LIMITS.maxUncompressedBytes || total > data.byteLength * LIMITS.maxCompressionRatio) {
    throw new EpubError('O EPUB descompactado excede os limites de segurança do aplicativo.');
  }

  if (!zip.file('META-INF/container.xml')) {
    throw new EpubError('Estrutura EPUB inválida: META-INF/container.xml não encontrado.');
  }

  const mimetype = zip.file('mimetype');
  if (mimetype) {
    const value = (await mimetype.async('string')).trim();
    if (value !== 'application/epub+zip') {
      throw new EpubError('Estrutura EPUB inválida: tipo MIME interno inesperado.');
    }
  }

  if (zip.file('META-INF/rights.xml')) {
    throw new EpubError('Este EPUB parece protegido por DRM. Apenas livros sem DRM são suportados.');
  }
  const encryption = zip.file('META-INF/encryption.xml');
  if (encryption) {
    const xml = await encryption.async('string');
    const algorithms = [...xml.matchAll(/Algorithm\s*=\s*["']([^"']+)["']/g)].map((m) => m[1] ?? '');
    const methods = algorithms.filter((a) => !a.includes('xmldsig') && !a.includes('#sha'));
    if (methods.some((a) => !FONT_OBFUSCATION.includes(a))) {
      throw new EpubError('Este EPUB parece protegido por DRM (conteúdo criptografado). Apenas livros sem DRM são suportados.');
    }
  }
}
