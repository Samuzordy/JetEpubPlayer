# Fixtures do Pocket TTS

- `pocket-pt-tokens.json`: frases e os ids gerados pela biblioteca oficial `sentencepiece` (Python) com o tokenizador
  do modelo português do Pocket TTS. Textos: frases escritas para o projeto e trechos de *Dom Casmurro* (Machado de
  Assis, domínio público).
- O tokenizador em si (`tokenizer.model`, Kyutai, CC BY 4.0) **não é versionado** (Etapa 5: o projeto não redistribui
  arquivos da Kyutai enquanto o aviso de "uso proibido" não for avaliado juridicamente). `npm run fixtures:fetch` o
  baixa para `.local/fixtures/pocket-pt-tokenizer.model`, de `KevinAHM/pocket-tts-onnx@58a6d00`
  (`onnx/portuguese/tokenizer.model`, SHA-256 `3aa51309c55f1147…`, idêntico ao de
  `kyutai/pocket-tts-without-voice-cloning`). Sem ele, os testes que dependem do tokenizador são pulados com aviso,
  exceto no CI, que sempre o baixa.
