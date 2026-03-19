<?php

namespace VoiceDelphiPlugin\Lib;

/**
 * STT provider using the OpenAI Whisper API.
 *
 * Required config key: openai_api_key
 */
class WhisperApiProvider extends SttProvider
{
    private const ENDPOINT = 'https://api.openai.com/v1/audio/transcriptions';
    private const MODEL    = 'whisper-1';

    public function transcribe(string $filePath, string $fileName): ?string
    {
        $apiKey = $this->config['openai_api_key'] ?? '';

        if (empty($apiKey)) {
            error_log('[VoiceDelphiPlugin] WhisperApiProvider: openai_api_key is not configured.');
            return null;
        }

        $mimeType = $this->detectMimeType($filePath, $fileName);

        $curl = curl_init(self::ENDPOINT);
        curl_setopt_array($curl, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_HTTPHEADER     => [
                'Authorization: Bearer ' . $apiKey,
            ],
            CURLOPT_POSTFIELDS     => [
                'file'           => new \CURLFile($filePath, $mimeType, $fileName),
                'model'          => self::MODEL,
                'response_format' => 'json',
            ],
            CURLOPT_TIMEOUT        => 60,
        ]);

        $response = curl_exec($curl);
        $httpCode = curl_getinfo($curl, CURLINFO_HTTP_CODE);
        $error    = curl_error($curl);
        curl_close($curl);

        if ($error) {
            error_log('[VoiceDelphiPlugin] WhisperApiProvider cURL error: ' . $error);
            return null;
        }

        if ($httpCode !== 200) {
            error_log('[VoiceDelphiPlugin] WhisperApiProvider HTTP ' . $httpCode . ': ' . $response);
            return null;
        }

        $data = json_decode($response, true);
        return $data['text'] ?? null;
    }

    private function detectMimeType(string $filePath, string $fileName): string
    {
        $ext = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
        $map = [
            'webm' => 'audio/webm',
            'ogg'  => 'audio/ogg',
            'wav'  => 'audio/wav',
            'mp4'  => 'audio/mp4',
            'm4a'  => 'audio/mp4',
            'mp3'  => 'audio/mpeg',
        ];

        if (isset($map[$ext])) {
            return $map[$ext];
        }

        // Fallback: let PHP detect
        if (function_exists('mime_content_type')) {
            return mime_content_type($filePath) ?: 'audio/webm';
        }

        return 'audio/webm';
    }
}
