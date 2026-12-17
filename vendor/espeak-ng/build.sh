#!/usr/bin/env bash
# Recompila o espeak-ng (WebAssembly) usado pelo Kokoro a partir do código-fonte correspondente guardado em source/:
#   source/espeak-ng-21ac2203….tar.gz       espeak-ng oficial, commit 21ac2203 (git archive, sem alterações)
#   source/jetepub-espeak-ng-21ac2203.patch  porte Emscripten do fork Echogarden (ver README.md)
# Os passos reproduzem build-emscripten.sh e emscripten/Makefile do fork, sem depender de make.
#
# Uso:  EMSDK=/caminho/emsdk WORK=/tmp/espeak-work OUT=/caminho/saida ./build.sh
# Requisitos: bash, tar, git (só para "git apply"), CMake ≥ 3.15, Ninja, compilador C/C++ nativo, emsdk 6.0.3.
#   Compilador nativo: o padrão do sistema (Linux: gcc/clang). Para outro, passe HOST_CMAKE_ARGS, por exemplo
#   HOST_CMAKE_ARGS="-D CMAKE_C_COMPILER=zigcc.cmd -D CMAKE_CXX_COMPILER=zigcxx.cmd -D CMAKE_AR=zigar.cmd -D CMAKE_RANLIB=zigranlib.cmd"
set -euo pipefail
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' # Git Bash/MSYS: não converter /usr/... em caminhos do Windows

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
UPSTREAM_COMMIT=21ac2203a0b22f3816e21932feff8ae9c12eb78a
ARCHIVE="$HERE/source/espeak-ng-$UPSTREAM_COMMIT.tar.gz"
ARCHIVE_SHA256=f29c554ea47116c922efa271c3832c0085ee9760f069a38631cc16ae6f71c74e
PATCH_FILE="$HERE/source/jetepub-espeak-ng-21ac2203.patch"
PATCH_SHA256=bb944060d819345eb58524b51af17e01d2fdaf2248f0ce86b1fb7cc6fea929f1
EXPECTED_EMCC=6.0.3
: "${EMSDK:?defina EMSDK}" "${WORK:?defina WORK}" "${OUT:?defina OUT}"
HOST_CMAKE_ARGS=${HOST_CMAKE_ARGS:-}
JOBS=${JOBS:-4}

check_sha() { [ "$(sha256sum "$1" | cut -d' ' -f1)" = "$2" ] || { echo "SHA-256 inesperado: $1" >&2; exit 1; }; }
check_sha "$ARCHIVE" "$ARCHIVE_SHA256"
check_sha "$PATCH_FILE" "$PATCH_SHA256"

# Ambiente do emsdk (equivalente a "source emsdk_env.sh"). No Git Bash, caminhos "C:/..." não podem entrar no PATH.
as_path() { if command -v cygpath >/dev/null; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
native_path() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else printf '%s' "$1"; fi; } # para programas nativos do Windows
EMR="$EMSDK/upstream/emscripten"
PY=$(ls -d "$EMSDK"/python/*/ 2>/dev/null | head -1)
NODE_DIR=$(ls -d "$EMSDK"/node/*/bin 2>/dev/null | head -1)
PATH="$(as_path "$EMR"):${NODE_DIR:+$(as_path "$NODE_DIR"):}${PY:+$(as_path "$PY"):}$PATH"
export PATH EM_CONFIG="$EMSDK/.emscripten"
PYTHON=$(command -v python || command -v python3) # python do emsdk primeiro (no Windows, "python3" pode ser o atalho da Store)
emcc_version=$(emcc --version | head -1 | sed -E 's/.* ([0-9]+\.[0-9]+\.[0-9]+) .*/\1/')
[ "$emcc_version" = "$EXPECTED_EMCC" ] || { echo "emcc $emcc_version, esperado $EXPECTED_EMCC" >&2; exit 1; }

