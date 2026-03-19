<?php

namespace VoiceDelphiPlugin\Lib;

class SttProviderFactory
{
    /**
     * @param string $provider  'whisper_api' | 'whisper_local'
     * @param array  $config    Plugin config array
     */
    public static function create(string $provider, array $config): SttProvider
    {
        return match ($provider) {
            'whisper_local' => new WhisperLocalProvider($config),
            default         => new WhisperApiProvider($config),
        };
    }
}
