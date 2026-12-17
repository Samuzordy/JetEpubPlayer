# eSpeak NG (WebAssembly) — Corresponding Source / código-fonte correspondente

JetEpubPlayer bundles eSpeak NG, compiled to WebAssembly, to phonemize Brazilian Portuguese for the Kokoro engine.
eSpeak NG is licensed under the **GNU GPL, version 3 or later** (`licenses/COPYING`). Some bundled components are under
other licenses, whose texts are also included: `COPYING.APACHE`, `COPYING.BSD2` (BSD-2-Clause) and `COPYING.UCD`
(Unicode data). The deployed app serves this folder at `/licenses/espeak-ng/`.

O JetEpubPlayer empacota o eSpeak NG compilado para WebAssembly. Esta pasta contém o binário usado, o
código-fonte correspondente completo, o patch aplicado, o script de compilação e a evidência de procedência.

## Files / Arquivos

| File | What it is | SHA-256 |
|---|---|---|
| `dist/espeak-ng.js` | Emscripten module (WASM embedded, `SINGLE_FILE`) | `5829b56a59e03d7e82654a65f14bd1e74119a7e6e918d6b59356819466aefad9` |
| `dist/espeak-ng.data` | Compiled eSpeak NG data (phonemes, dictionaries, voices) | `1a9585d44b1966e927449f8573266b3e977f38c880da69cda059bdb70d6b0481` |
| `source/espeak-ng-21ac2203a0b22f3816e21932feff8ae9c12eb78a.tar.gz` | Official eSpeak NG source, commit [`21ac2203`](https://github.com/espeak-ng/espeak-ng/commit/21ac2203a0b22f3816e21932feff8ae9c12eb78a) (2024-09-23), unmodified `git archive` | `f29c554ea47116c922efa271c3832c0085ee9760f069a38631cc16ae6f71c74e` |
| `source/jetepub-espeak-ng-21ac2203.patch` | The only changes applied to that source (see below) | `bb944060d819345eb58524b51af17e01d2fdaf2248f0ce86b1fb7cc6fea929f1` |
| `source/echogarden-fork-9a550bef455f.patch` | Reference: the Echogarden fork's own changes, as published (`fbe4b376..9a550bef`) | `25ad34bebd983be8230fcbbb094eee7c9276710125788677e437ac3ac7c43c80` |
| `build.sh` | Build script (all commands) | — |
| `licenses/` | `COPYING` (GPL-3.0), `COPYING.APACHE`, `COPYING.BSD2`, `COPYING.UCD` from the same source | — |

## The patch / O patch

`jetepub-espeak-ng-21ac2203.patch` contains the Emscripten port by the
[Echogarden fork](https://github.com/echogarden-project/espeak-ng) (branch `fork`, commit
`9a550bef455f03b459f51796e3482833aab7fbc0`), unchanged, applied to the official source:

- `emscripten/` (glue code `espeakng_glue.cpp`/`.idl`, `pre.js`, `post.js`, `Makefile`; demo files removed) and
  `build-emscripten.sh`: copied from the fork's diff.
- `src/include/compat/wctype.h`: the fork disables the `ucd_*` character-class macros because they conflict with
  Emscripten's headers. On this older base the fork's hunk does not apply as is, so the patch disables them **only
  under `__EMSCRIPTEN__`**, the same fix eSpeak NG adopted upstream later (commit `690ee601`). The native build that
  compiles the data keeps the macros, like the official build.

No phonemization code, rules or dictionaries are changed.

## Toolchain / Ferramentas

| Tool | Version |
|---|---|
| Emscripten SDK | 6.0.3 (emsdk tag `6.0.3`, emcc `283e2d130132859fde6a4e4c87fd254b38127651`) |
| CMake | 3.31.6 · Ninja 1.11.1 |
| Native C/C++ compiler (data only) | any; built here with Zig 0.14.1 (`zig cc`, clang) on Windows 11 |

```sh
# Linux/macOS (native compiler from the system) or Windows Git Bash (pass HOST_CMAKE_ARGS with your compiler)
git clone https://github.com/emscripten-core/emsdk && cd emsdk && git checkout 6.0.3 && ./emsdk install 6.0.3 && cd ..
EMSDK=$PWD/emsdk WORK=/tmp/espeak-work OUT=$PWD/out ./build.sh
```

`build.sh` checks the SHA-256 of the source archive and of the patch, extracts and patches the source, and then runs
the same steps as the fork's `build-emscripten.sh` and `emscripten/Makefile` (transcribed so that `make` is not
needed): native CMake build → `data` target → Emscripten CMake build → `file_packager` → `webidl_binder` → link.

## Provenance and verification (2026-12-17) / Procedência e verificação

The app used the npm package `@echogarden/espeak-ng-emscripten@0.3.5` until stage 4.1. Its exact source could not
be proven:

- The package does not record a source commit.
- The fork's `fork` branch was rebased in 2026-07, so the commits of the original build are gone from it.
- The package's build instructions use `emsdk install latest`, which is not pinned.

What could be established:

1. The package's `espeak-ng.data` was last changed on 2024-10-17 (espeak-ng-emscripten commit `87f2f9b2`). After
   that, only `espeak-ng.js` received small edits (path handling in `pre.js`).
2. Data compiled from the official eSpeak NG commit **`21ac2203`** (the `master` HEAD on 2024-10-17) is
   **byte-identical** to the package's data:
   - Identical: every file used for Portuguese and English (`pt_dict`, `en_dict`, `phondata`, `phontab`,
     `phonindex`, `intonations`, `lang/roa/pt*`) and 348 of the 459 files overall.
   - Different: 14 dictionaries of other scripts (as, bn, chr, da, fa, ja, ko, kok, my, sd, shn, th, ur, vi). These
     are consistent with the different native toolchain and build system: autotools/glibc then, CMake/Zig now.
   - Absent from this build: mbrola voice stubs and `fo`/`kaa`, which were only in the old autotools install. None of
     these affect pt-BR.
3. The binary built here produces **identical IPA** to the 0.3.5 package for a corpus of 1,330 Portuguese sentences:
   synthetic narrative text plus edge cases (numbers, money, abbreviations, nasal vowels, hyphenation, English loan
   words, punctuation). Kokoro therefore receives exactly the same phonemes as before.
4. For comparison, the fork's current HEAD (`9a550bef`, on eSpeak NG 2026-04) changed the IPA of 1,318 of those
   1,330 sentences (Portuguese rules were rewritten upstream in 2026-01). That build was rejected because Kokoro was
   trained on the earlier phonemes.

5. **Rebuilds.** Two clean runs of `build.sh` gave an identical `espeak-ng.js` and identical data for Portuguese,
   English and the phoneme tables. About 10 dictionaries of other scripts (bn, chr, ja, ko, kok, my, qu, shn, th, vi)
   vary between runs. This matches a known eSpeak NG issue (rule-group sorting depended on the memory allocator),
   fixed upstream after this commit (`96f0dbfb`, 2024-12-15). It also explains most of the differences in item 2.
   The source was not patched for this, to keep it equal to the official commit; pt-BR is not affected. To check a
   rebuild, compare `espeak-ng.js` and the Portuguese files, or the IPA output.

So this folder replaces the npm binary with one whose source, patch, tools and commands are all known, and whose
Portuguese output is verified equal to the previous one.
