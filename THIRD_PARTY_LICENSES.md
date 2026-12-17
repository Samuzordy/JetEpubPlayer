# Third-party licenses and attributions / Licenças e créditos de terceiros

This file lists the third-party software and models used by JetEpubPlayer (`epub-voice-player`), their licenses and the
attributions they require. It is part of the source tree and is also copied into the build (`dist/`), so the deployed app
links to it.

> **Project license:** GPL-3.0-or-later is the recommended license (the app bundles eSpeak NG, which is GPL-3.0), but it is
> **pending explicit confirmation by the owner**. Until then the project has no declared license and must not be published.

Audit date: 2026-12-17. Versions are those in `package-lock.json`; model revisions are pinned in
`src/lib/kokoro/config.ts` and `src/lib/pocket/config.ts`, with the SHA-256 of every file checked at download time.

---

## 1. Code bundled in the app (shipped to the browser)

### eSpeak NG (Emscripten build) — GPL-3.0

- Package: `@echogarden/espeak-ng-emscripten` 0.3.5 (npm), license `GPL-3.0` (`COPYING` in the package, copied to
  `dist/licenses/espeak-ng-COPYING.txt`).
- Bundled files: `espeak-ng.js`, the WASM inside it and `espeak-ng.data` (phoneme data and language dictionaries).
- Used only to phonemize Brazilian Portuguese text for Kokoro, in a Web Worker.
- Upstream: eSpeak NG, <https://github.com/espeak-ng/espeak-ng> (GPL-3.0-or-later).
- Build sources: the package README says it is built from the `fork` branch of
  <https://github.com/echogarden-project/espeak-ng>, with the build scripts of
  <https://github.com/echogarden-project/espeak-ng-emscripten>.
- **Corresponding Source (GPL-3.0 §6): not yet pinned.** The package does not record the commit it was built from. The
  most recent commit of the `fork` branch before the 0.3.5 publication (2025-08-19 16:57 UTC) is
  `ae87fc2ecc830593dc0cd62a6242cdf73c68b357` (2025-08-18). That is the *probable* source, **not confirmed**. Before
  any public deployment, one of the following is required: confirm the commit with the maintainer, or rebuild the WASM
  from a pinned commit and publish (or archive) that exact source with the app.

### npm dependencies (production tree)

Bundled by Vite into `dist/assets`. Licenses as declared in `package-lock.json`, checked against each package.

