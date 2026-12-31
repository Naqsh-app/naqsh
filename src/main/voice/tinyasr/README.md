# TinyASR

`tinyasr.wasm` turns speech into text. It is built from the unchanged source of [TinyASR](https://github.com/dkaraush/tinyasr), commit
`c2e03f26442ab2e4b9e14c3919a85eede2f86d84`, under the [Apache License 2.0](LICENSE).

- Build it yourself: `bash scripts/build-tinyasr.sh`
- SHA-256: `d05b92e3c5aae0ee6b7d2d3f143854ef6cd1a2e5cb210a4fa10445bf58a2e056`

The speech models are not in this folder. NAQSH downloads one when you choose it in Settings, from
[Hugging Face](https://huggingface.co/TelegramMessenger/TinyASR) at a fixed version, and checks it. They were trained mostly on
[YODAS](https://huggingface.co/datasets/espnet/yodas3) (CC BY 3.0). They come with Silero VAD (MIT), which finds where somebody speaks.
