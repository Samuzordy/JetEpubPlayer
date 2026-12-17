# JetEpubPlayer

*[Read in English](README.md)*

Aplicativo web gratuito e de código aberto que narra livros EPUB sem DRM com síntese de voz, inteiramente no navegador.
Sem conta, sem servidor, sem APIs pagas: o livro não sai do seu aparelho. O português brasileiro é o idioma prioritário.

> **Situação:** beta pública **v0.9.0-beta** — **<https://jetepubplayer.vercel.app>**. Licenciado sob a
> **GPL-3.0-or-later** (veja [Licença](#licença)). Testes automatizados no Chrome do desktop; verificado manualmente
> pelo responsável no desktop e num iPhone 14 (nem todos os cenários foram testados; veja
> [docs/MOBILE_TESTING.md](docs/MOBILE_TESTING.md)).

## Funcionalidades

- Importar um EPUB do aparelho. Título, autor, capa e capítulos (na ordem do spine) são extraídos como texto puro.
- Reproduzir, pausar, parar, ±15 s, capítulo anterior/próximo, seletor de capítulo e barra de posição por trecho.
- Velocidade de 0,75× a 2×, volume, escolha de voz e de motor.
- Biblioteca local: livros e posição de leitura ficam no navegador (IndexedDB), e o app retoma de onde você parou.

## Motores de voz

| Motor | O que é | Download no primeiro uso | Observações |
|---|---|---|---|
| **Kokoro-82M** (padrão) | Voz neural local (ONNX Runtime Web, WASM ou WebGPU) | ~88 MB (CPU) ou ~310 MB (GPU) + ~0,5 MB por voz | Vozes `pf_dora`, `pm_alex`, `pm_santa`. Fonemas do português pelo eSpeak NG (empacotado, compilado do fonte em `vendor/espeak-ng/`). |
| **Pocket TTS** (experimental, **desligado na versão pública**) | Modelo português da Kyutai, ONNX int8, local | ~125 MB + ~6 MB por voz | Seis vozes com licença permissiva. As vozes vêm de falantes de inglês (sotaque). Só nos builds de desenvolvimento local; veja [Pocket TTS na versão pública](#pocket-tts-na-versão-pública). |
| **Voz do navegador** (alternativa) | Web Speech API | nenhum | Vozes do sistema/navegador; algumas usam serviços online do fornecedor. Retomada e ±15 s são aproximados (por frase). |

Os modelos são baixados do Hugging Face em revisões fixas, conferidos pelo SHA-256 e guardados na Cache Storage do
navegador. Só um modelo neural fica carregado por vez.

## Requisitos de hardware

Os motores neurais pedem um aparelho razoavelmente rápido. Medido num desktop (Ryzen 7 5700X, Chrome, CPU/WASM, 4
threads): Kokoro e Pocket TTS geram áudio a cerca de duas vezes o tempo real (carga ≈ 50% a 1×; ≈ 93% no Pocket a 2×),
com 250–600 MB de memória. Em aparelhos mais lentos pode haver pausas entre trechos; o app avisa e sugere reduzir a
velocidade ou usar a voz do navegador.

- **Melhor resultado:** Chrome ou Edge recentes no desktop, por HTTPS (ou `localhost`), para ter multithread, Cache
  Storage e WebGPU.
- **iPhone/Safari:** a beta foi verificada manualmente num iPhone 14 e considerada satisfatória para uma primeira
  versão, mas o roteiro completo não foi registrado. Espere geração mais lenta, reprodução em segundo plano e com a tela
  bloqueada dependentes do iOS, e volume controlado só pelos botões do aparelho. Veja
  [docs/MOBILE_TESTING.md](docs/MOBILE_TESTING.md).

## Executar localmente

Requisitos: Node.js 22 e npm.

```sh
npm ci
npm run dev          # http://localhost:5173
npm run dev:https    # HTTPS com certificado autoassinado, para testar no celular pela rede local
```

Outros scripts:

```sh
npm run fixtures:fetch   # baixa fixtures de teste de terceiros que não ficam no Git (revisão fixa, SHA-256 conferido)
npm run test             # testes unitários e de componentes (Vitest)
npm run lint             # ESLint
npm run build            # checagem de tipos e build de produção em dist/ (versão pública: Pocket TTS desligado)
npm run check:release    # confere o dist/: Pocket TTS ausente, licenças e fonte do eSpeak NG presentes, link do fonte
npm run preview          # serve dist/ com os cabeçalhos de segurança de produção
npm run smoke            # teste de fumaça ponta a ponta no Chrome instalado (playwright-core)
npm run bench:narration  # benchmark longo de narração (baixa os modelos; veja o cabeçalho do script)
```

`smoke` e `bench:narration` usam o Google Chrome instalado (`CHROME_PATH` para outro caminho) e apenas livros sintéticos.
Sem `npm run fixtures:fetch`, os testes do Pocket TTS que dependem do tokenizador são pulados localmente (o CI sempre
baixa).

### Pocket TTS na versão pública

Os cards de modelo da Kyutai trazem um aviso de "uso proibido" ao lado da licença CC BY 4.0. Não foi avaliado se esse
aviso vincula juridicamente, por isso o projeto não presume autorização para redistribuir arquivos da Kyutai nem para
oferecer o motor publicamente: o build de produção (`npm run build`) deixa o Pocket TTS fora do bundle (sem worker e
sem download de modelo ou vozes), e nenhum arquivo da Kyutai fica neste repositório. A implementação está intacta e
ligada no `npm run dev` e nos testes. Para gerar um build com ele, para avaliação local:
`VITE_ENABLE_POCKET=true npm run build`.

## Privacidade e armazenamento local

- O EPUB é lido no navegador. O texto nunca é enviado, registrado em log nem mandado a servidor algum deste app. Não há
  telemetria.
- Acessos à rede: o próprio app e os arquivos de modelo/voz de `huggingface.co` (revisões fixas, sem login, sem dados do
  livro). Vozes do navegador podem usar serviços online do fornecedor do navegador ou do sistema, conforme a voz.
- Livros, capas e posições ficam no IndexedDB; preferências no localStorage; modelos na Cache Storage. O áudio gerado
  nunca é guardado.
- Tudo fica **neste navegador, neste aparelho**. Limpar os dados do site apaga a biblioteca e o progresso.

## Segurança

- EPUBs são conteúdo não confiável: o texto é extraído com parsers inertes, scripts nunca rodam, recursos externos nunca
  são carregados e o arquivo é conferido quanto a tamanho e taxa de compressão (ZIP bombs) antes da leitura.
- Os cabeçalhos de produção (`vercel.json`, gerado a partir de `security-headers.json`) definem uma Content Security
  Policy restrita, isolamento de origem (COOP/COEP, necessário para WASM multithread), `nosniff`, `no-referrer` e uma
  Permissions-Policy restritiva.

## Publicar na Vercel

O app é um site estático: framework **Vite**, comando `npm run build`, diretório `dist`, sem variáveis de ambiente na
produção (não defina `VITE_ENABLE_POCKET` nela).

A instância pública usa a integração Git da Vercel: cada push em `main` gera e publica a **produção**
(<https://jetepubplayer.vercel.app>, pública); pushes em outras branches criam deploys de **prévia**. As prévias usam
`VITE_ENABLE_POCKET=true` (só no ambiente Preview) e ficam protegidas pela Vercel Authentication (proteção
"standard"), visíveis só para o dono do projeto. Só faça push em `main` depois de o CI passar numa branch ou pull
request. Deploy manual a partir de um commit local limpo: O `vercel.json` traz os cabeçalhos de segurança; mantenha-o igual ao
`security-headers.json` (um teste confere). O rodapé aponta para o código-fonte do commit exato do build (GPL-3.0 §6),
então publique só a partir de um commit limpo e já enviado ao GitHub:

```sh
npm ci && npm run fixtures:fetch && npm run lint && npm run test
npx vercel pull --environment=preview
npx vercel build --target=preview      # sempre com o target: o padrão é produção
VITE_ENABLE_POCKET=true npm run check:release -- --require-commit
npx vercel deploy --prebuilt           # deploy de prévia; confira "target preview" no vercel inspect
```

Depois de um deploy, confira sem login: o domínio de produção responde 200 e toda URL de prévia redireciona para o
login da Vercel (302).

Confira as condições vigentes do plano da Vercel antes de publicar.

## Contribuir

Veja [CONTRIBUTING.md](CONTRIBUTING.md). Em resumo: commits pequenos, `npm run lint && npm run test && npm run build`
devem passar, nunca versionar livros EPUB (só as fixtures sintéticas) e o texto do livro nunca sai do navegador.

## Licença

- **Este projeto:** [GNU General Public License v3.0 ou posterior](LICENSE) (`GPL-3.0-or-later`).
- **Software e modelos de terceiros:** veja [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md), também com link no app.
  Cada componente mantém sua própria licença.
- **eSpeak NG:** o build WebAssembly é compilado por este projeto. O código-fonte correspondente completo (arquivo
  oficial do fonte, patch, script de build, ferramentas e checksums) está em
  [vendor/espeak-ng/](vendor/espeak-ng/README.md) e o app o serve em `/licenses/espeak-ng/`. Para recompilar, veja
  `vendor/espeak-ng/build.sh`.

## Créditos

- [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), de hexgrad (Apache-2.0), export ONNX de
  [onnx-community](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX).
- Pocket TTS, da [Kyutai](https://huggingface.co/kyutai) (CC BY 4.0), export ONNX de
  [KevinAHM](https://huggingface.co/KevinAHM/pocket-tts-onnx); vozes do corpus VCTK (Universidade de Edimburgo,
  CC BY 4.0), de Alba MacKenna (CC BY 4.0) e dos acervos voice-donations e voice-zero (CC0). Este app altera os grafos
  ONNX em memória (cache KV dinâmico) e normaliza o texto de entrada.
- [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (GPL-3.0-or-later), com o porte Emscripten do
  [fork Echogarden](https://github.com/echogarden-project/espeak-ng).
- [ONNX Runtime Web](https://onnxruntime.ai/), [EPUB.js](https://github.com/futurepress/epub.js),
  [React](https://react.dev/), [idb](https://github.com/jakearchibald/idb).
