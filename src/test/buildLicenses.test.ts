// Licença do projeto, licenças de terceiros e código-fonte correspondente do espeak-ng: presentes no repositório,
// íntegros e copiados para o build (license-files.json, usado pelo vite.config.ts).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import licenseFileMap from '../../license-files.json';

const LICENSE_FILES = licenseFileMap as Record<string, string>;

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { license?: string; dependencies: Record<string, string> };

describe('licenças e código-fonte no build', () => {
  it('o projeto é GPL-3.0-or-later com o texto oficial da GPL-3.0', () => {
    expect(pkg.license).toBe('GPL-3.0-or-later');
    // SHA-256 de https://www.gnu.org/licenses/gpl-3.0.txt
    expect(sha256('LICENSE')).toBe('3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986');
  });

  it('todo arquivo de licença/fonte listado existe e vai para o build', () => {
    for (const from of Object.values(LICENSE_FILES)) expect(existsSync(from), from).toBe(true);
    expect(Object.keys(LICENSE_FILES)).toEqual(
      expect.arrayContaining(['LICENSE.txt', 'THIRD_PARTY_LICENSES.md', 'licenses/espeak-ng/COPYING', 'licenses/espeak-ng/build.sh']),
    );
  });

  it('o fonte e o patch do espeak-ng conferem com os SHA-256 do build.sh e do README', () => {
    const build = readFileSync('vendor/espeak-ng/build.sh', 'utf8');
    const readme = readFileSync('vendor/espeak-ng/README.md', 'utf8');
    const archive = sha256('vendor/espeak-ng/source/espeak-ng-21ac2203a0b22f3816e21932feff8ae9c12eb78a.tar.gz');
    const patch = sha256('vendor/espeak-ng/source/jetepub-espeak-ng-21ac2203.patch');
    expect(build).toContain(`ARCHIVE_SHA256=${archive}`);
    expect(build).toContain(`PATCH_SHA256=${patch}`);
    expect(readme).toContain(archive);
    expect(readme).toContain(patch);
  });

  it('o binário usado pelo app é o documentado no README', () => {
    const readme = readFileSync('vendor/espeak-ng/README.md', 'utf8');
    expect(readme).toContain(sha256('vendor/espeak-ng/dist/espeak-ng.js'));
    expect(readme).toContain(sha256('vendor/espeak-ng/dist/espeak-ng.data'));
  });

  it('o pacote npm de origem não comprovada não é mais dependência', () => {
    expect(pkg.dependencies['@echogarden/espeak-ng-emscripten']).toBeUndefined();
  });
});
