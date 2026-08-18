# External Source Register

Accessed 2026-08-18. These primary sources support technology and payment assertions in the preserved first draft. They are evidence anchors, not endorsements or substitutes for benchmark, counsel, or commercial validation.

## Speech pipeline

- [faster-whisper](https://github.com/SYSTRAN/faster-whisper) — MIT-licensed CTranslate2 implementation, batched inference, word timestamps, and VAD integration.
- [WhisperX](https://github.com/m-bain/whisperX) — BSD-2-Clause alignment, word-level timestamps, diarization integration, and faster-whisper backend.
- [pyannote speaker-diarization-community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) — offline diarization pipeline, model-access conditions, and published benchmark context.
- [whisper.cpp](https://github.com/ggml-org/whisper.cpp) — MIT-licensed local inference across CPU, Apple Silicon, CUDA, Vulkan, ROCm, OpenVINO, and other platforms.
- [NVIDIA Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) — CC-BY-4.0 model card, European-language coverage, timestamps, and throughput claims.

The product decision is to benchmark these on a rights-cleared golden corpus. Repository claims are not treated as measured Soverain performance.

## Connected commerce

- [Stripe Connect charges](https://docs.stripe.com/connect/charges) — account and charge models, including direct charges on connected accounts.
- [Stripe application fees](https://docs.stripe.com/connect/marketplace/tasks/app-fees) — collection and refund behavior for application fees.
- [Stripe Connect risk management](https://docs.stripe.com/connect/risk-management) — platform and connected-account risk considerations.

The product decision is creator-as-merchant for the managed pilot, subject to counsel, contract, provider account configuration, and observed operating reality. An API shape does not settle legal merchant status by itself.
