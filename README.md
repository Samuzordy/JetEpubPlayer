# JetEpubPlayer

*[Leia em português](README.pt-BR.md)*

A free, open-source web app that reads DRM-free EPUB books aloud with speech synthesis, entirely in your browser. No
account, no backend, no paid APIs: the book never leaves your device. Brazilian Portuguese is the priority language.

> **Status:** public beta **v0.9.0-beta** — **<https://jetepubplayer.vercel.app>**. Licensed under
> **GPL-3.0-or-later** (see [Licensing](#licensing)). Automated tests on desktop Chrome; checked manually by the
> maintainer on desktop and on an iPhone 14 (not every scenario was tested; see
> [docs/MOBILE_TESTING.md](docs/MOBILE_TESTING.md)).

## Features

- Import an EPUB from your device. Title, author, cover and chapters (in spine order) are extracted as plain text.
- Play, pause, stop, ±15 s, previous/next chapter, chapter picker and a seek bar by passage.
- Speed from 0.75× to 2×, volume, voice and engine selection.
- Local library: books and reading position are stored in the browser (IndexedDB) and the app resumes where you stopped.

## Speech engines

| Engine | What it is | Download on first use | Notes |
|---|---|---|---|
| **Kokoro-82M** (default) | Neural TTS running locally (ONNX Runtime Web, WASM or WebGPU) | ~88 MB (CPU) or ~310 MB (GPU) + ~0.5 MB per voice | Voices `pf_dora`, `pm_alex`, `pm_santa`. Portuguese phonemes from eSpeak NG (bundled, built from source in `vendor/espeak-ng/`). |
| **Pocket TTS** (experimental, **disabled in the public release**) | Kyutai's Portuguese model, ONNX int8, running locally | ~125 MB + ~6 MB per voice | Six voices with permissive licenses. Voices come from English speakers (accent). Available only in local development builds; see [Pocket TTS in the public release](#pocket-tts-in-the-public-release). |
| **Browser voice** (fallback) | Web Speech API | none | Voices from your OS/browser. Some may use the vendor's online services. Resume and ±15 s are approximate (per sentence). |

Models are downloaded from Hugging Face at pinned revisions, checked against their SHA-256 and kept in the browser's
Cache Storage. Only one neural model is loaded at a time.

## Hardware requirements

The neural engines need a reasonably fast device. Measured on a desktop (Ryzen 7 5700X, Chrome, CPU/WASM, 4 threads):
Kokoro and Pocket TTS generate audio at about twice real time (load ≈ 50% at 1×, ≈ 93% for Pocket at 2×), using about
250–600 MB of memory. Slower devices may pause between passages; the app shows a warning and suggests a lower speed or
the browser voice.

- **Best results:** recent desktop Chrome or Edge, served over HTTPS (or `localhost`) so the app gets multithreading,
  Cache Storage and WebGPU.
- **iPhone/Safari:** the beta was checked manually on an iPhone 14 and found satisfactory for a first version, but the
  full test checklist was not recorded. Expect slower generation, background and locked-screen playback that depend on
  iOS, and a volume that only the device buttons control. See [docs/MOBILE_TESTING.md](docs/MOBILE_TESTING.md).

## Run locally

Requirements: Node.js 22 and npm.

```sh
npm ci
npm run dev          # http://localhost:5173
npm run dev:https    # HTTPS with a self-signed certificate, to test from a phone on the local network
```

Other scripts:

```sh
npm run fixtures:fetch   # downloads third-party test fixtures not kept in Git (pinned revision, SHA-256 checked)
npm run test             # unit and component tests (Vitest)
npm run lint             # ESLint
npm run build            # type-check and production build into dist/ (public release: Pocket TTS disabled)
npm run check:release    # checks dist/: Pocket TTS absent, licenses and eSpeak NG source present, source link
npm run preview          # serve dist/ with the production security headers
npm run smoke            # end-to-end smoke test in the installed Chrome (playwright-core)
npm run bench:narration  # long narration benchmark (downloads the models; see the script header)
```

`smoke` and `bench:narration` use the installed Google Chrome (`CHROME_PATH` to override) and only synthetic test books.
Without `npm run fixtures:fetch`, the tokenizer-dependent Pocket TTS tests are skipped locally (CI always fetches).

### Pocket TTS in the public release

Kyutai's model cards add a "prohibited use" notice next to the CC BY 4.0 license. Whether that notice is legally
binding has not been assessed, so the project does not assume permission to redistribute Kyutai files or to offer the
engine publicly: the production build (`npm run build`) leaves the Pocket TTS engine out of the bundle (no worker, no
model or voice download) and no Kyutai file is kept in this repository. The implementation is intact and enabled in
`npm run dev` and in the tests. To build it for local evaluation: `VITE_ENABLE_POCKET=true npm run build`.

## Privacy and local storage

- The EPUB is parsed in the browser. Its text is never uploaded, logged or sent to any server of this app. There is no
  telemetry.
- Network requests: the app itself, and the model/voice files from `huggingface.co` (pinned revisions, no login, no book
  data). Browser voices may use online services of the browser or OS vendor, depending on the voice.
- Books, covers and reading positions are stored in IndexedDB; preferences in localStorage; models in Cache Storage.
  Generated audio is never stored.
- Everything stays in **this browser on this device**. Clearing site data removes the library and progress.

## Security

- EPUB files are untrusted: text is extracted with inert parsers, scripts never run, external resources are never
  loaded, and archives are checked for size and compression ratio (ZIP bombs) before parsing.
- Production headers (`vercel.json`, generated from `security-headers.json`) set a strict Content Security Policy,
  cross-origin isolation (COOP/COEP, needed for multithreaded WASM), `nosniff`, `no-referrer` and a restrictive
  Permissions-Policy.

## Deploying to Vercel

The app is a static site: framework **Vite**, build command `npm run build`, output directory `dist`, no environment
variables in Production (do not set `VITE_ENABLE_POCKET` there).

The public instance uses Vercel's Git integration: every push to `main` builds and deploys **production**
(<https://jetepubplayer.vercel.app>, public); pushes to other branches create **preview** deployments. Previews use
`VITE_ENABLE_POCKET=true` (Preview environment only) and are protected by Vercel Authentication (standard protection),
so they are visible only to the project owner. Push to `main` only after CI passes on a branch or pull request. Manual
deploys from a local, clean commit: `vercel.json` provides the security headers; keep it in sync with
`security-headers.json` (a test checks this). The footer links to the source code of the exact commit that was built
(GPL-3.0 §6), so deploy only from a clean, pushed commit:

```sh
npm ci && npm run fixtures:fetch && npm run lint && npm run test
npx vercel pull --environment=preview
npx vercel build --target=preview      # always pass the target: the default is production
VITE_ENABLE_POCKET=true npm run check:release -- --require-commit
npx vercel deploy --prebuilt           # preview deployment; check "target preview" with vercel inspect
```

After a deploy, check without logging in: the production domain answers 200 and every preview URL redirects to the
Vercel login (302).

Check Vercel's current plan terms before deploying.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). In short: small commits, `npm run lint && npm run test && npm run build` must
pass, never commit EPUB books (only the synthetic fixtures), and keep the book text inside the browser.

## Licensing

- **This project:** [GNU General Public License v3.0 or later](LICENSE) (`GPL-3.0-or-later`).
- **Third-party software and models:** see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md), also linked from the app.
  Each component keeps its own license.
- **eSpeak NG:** the WebAssembly build is compiled by this project. The complete Corresponding Source (official
  source archive, patch, build script, toolchain and checksums) is in [vendor/espeak-ng/](vendor/espeak-ng/README.md)
  and is served by the app at `/licenses/espeak-ng/`. To rebuild it, see `vendor/espeak-ng/build.sh`.

## Credits

- [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad (Apache-2.0), ONNX export by
  [onnx-community](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX).
- Pocket TTS by [Kyutai](https://huggingface.co/kyutai) (CC BY 4.0), ONNX export by
  [KevinAHM](https://huggingface.co/KevinAHM/pocket-tts-onnx); voices from the VCTK corpus (University of Edinburgh,
  CC BY 4.0), Alba MacKenna (CC BY 4.0), voice-donations and voice-zero (CC0). This app modifies the ONNX graphs in
  memory (dynamic KV cache) and normalizes the input text.
- [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (GPL-3.0-or-later), with the Emscripten port of the
  [Echogarden fork](https://github.com/echogarden-project/espeak-ng).
- [ONNX Runtime Web](https://onnxruntime.ai/), [EPUB.js](https://github.com/futurepress/epub.js),
  [React](https://react.dev/), [idb](https://github.com/jakearchibald/idb).
