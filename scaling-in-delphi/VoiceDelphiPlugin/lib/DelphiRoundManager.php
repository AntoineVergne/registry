<?php

namespace VoiceDelphiPlugin\Lib;

/**
 * DelphiRoundManager — tracks and advances per-participant round state.
 */
class DelphiRoundManager
{
    private int    $surveyId;
    private string $token;
    private ?array $state = null;

    public function __construct(int $surveyId, string $token)
    {
        $this->surveyId = $surveyId;
        $this->token    = $token;
    }

    public function getCurrentRound(): int
    {
        return (int) ($this->loadState()['current_round'] ?? 1);
    }

    public function getCompletedRounds(): array
    {
        $raw = $this->loadState()['completed_rounds'] ?? '[]';
        return json_decode($raw, true) ?: [];
    }

    public function markRoundComplete(int $round): void
    {
        $completed   = $this->getCompletedRounds();
        $completed[] = $round;
        $completed   = array_unique($completed);

        \Yii::app()->db->createCommand("
            UPDATE {{delphi_round_state}}
               SET completed_rounds = :completed
             WHERE survey_id = :sid AND token = :token
        ")->execute([
            ':completed' => json_encode(array_values($completed)),
            ':sid'       => $this->surveyId,
            ':token'     => $this->token,
        ]);

        $this->state = null; // invalidate cache
    }

    public function advanceRound(): void
    {
        $current = $this->getCurrentRound();
        $next    = $current + 1;

        \Yii::app()->db->createCommand("
            INSERT INTO {{delphi_round_state}} (survey_id, token, current_round)
            VALUES (:sid, :token, :round)
            ON DUPLICATE KEY UPDATE current_round = :round
        ")->execute([
            ':sid'   => $this->surveyId,
            ':token' => $this->token,
            ':round' => $next,
        ]);

        $this->state = null;
    }

    /**
     * Retrieve the participant's answer for a question in a previous round.
     * Looks first in partial_answers, then in LimeSurvey's survey_$sid table.
     */
    public function getPreviousAnswer(int $qid, int $round): ?string
    {
        // Check autosave / partial answers table first
        $row = \Yii::app()->db->createCommand("
            SELECT answer FROM {{delphi_partial_answers}}
             WHERE survey_id = :sid AND qid = :qid AND token = :token AND round = :round
             LIMIT 1
        ")->queryRow(true, [
            ':sid'   => $this->surveyId,
            ':qid'   => $qid,
            ':token' => $this->token,
            ':round' => $round,
        ]);

        if ($row) {
            return $row['answer'];
        }

        // Fallback: look in the transcript (voice answer)
        $row = \Yii::app()->db->createCommand("
            SELECT transcript FROM {{delphi_transcripts}}
             WHERE survey_id = :sid AND qid = :qid AND token = :token AND round = :round
             LIMIT 1
        ")->queryRow(true, [
            ':sid'   => $this->surveyId,
            ':qid'   => $qid,
            ':token' => $this->token,
            ':round' => $round,
        ]);

        return $row['transcript'] ?? null;
    }

    // -----------------------------------------------------------------------

    private function loadState(): array
    {
        if ($this->state !== null) {
            return $this->state;
        }

        $row = \Yii::app()->db->createCommand("
            SELECT * FROM {{delphi_round_state}}
             WHERE survey_id = :sid AND token = :token
             LIMIT 1
        ")->queryRow(true, [':sid' => $this->surveyId, ':token' => $this->token]);

        if (!$row) {
            // Bootstrap the record
            \Yii::app()->db->createCommand("
                INSERT IGNORE INTO {{delphi_round_state}} (survey_id, token, current_round)
                VALUES (:sid, :token, 1)
            ")->execute([':sid' => $this->surveyId, ':token' => $this->token]);

            $row = ['current_round' => 1, 'completed_rounds' => '[]'];
        }

        $this->state = $row;
        return $this->state;
    }
}
