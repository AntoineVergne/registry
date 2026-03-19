"""
asr_server.py — minimal Whisper ASR HTTP server.

Endpoints:
  POST /asr          — transcribe uploaded audio file
  GET  /health       — health check

Compatible with the VoiceDelphiPlugin WhisperLocalProvider.
"""

import os
import tempfile
from pathlib import Path

import whisper
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse

MODEL_NAME = os.getenv("WHISPER_MODEL", "base")

app = FastAPI(title="Whisper ASR", version="1.0.0")

# Load model once at startup
print(f"[ASR] Loading Whisper model '{MODEL_NAME}'…")
model = whisper.load_model(MODEL_NAME)
print("[ASR] Model ready.")


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_NAME}


@app.post("/asr")
async def transcribe(
    audio_file: UploadFile = File(...),
    task: str = Form("transcribe"),
    language: str = Form(None),
    output: str = Form("json"),
):
    suffix = Path(audio_file.filename or "audio.webm").suffix or ".webm"

    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(await audio_file.read())
        tmp_path = tmp.name

    try:
        options = {"task": task}
        if language:
            options["language"] = language

        result = model.transcribe(tmp_path, **options)
        text   = result.get("text", "").strip()
    finally:
        os.unlink(tmp_path)

    if output == "json":
        return JSONResponse({"text": text, "language": result.get("language", "")})

    # plain text fallback
    from fastapi.responses import PlainTextResponse
    return PlainTextResponse(text)
