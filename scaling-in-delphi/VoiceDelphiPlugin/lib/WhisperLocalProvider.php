<?php

namespace VoiceDelphiPlugin\Lib;

/**
 * STT provider using a self-hosted Whisper HTTP server.
 *
 * Compatible with:
 *   - ahmetoner/whisper-asr-webservice  (POST /asr)
 *   - openai/whisper served via FastAPI
 *
 * Required config key: whisper_local_url (e.g. http://localhost:9000)
 */
class WhisperLocalProvider extends SttProvider
{
    public function transcribe(string $filePath, string $fileName): ?string
    {
        $baseUrl = rtrim($this->config['whisper_local_url'] ?? 'http://localhost:9000', '/');
        $endpoint = $baseUrl . '/asr';

        $curl = curl_init($endpoint);
        curl_setopt_array($curl, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => [
                'audio_file'     => new \CURLFile($filePath, 'audio/webm', $fileName),
                'encode'         => 'true',
                'task'           => 'transcribe',
                'output'         => 'json',
            ],
            CURLOPT_TIMEOUT        => 120,
            // No auth by default; override below if token is configured
        ]);

        // Optional bearer token for secured local instances
        if (!empty($this->config['whisper_local_token'])) {
            curl_setopt($curl, CURLOPT_HTTPHEADER, [
                'Authorization: Bearer ' . $this->config['whisper_local_token'],
            ]);
        }

        $response = curl_exec($curl);
        $httpCode = curl_getinfo($curl, CURLINFO_HTTP_CODE);
        $error    = curl_error($curl);
        curl_close($curl);

        if ($error) {
            error_log('[VoiceDelphiPlugin] WhisperLocalProvider cURL error: ' . $error);
            return null;
        }

        if ($httpCode !== 200) {
            error_log('[VoiceDelphiPlugin] WhisperLocalProvider HTTP ' . $httpCode . ': ' . $response);
            return null;
        }

        // The ahmetoner/whisper-asr-webservice returns {"text": "...", ...}
        $data = json_decode($response, true);

        if (isset($data['text'])) {
            return trim($data['text']);
        }

        // Fallback: plain-text response
        if (is_string($response) && strlen($response) > 0) {
            return trim($response);
        }

        return null;
    }
}
