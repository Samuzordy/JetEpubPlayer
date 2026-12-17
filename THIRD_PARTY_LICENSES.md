# Third-party licenses and attributions / Licenças e créditos de terceiros

This file lists the third-party software and models used by JetEpubPlayer (`epub-voice-player`), their licenses and the
attributions they require. It is part of the source tree and is also copied into the build (`dist/`), so the deployed app
links to it.

> **Project license:** JetEpubPlayer is licensed under the **GNU General Public License v3.0 or later**
> (`GPL-3.0-or-later`, adopted by the owner on 2026-12-17). Full text in [`LICENSE`](LICENSE), also served by the app at
> `/LICENSE.txt`. The components below keep their own licenses.

Audit date: 2026-12-17. Versions are those in `package-lock.json`; model revisions are pinned in
`src/lib/kokoro/config.ts` and `src/lib/pocket/config.ts`, with the SHA-256 of every file checked at download time.

---

## 1. Code bundled in the app (shipped to the browser)

### eSpeak NG (WebAssembly build) — GPL-3.0-or-later

- eSpeak NG <https://github.com/espeak-ng/espeak-ng>, official commit `21ac2203a0b22f3816e21932feff8ae9c12eb78a`
  (2024-09-23), with the Emscripten port of the Echogarden fork (<https://github.com/echogarden-project/espeak-ng>,
  commit `9a550bef455f03b459f51796e3482833aab7fbc0`). **Compiled by this project** (emsdk 6.0.3) since stage 4.1;
  the npm package `@echogarden/espeak-ng-emscripten`, whose exact source could not be proven, is no longer used.
- Bundled files: `vendor/espeak-ng/dist/espeak-ng.js` (WASM embedded) and `espeak-ng.data` (phoneme data and
  dictionaries). Used only to phonemize Brazilian Portuguese for Kokoro, in a Web Worker.
- Licenses: GPL-3.0-or-later (`COPYING`). Bundled components also use BSD-2-Clause (`COPYING.BSD2`), Apache-2.0
  (`COPYING.APACHE`) and the Unicode data license (`COPYING.UCD`). All four texts are in `vendor/espeak-ng/licenses/`
  and are served by the app at `/licenses/espeak-ng/`.
- **Corresponding Source (GPL-3.0 §6):** provided in full in `vendor/espeak-ng/`:
  - the official source archive (`git archive`, unmodified);
  - the only patch applied (the Emscripten port);
  - the build script, the toolchain versions and the SHA-256 of every file.

  The deployed app serves the same files from the same place as the binary, at `/licenses/espeak-ng/source/`
  (§6(d)). Provenance and verification are in [`vendor/espeak-ng/README.md`](vendor/espeak-ng/README.md):
  Portuguese/English data are byte-identical to the previous npm build, and the IPA output is identical on a
  1,330-sentence corpus.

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

> **Public release (v0.9.0-beta, stage 5): Pocket TTS is disabled.** The production build leaves the engine out of the
> bundle (no worker, no model or voice download), and no Kyutai file is kept in this repository or its history (the
> SentencePiece tokenizer formerly used as a test fixture was removed from the whole history; tests download it from
> the pinned revision). Reason: whether Kyutai's "prohibited use" notice (below) binds next to CC BY 4.0 has not been
> assessed legally, and the project does not assume permission. The implementation stays in the source code (GPL) and
> is enabled only in local development builds (`npm run dev`, or `VITE_ENABLE_POCKET=true npm run build`) and in the
> maintainer's private, access-protected Vercel preview (not public). The
> information below documents the engine for that use and for a future decision.

