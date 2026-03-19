# scaling-in-delphi

**Voice-Enabled AI-Driven Multi-Round Delphi Platform for Scaling Democratic Innovations**

A LimeSurvey plugin that turns any LimeSurvey installation into a structured Delphi elicitation tool — with voice input, per-participant round management, and AI-generated synthesis between rounds.

---

## Features

| Feature | Description |
|---|---|
| **Voice input** | In-browser recording via MediaRecorder API; transcribed by Whisper (API or self-hosted) |
| **Multi-round Delphi** | Configurable number of rounds; per-participant state tracked in DB |
| **AI synthesis** | Between rounds, an LLM aggregates responses into anonymised thematic summaries |
| **Round 2 reflection** | Participants see the synthesis and their Round 1 answer before revising |
| **Autosave** | Answers saved every 10 s and on blur; survives page reloads |
| **Mobile-first** | Responsive CSS; large touch targets; no native-app required |
| **GDPR-ready** | Audio storage opt-in; tokens are opaque; no PII in synthesis |
| **Configurable STT** | Switch between OpenAI Whisper API and self-hosted Whisper without code changes |

---

## Delphi Structure

The platform covers **five democratic-innovation dimensions**, each with four question types:

1. **Inclusiveness**
2. **Integrity**
3. **Effectiveness**
4. **Continuity**
5. **Learning & Feedback**

Each dimension has four question types: *Current state · Optimize · Add · Rethink*

---

## Requirements

- LimeSurvey ≥ 6.0 (self-hosted)
- PHP ≥ 8.1
- MySQL / MariaDB
- An OpenAI API key **or** a self-hosted Whisper instance

---

## Quick Start (Docker)

```bash
cp .env.example .env
# Edit .env — set DB_PASSWORD, LS_ADMIN_PASSWORD, OPENAI_API_KEY

# LimeSurvey + DB only (Whisper API mode):
docker compose -f docker/docker-compose.yml up -d

# With self-hosted Whisper (GPU optional):
docker compose -f docker/docker-compose.yml --profile whisper up -d
```

LimeSurvey will be available at **http://localhost:8080**.

---

## Manual Installation

1. **Copy the plugin** into your LimeSurvey `plugins/` directory:
   ```
   plugins/
   └── VoiceDelphiPlugin/
       ├── VoiceDelphiPlugin.php
       ├── config.xml
       ├── lib/
       ├── views/
       └── assets/
   ```

2. In LimeSurvey Admin → **Configuration → Plugin Manager**, find `VoiceDelphiPlugin` and click **Activate**.

3. Click **Settings** and configure:
   - STT provider (`whisper_api` or `whisper_local`)
   - OpenAI API key (or Whisper local URL)
   - LLM model and API key for synthesis
   - Maximum rounds (default: 2)

4. The plugin creates the required database tables automatically on activation.

---

## Plugin Settings Reference

| Setting | Default | Description |
|---|---|---|
| `stt_provider` | `whisper_api` | `whisper_api` or `whisper_local` |
| `openai_api_key` | — | OpenAI key for Whisper API + synthesis |
| `whisper_local_url` | `http://localhost:9000` | Self-hosted Whisper base URL |
| `llm_api_url` | `https://api.openai.com/v1` | Any OpenAI-compatible endpoint |
| `llm_api_key` | — | Separate key for synthesis (optional) |
| `llm_model` | `gpt-4o` | Model used for synthesis |
| `store_audio` | `0` | Store raw audio alongside transcripts |
| `audio_storage_path` | `/var/limesurvey/audio` | Server path for audio files |
| `max_rounds` | `2` | Number of Delphi rounds |
| `synthesis_min_responses` | `3` | Minimum Round 1 responses before synthesis |

---

## Self-Hosted Whisper

The included Docker image is based on [openai/whisper](https://github.com/openai/whisper) served via FastAPI.

```bash
# Build with the 'base' model (fastest, ~74 MB)
docker build --build-arg MODEL_NAME=base -t whisper-asr -f docker/whisper/Dockerfile .
docker run -p 9000:9000 whisper-asr

# Test
curl -F "audio_file=@test.webm" http://localhost:9000/asr
```

Available models: `tiny` · `base` · `small` · `medium` · `large-v3`

---

## GDPR Compliance

- Participant tokens are opaque random strings — no PII is stored in plugin tables.
- Transcripts are stored per token/question/round; no names or emails.
- Audio storage is **disabled by default**; enable only with explicit participant consent (consent checkbox provided in `consent_intro.twig`).
- AI synthesis explicitly instructs the LLM to exclude personal identifiers.
- Use `AudioStorage::deleteForToken()` to honour right-to-erasure requests.

---

## Project Structure

```
scaling-in-delphi/
├── VoiceDelphiPlugin/
│   ├── VoiceDelphiPlugin.php     # Main plugin (LimeSurvey PluginBase)
│   ├── config.xml                # Plugin metadata & settings
│   ├── lib/
│   │   ├── SttProvider.php       # Abstract STT interface
│   │   ├── SttProviderFactory.php
│   │   ├── WhisperApiProvider.php
│   │   ├── WhisperLocalProvider.php
│   │   ├── AiSynthesis.php       # LLM synthesis + DB cache
│   │   ├── DelphiRoundManager.php
│   │   └── AudioStorage.php
│   ├── views/
│   │   ├── voice_recorder.twig
│   │   ├── synthesis_block.twig
│   │   └── consent_intro.twig
│   └── assets/
│       ├── js/
│       │   ├── voice-recorder.js
│       │   └── delphi-nav.js
│       └── css/
│           └── delphi.css
├── sql/
│   └── 001_create_delphi_tables.sql
├── docker/
│   ├── docker-compose.yml
│   └── whisper/
│       ├── Dockerfile
│       └── asr_server.py
├── .env.example
└── README.md
```

---

## License

MIT © AntoineVergne