| Package | Version | License |
|---|---|---|
| onnxruntime-web, onnxruntime-common | 1.31.1 | MIT |
| react, react-dom | 19.3.1 | MIT |
| scheduler | 0.28.0 | MIT |
| epubjs | 0.3.93 | BSD-2-Clause |
| @xmldom/xmldom (override, see note) | 0.8.15 | MIT |
| jszip | 3.10.2 | MIT OR GPL-3.0-or-later (used under MIT) |
| pako | 1.0.11 | MIT AND Zlib |
| idb | 8.0.4 | ISC |
| localforage | 1.10.0 | Apache-2.0 |
| flatbuffers | 25.9.23 | Apache-2.0 |
| long | 5.3.2 | Apache-2.0 |
| protobufjs and @protobufjs/* (9 packages) | 7.6.6 / 1.x–2.x | BSD-3-Clause |
| core-js | 3.51.0 | MIT |
| lodash | 4.18.1 | MIT |
| marks-pane, path-webpack, event-emitter, es6-iterator, isarray, immediate, lie (3.1.1, 3.3.0), readable-stream, safe-buffer, string_decoder, util-deprecate, core-util-is, process-nextick-args, setimmediate, platform | various | MIT |
| d, es5-ext, es6-symbol, esniff, ext, next-tick, type, guid-typescript, inherits | various | ISC |
| @types/localforage, @types/node, undici-types (type declarations, nothing bundled) | various | MIT |

Note: epubjs 0.3.93 depends on `@xmldom/xmldom ^0.7.5`, which has published vulnerabilities. `package.json` overrides it to
`^0.8.15` (same API, patched). In the browser epubjs uses the native `DOMParser`, so xmldom is not used at run time.

Development-only tools (Vite, TypeScript, ESLint, Vitest, jsdom, fake-indexeddb, playwright-core, etc.) are not
distributed. Their licenses are MIT, ISC, Apache-2.0, BSD, BlueOak-1.0.0, MIT-0 and CC0-1.0, plus `lightningcss`
(MPL-2.0, used by Vite at build time) and `caniuse-lite` (CC BY 4.0, browser data used at build time).

---

## 2. Models and voices (downloaded by the user's browser at run time)

These files are **not** in this repository or in the build. The browser downloads them from Hugging Face on first use,
from pinned revisions, checks their SHA-256 and keeps them in the Cache Storage. Book text is never sent anywhere.

### Kokoro-82M (default engine) — Apache-2.0

- Model: Kokoro-82M by hexgrad, <https://huggingface.co/hexgrad/Kokoro-82M>, Apache-2.0.
- ONNX export used: `onnx-community/Kokoro-82M-v1.0-ONNX`, <https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX>,
  Apache-2.0, revision `1939ad2a8e416c0acfeecc08a694d14ef25f2231`. Files: `onnx/model_quantized.onnx` (default) or
  `onnx/model.onnx` (WebGPU), and the voices `pf_dora`, `pm_alex` and `pm_santa`.
- The voices are distributed with the model, under the same Apache-2.0 license.
- The phonemization pipeline reproduces misaki `EspeakG2P` (hexgrad/misaki, Apache-2.0); the code here is an
  independent reimplementation in TypeScript.

### Pocket TTS (experimental engine) — CC BY 4.0

- Model: Pocket TTS by **Kyutai**, Portuguese model v2.0.0. Weights licensed under
  **CC BY 4.0** (<https://creativecommons.org/licenses/by/4.0/>).
- ONNX export: **KevinAHM**, `KevinAHM/pocket-tts-onnx`, <https://huggingface.co/KevinAHM/pocket-tts-onnx>, revision
  `58a6d00cf13d239b6748cb0769f35c580a8f606c`, folder `onnx/portuguese/`. The card states "Models: CC BY 4.0
  (inherited); Code: Apache 2.0", and `onnx/LICENSE` is the CC BY 4.0 text. The repository is not gated.
- Voice states: `kyutai/pocket-tts-without-voice-cloning`, revision `e041936c75475d350b405bc870bcf7c22da4e9e6`,
  `embeddings/<voice>.safetensors`, CC BY 4.0, not gated.
- Voices used and the recordings they come from (per <https://huggingface.co/kyutai/tts-voices>):

| Voice | Source | License |
|---|---|---|
| alba | alba-mackenna | CC BY 4.0 |
| azelma | VCTK, speaker p303 | CC BY 4.0 |
| eponine | VCTK, speaker p262 | CC BY 4.0 |
| george | VCTK, speaker p315 | CC BY 4.0 |
| javert | voice-donations ("Butter") | CC0 1.0 |
| peter_yearsley | voice-zero (LibriVox reader) | CC0 1.0 |

  VCTK: CSTR VCTK Corpus, University of Edinburgh, Centre for Speech Technology Research,
  <https://datashare.ed.ac.uk/handle/10283/3443>, CC BY 4.0.
- **Changes made by this app** (CC BY 4.0 §3(a)(1)(B)): the ONNX graphs are modified in memory when loaded (the KV-cache
  axis of `flow_lm_main` is rewritten as dynamic; `src/lib/pocket/onnxPatch.ts`); the input text is normalized
  (numbers spelled out in Portuguese, punctuation rules, chunking; `src/lib/pocket/text.ts`). The files themselves are
  downloaded unmodified.
- **Use restrictions on the model card.** Kyutai's card for Pocket TTS includes a "prohibited use" notice: no voice
  impersonation or cloning without consent, no misinformation, no presenting generated audio as genuine recordings, no
  unlawful or harmful content. How it applies:
  - The notice appears as an access prompt (`extra_gated_prompt`) of the gated repository `kyutai/pocket-tts`, which
    this app does **not** use. The repositories used are not gated and carry only CC BY 4.0. Whether the notice also
    binds users of the ungated CC BY 4.0 copies is a legal question this audit does not settle.
  - The app's behaviour is in line with the notice regardless: no voice cloning, only voices with documented
    permissive licenses (voices with non-commercial or undocumented licenses are excluded), and the interface states
    that the narration is synthesized.
- **Not used:** `kyutai/pocket-tts` (gated); the files of the Space `KevinAHM/pocket-tts-web` (its `ONNX-LICENSE` is
  CC BY-NC 4.0, in conflict with the model card); the voices rafael (undocumented license, identifiable real person),
  cosette and jean (CC BY-NC).

---

## 3. License compatibility notes (to be confirmed by the owner)

These notes give sources; they are not legal advice.

- **eSpeak NG (GPL-3.0) in the bundle.** Distributing the built app (a public deployment serves the JS/WASM to every
  visitor) distributes eSpeak NG, so the bundle as a whole must be distributable under GPL-3.0 terms, including the
  Corresponding Source of eSpeak NG (see section 1). This is the reason GPL-3.0-or-later is recommended for the project.
- **Permissive dependencies with GPL-3.0.** MIT, ISC, BSD-2/3-Clause, Zlib and Apache-2.0 are listed by the FSF as
  GPL-3.0-compatible (<https://www.gnu.org/licenses/license-list.html>). jszip is dual-licensed and also offers
  GPL-3.0-or-later.
- **CC BY 4.0 models.** The weights are not combined with the code in the repository or in the build; they are
  downloaded separately by the browser. The FSF lists CC BY 4.0 as GPLv3-compatible (same page). Either way, the
  attribution and "indicate changes" obligations above apply, and this file plus the link in the app footer are how
  this project meets them.
- **Apache-2.0 models (Kokoro).** Downloaded separately, not modified. Attribution above.
