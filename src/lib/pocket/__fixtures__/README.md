# Fixtures do Pocket TTS

- `pocket-pt-tokenizer.model`: tokenizador SentencePiece do modelo português do Pocket TTS (Kyutai), licença
  CC BY 4.0. Origem: `kyutai/pocket-tts-without-voice-cloning`, `languages/portuguese/tokenizer.model`
  (revisão `d29db7978e464fb90cb3359ee0c69a273b9142cc`; idêntico ao do export ONNX
  `KevinAHM/pocket-tts-onnx@58a6d00`, SHA-256 `3aa51309c55f1147…`). Usado só nos testes; o app baixa o
  arquivo do Hugging Face.
- `pocket-pt-tokens.json`: frases e os ids gerados pela biblioteca oficial `sentencepiece` (Python) com esse
  modelo. Textos: frases escritas para o projeto e trechos de *Dom Casmurro* (Machado de Assis, domínio público).
