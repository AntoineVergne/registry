<?php

namespace VoiceDelphiPlugin\Lib;

/**
 * Abstract interface for Speech-to-Text providers.
 *
 * Implementations: WhisperApiProvider, WhisperLocalProvider
 */
abstract class SttProvider
{
    protected array $config;

    public function __construct(array $config)
    {
        $this->config = $config;
    }

    /**
     * Transcribe an audio file to text.
     *
     * @param string $filePath  Absolute path to the temporary audio file.
     * @param string $fileName  Original file name (used to infer MIME type).
     * @return string|null      Transcribed text, or null on failure.
     */
    abstract public function transcribe(string $filePath, string $fileName): ?string;

    /**
     * Supported audio MIME types for client-side validation.
     *
     * @return string[]
     */
    public function supportedMimeTypes(): array
    {
        return ['audio/webm', 'audio/ogg', 'audio/wav', 'audio/mp4', 'audio/mpeg'];
    }
}