- Model: Pocket TTS by **Kyutai**, Portuguese model v2.0.0. Weights licensed under
  **CC BY 4.0** (<https://creativecommons.org/licenses/by/4.0/>).
- ONNX export: **KevinAHM**, `KevinAHM/pocket-tts-onnx`, <https://huggingface.co/KevinAHM/pocket-tts-onnx>, revision
  `58a6d00cf13d239b6748cb0769f35c580a8f606c`, folder `onnx/portuguese/`. The card states "Models: CC BY 4.0
  (inherited); Code: Apache 2.0", and `onnx/LICENSE` is the CC BY 4.0 text. The repository is not gated.
- Kyutai's official distribution without voice cloning, `kyutai/pocket-tts-without-voice-cloning`, revision
  `e041936c75475d350b405bc870bcf7c22da4e9e6` (CC BY 4.0, not gated):
  - It publishes the same Portuguese weights the ONNX export was made from: `languages/portuguese/model.safetensors`,
    SHA-256 `169e79c7…`. The tokenizer is identical in both repositories (SHA-256 `3aa51309…`).
  - It is the licensing reference used here: Kyutai itself distributes these weights openly under CC BY 4.0.
  - The app downloads the voice states from this repository: `languages/portuguese/embeddings/<voice>.safetensors`.
- Voices used and the recordings they come from. The voice ↔ recording mapping is from the official Pocket TTS code
  (`kyutai-labs/pocket-tts` commit `046e5cbb`, `pocket_tts/utils/utils.py`). Licenses are from the `kyutai/tts-voices`
  README, revision `323332d33f997de8394f24a193e1a76df720e01a`:

| Voice | Source | License |
|---|---|---|
| alba | `alba-mackenna/casual.wav`, voice actor Alba MacKenna | CC BY 4.0 |
| azelma | `vctk/p303_023` (VCTK speaker p303) | CC BY 4.0 |
| eponine | `vctk/p262_023` (VCTK speaker p262) | CC BY 4.0 |
| george | `vctk/p315_023` (VCTK speaker p315) | CC BY 4.0 |
| javert | `voice-donations/Butter.wav` (Unmute Voice Donation Project) | CC0 1.0 |
| peter_yearsley | `voice-zero/peter_yearsley.wav` (Voice-Zero, LibriVox reader) | CC0 1.0 |

  VCTK: CSTR VCTK Corpus, University of Edinburgh, Centre for Speech Technology Research,
  <https://datashare.ed.ac.uk/handle/10283/3443>, CC BY 4.0.
- **Changes made by this app** (CC BY 4.0 §3(a)(1)(B)): the ONNX graphs are modified in memory when loaded (the KV-cache
  axis of `flow_lm_main` is rewritten as dynamic; `src/lib/pocket/onnxPatch.ts`); the input text is normalized
  (numbers spelled out in Portuguese, punctuation rules, chunking; `src/lib/pocket/text.ts`). The files themselves are
  downloaded unmodified.
- **"Prohibited use" notice (verified at the pinned revisions).** Kyutai's text is reproduced on the card of the
  gated repository and also, in full, in the README of both repositories this app uses:
  - `kyutai/pocket-tts-without-voice-cloning@e041936c` (in the README body, and as `extra_gated_prompt` metadata
    although the repository is not gated);
  - `KevinAHM/pocket-tts-onnx@58a6d00c` (in a "Prohibited Use" section).

  It forbids voice impersonation or cloning without consent, misinformation, presenting generated content as genuine
  recordings of real people or events, and unlawful or harmful content.

  Stage 4 said the notice was only on the gated repository; that was wrong and is corrected here.
  - How this project complies:
    - The app has no voice cloning.
    - It uses only six voices with documented CC BY 4.0/CC0 licenses.
    - It labels the narration as synthesized.
    - When Pocket TTS is selected, it shows the credits and a short responsible-use note.
  - Relation to the project license: the notice concerns use of the model. The weights are neither in this repository
    nor in the build; each user's browser downloads them from Hugging Face. So the notice does not add terms to the
    GPL-licensed code. No technical incompatibility was found, but whether the notice is binding next to CC BY 4.0 is
    a legal question this audit does not settle.
- **Not used:** `kyutai/pocket-tts` (gated); the files of the Space `KevinAHM/pocket-tts-web` (its `ONNX-LICENSE` is
  CC BY-NC 4.0, in conflict with the model card); the voices rafael (undocumented license, identifiable real person),
  cosette and jean (CC BY-NC).

---

## 3. License compatibility notes

These notes give sources; they are not legal advice.

- **eSpeak NG (GPL-3.0-or-later) in the bundle.** A public deployment serves the JS/WASM to every visitor, which
  distributes eSpeak NG. The bundle as a whole is therefore distributed under GPL-3.0-or-later, the project license,
  and eSpeak NG's Corresponding Source ships with it (section 1).
- **The app's own Corresponding Source.** The minified build is object code. The app footer links to "Código-fonte
  desta versão": the repository tree at the exact commit that was built (`VERCEL_GIT_COMMIT_SHA`, `GITHUB_SHA` or the
  clean `HEAD`; checked by `npm run check:release -- --require-commit`). The repository is public
  (<https://github.com/Samuzordy/JetEpubPlayer>), so the link works for every visitor.
- **Permissive dependencies with GPL-3.0.** MIT, ISC, BSD-2/3-Clause, Zlib and Apache-2.0 are listed by the FSF as
  GPL-3.0-compatible (<https://www.gnu.org/licenses/license-list.html>). jszip is dual-licensed and also offers
  GPL-3.0-or-later.
- **CC BY 4.0 models.** The weights are not combined with the code in the repository or in the build; they are
  downloaded separately by the browser. The FSF lists CC BY 4.0 as GPLv3-compatible (same page). Either way, the
  attribution and "indicate changes" obligations above apply, and this file plus the link in the app footer are how
  this project meets them.
- **Apache-2.0 models (Kokoro).** Downloaded separately, not modified. Attribution above.
