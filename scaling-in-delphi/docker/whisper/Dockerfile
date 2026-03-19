# =============================================================================
# Self-Hosted Whisper ASR Web Service
# Based on: https://github.com/ahmetoner/whisper-asr-webservice
#
# Build:  docker build -t whisper-asr -f docker/whisper/Dockerfile .
# Run:    docker run -p 9000:9000 whisper-asr
# =============================================================================

FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# System dependencies for audio processing
RUN apt-get update && apt-get install -y --no-install-recommends \
        ffmpeg \
        libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install whisper-asr-webservice
RUN pip install --no-cache-dir \
        openai-whisper \
        fastapi \
        uvicorn[standard] \
        python-multipart \
        soundfile \
        numpy

# Copy the minimal ASR server
COPY docker/whisper/asr_server.py /app/asr_server.py

# Pre-download the model at build time (avoids cold-start latency)
# Change MODEL_NAME to: tiny, base, small, medium, large-v3
ARG MODEL_NAME=base
ENV WHISPER_MODEL=${MODEL_NAME}
RUN python -c "import whisper; whisper.load_model('${MODEL_NAME}')"

EXPOSE 9000

HEALTHCHECK --interval=30s --timeout=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:9000/health')"

CMD ["uvicorn", "asr_server:app", "--host", "0.0.0.0", "--port", "9000"]
