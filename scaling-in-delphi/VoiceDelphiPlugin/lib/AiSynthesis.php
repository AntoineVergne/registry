<?php

namespace VoiceDelphiPlugin\Lib;

/**
 * AiSynthesis — generates and caches AI-driven thematic summaries
 * from Round N responses, ready to display in Round N+1.
 *
 * Uses any OpenAI-compatible LLM endpoint.
 */
class AiSynthesis
{
    private string $apiUrl;
    private string $apiKey;
    private string $model;

    // System prompt that guides anonymised, thematic synthesis
    private const SYSTEM_PROMPT = <<<PROMPT
You are an expert facilitator synthesising expert responses for a Delphi study on democratic innovations.

Your task: read the anonymised expert responses below and produce a concise synthesis that:
1. Identifies 2–4 key themes or patterns.
2. Notes areas of convergence (where experts broadly agree).
3. Notes areas of divergence or tension (where experts disagree or highlight different concerns).
4. Includes 2–3 representative (paraphrased, anonymised) excerpts to illustrate key points.

Tone: academic, neutral, concise (aim for 200–300 words).
Language: match the language of the responses.
Do NOT include any personal identifiers.
PROMPT;

    public function __construct(array $config)
    {
        $this->apiUrl = rtrim($config['api_url'] ?? 'https://api.openai.com/v1', '/');
        $this->apiKey = $config['api_key'] ?? '';
        $this->model  = $config['model']   ?? 'gpt-4o';
    }

    /**
     * Generate a synthesis text from an array of response strings.
     *
     * @param string[] $responses  Anonymised Round 1 responses for one question.
     * @return string|null
     */
    public function generate(array $responses): ?string
    {
        if (empty($responses)) {
            return null;
        }

        if (empty($this->apiKey)) {
            error_log('[VoiceDelphiPlugin] AiSynthesis: LLM API key is not configured.');
            return null;
        }

        $numbered = implode("\n\n", array_map(
            fn($i, $r) => "Response " . ($i + 1) . ":\n" . trim($r),
            array_keys($responses),
            $responses
        ));

        $payload = [
            'model'    => $this->model,
            'messages' => [
                ['role' => 'system', 'content' => self::SYSTEM_PROMPT],
                ['role' => 'user',   'content' => $numbered],
            ],
            'temperature' => 0.3,
            'max_tokens'  => 600,
        ];

        $curl = curl_init($this->apiUrl . '/chat/completions');
        curl_setopt_array($curl, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_HTTPHEADER     => [
                'Authorization: Bearer ' . $this->apiKey,
                'Content-Type: application/json',
            ],
            CURLOPT_POSTFIELDS     => json_encode($payload),
            CURLOPT_TIMEOUT        => 90,
        ]);

        $response = curl_exec($curl);
        $httpCode = curl_getinfo($curl, CURLINFO_HTTP_CODE);
        $error    = curl_error($curl);
        curl_close($curl);

        if ($error) {
            error_log('[VoiceDelphiPlugin] AiSynthesis cURL error: ' . $error);
            return null;
        }

        if ($httpCode !== 200) {
            error_log('[VoiceDelphiPlugin] AiSynthesis HTTP ' . $httpCode . ': ' . $response);
            return null;
        }

        $data = json_decode($response, true);
        return $data['choices'][0]['message']['content'] ?? null;
    }

    // -----------------------------------------------------------------------
    // Cache helpers (uses {{delphi_synthesis}} table)
    // -----------------------------------------------------------------------

    public static function getCached(int $surveyId, int $qid, int $round): ?string
    {
        $row = \Yii::app()->db->createCommand("
            SELECT synthesis FROM {{delphi_synthesis}}
            WHERE survey_id = :sid AND qid = :qid AND round = :round
            LIMIT 1
        ")->queryRow(true, [':sid' => $surveyId, ':qid' => $qid, ':round' => $round]);

        return $row['synthesis'] ?? null;
    }

    public static function cache(int $surveyId, int $qid, int $round, string $text): void
    {
        \Yii::app()->db->createCommand("
            INSERT INTO {{delphi_synthesis}} (survey_id, qid, round, synthesis)
            VALUES (:sid, :qid, :round, :text)
            ON DUPLICATE KEY UPDATE synthesis = :text, generated_at = NOW()
        ")->execute([
            ':sid'   => $surveyId,
            ':qid'   => $qid,
            ':round' => $round,
            ':text'  => $text,
        ]);
    }
}