# Fonte: extrai o arquivo oficial e aplica o patch.
rm -rf "$WORK"
mkdir -p "$WORK"
tar -xzf "$ARCHIVE" -C "$WORK"
SRC="$WORK/espeak-ng-${UPSTREAM_COMMIT:0:12}"
git -C "$SRC" init -q # repositório local só para o "git apply" valer dentro de $SRC (mesmo se WORK estiver em outro repositório)
git -C "$SRC" apply "$(native_path "$PATCH_FILE")"
cd "$SRC"

# 1) Build nativo: só para compilar os dados (fonemas, dicionários, entonações) em build-native/espeak-ng-data.
# shellcheck disable=SC2086
cmake -G Ninja -B build-native $HOST_CMAKE_ARGS \
  -D CMAKE_BUILD_TYPE=Release -D CMAKE_INSTALL_PREFIX=/usr \
  -D USE_ASYNC=OFF -D USE_MBROLA=OFF -D USE_LIBPCAUDIO=OFF -D USE_LIBSONIC=OFF -D ENABLE_TESTS=OFF
cmake --build build-native -j "$JOBS"
cmake --build build-native --target data

# 2) Bibliotecas estáticas em WebAssembly (mesmas flags do build-emscripten.sh do fork).
emcmake cmake -G Ninja -B build-emscripten \
  -D CMAKE_BUILD_TYPE=Release \
  -D CMAKE_C_FLAGS_RELEASE="-O3 -DNDEBUG -flto=thin" \
  -D CMAKE_CXX_FLAGS_RELEASE="-O3 -DNDEBUG -flto=thin" \
  -D CMAKE_INSTALL_PREFIX=/usr -D BUILD_SHARED_LIBS=OFF \
  -D USE_ASYNC=OFF -D USE_MBROLA=OFF -D USE_LIBPCAUDIO=OFF -D USE_LIBSONIC=OFF \
  -D USE_SPEECHPLAYER=ON -D USE_KLATT=ON -D COMPILE_INTONATIONS=OFF -D ENABLE_TESTS=OFF
cmake --build build-emscripten -j "$JOBS" --target espeak-ng

# 3) emscripten/Makefile (alvo "all"), transcrito.
cd emscripten
DATA_PATH=/usr/share/espeak-ng-data
"$PYTHON" "$EMR/tools/file_packager.py" espeak-ng.data --js-output=espeakng_data_package.js \
  --preload "../build-native/espeak-ng-data@$DATA_PATH" \
  --exclude ../build-native/espeak-ng-data/mbrola_ph --exclude ../build-native/espeak-ng-data/phondata-manifest
"$PYTHON" "$EMR/tools/webidl_binder.py" espeakng_glue.idl glue
CXXFLAGS=(-O3 "-DESPEAK_DATA_PATH=\"$DATA_PATH\"" -I ./ -I ../ -I ../src/include/espeak-ng)
em++ "${CXXFLAGS[@]}" -c espeakng_glue.cpp -o espeakng_glue.o
em++ "${CXXFLAGS[@]}" \
  -flto=thin -s WASM=1 -s SINGLE_FILE=1 -s MALLOC=emmalloc -s FORCE_FILESYSTEM=1 -s ALLOW_MEMORY_GROWTH=1 \
  -s ALLOW_TABLE_GROWTH=1 -s ERROR_ON_UNDEFINED_SYMBOLS=0 -s MODULARIZE=1 -s EXPORT_ES6=1 \
  -s "EXPORTED_RUNTIME_METHODS=['addFunction', 'removeFunction', 'FS', 'HEAPU8', 'HEAP16']" \
  -s "EXPORTED_FUNCTIONS=['_malloc', '_free']" \
  espeakng_glue.o \
  ../build-emscripten/src/libespeak-ng/libespeak-ng.a \
  ../build-emscripten/src/ucd-tools/libucd.a \
  ../build-emscripten/src/speechPlayer/libspeechPlayer.a \
  --pre-js pre.js --pre-js espeakng_data_package.js --post-js glue.js --post-js post.js \
  -o espeak-ng.js

mkdir -p "$OUT"
cp espeak-ng.js espeak-ng.data "$OUT/"
cd "$OUT" && sha256sum espeak-ng.js espeak-ng.data
