<?php

namespace VoiceDelphiPlugin\Lib;

/**
 * AudioStorage — stores raw audio files outside the web root.
 *
 * Files are stored as: {basePath}/{surveyId}/{qid}/{token}_{timestamp}.webm
 * The filename contains no PII beyond the opaque token.
 */
class AudioStorage
{
    private string $basePath;

    public function __construct(string $basePath)
    {
        $this->basePath = rtrim($basePath, '/');
    }

    /**
     * Move the uploaded temp file to permanent storage.
     *
     * @return string|null Stored file path, or null on failure.
     */
    public function store(string $tmpPath, int $surveyId, int $qid, string $token): ?string
    {
        $dir = sprintf('%s/%d/%d', $this->basePath, $surveyId, $qid);

        if (!is_dir($dir) && !mkdir($dir, 0750, true)) {
            error_log('[VoiceDelphiPlugin] AudioStorage: failed to create directory ' . $dir);
            return null;
        }

        $filename  = sprintf('%s_%d.webm', substr(hash('sha256', $token), 0, 16), time());
        $destPath  = $dir . '/' . $filename;

        if (!move_uploaded_file($tmpPath, $destPath)) {
            // Fallback for non-uploaded files (e.g. during tests)
            if (!copy($tmpPath, $destPath)) {
                error_log('[VoiceDelphiPlugin] AudioStorage: failed to store file at ' . $destPath);
                return null;
            }
        }

        return $destPath;
    }

    /**
     * Delete all audio for a token (GDPR right to erasure).
     */
    public function deleteForToken(string $token, int $surveyId): void
    {
        $pattern = sprintf('%s/%d/*/*%s*', $this->basePath, $surveyId, substr(hash('sha256', $token), 0, 16));
        foreach (glob($pattern) as $file) {
            @unlink($file);
        }
    }
}
