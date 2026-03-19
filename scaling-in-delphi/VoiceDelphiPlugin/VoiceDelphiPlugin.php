<?php
/**
 * VoiceDelphiPlugin — LimeSurvey plugin
 *
 * Voice-Enabled AI-Driven Multi-Round Delphi Platform
 * for Scaling Democratic Innovations (Scaling In).
 *
 * @author  AntoineVergne
 * @license MIT
 * @version 1.0.0
 */

use VoiceDelphiPlugin\Lib\SttProviderFactory;
use VoiceDelphiPlugin\Lib\AiSynthesis;
use VoiceDelphiPlugin\Lib\DelphiRoundManager;
use VoiceDelphiPlugin\Lib\AudioStorage;

class VoiceDelphiPlugin extends PluginBase
{
    static protected $description = 'Voice-Enabled AI-Driven Multi-Round Delphi Platform for Scaling Democratic Innovations';
    static protected $name        = 'VoiceDelphiPlugin';

    protected $storage = 'DbStorage';

    // -----------------------------------------------------------------------
    // Lifecycle
    // -----------------------------------------------------------------------

    public function init(): void
    {
        // Survey rendering
        $this->subscribe('beforeQuestionRender');
        $this->subscribe('beforeSurveyPage');
        $this->subscribe('afterSurveyComplete');

        // AJAX endpoints
        $this->subscribe('newDirectRequest');

        // Admin
        $this->subscribe('beforeActivate');
        $this->subscribe('afterDeactivate');
    }

    // -----------------------------------------------------------------------
    // Event: beforeActivate — run DB migrations
    // -----------------------------------------------------------------------

    public function beforeActivate(): void
    {
        $this->runMigrations();
    }

    public function afterDeactivate(): void
    {
        // Intentionally leave data intact on deactivation.
    }

    // -----------------------------------------------------------------------
    // Event: beforeSurveyPage — inject assets, determine current round
    // -----------------------------------------------------------------------

    public function beforeSurveyPage(): void
    {
        $event    = $this->getEvent();
        $surveyId = (int) $event->get('surveyId');

        if (!$this->isDelphiSurvey($surveyId)) {
            return;
        }

        // Inject CSS
        $cssUrl = $this->getAssetUrl('css/delphi.css');
        App()->getClientScript()->registerCssFile($cssUrl);

        // Inject JS
        $voiceJs = $this->getAssetUrl('js/voice-recorder.js');
        $navJs   = $this->getAssetUrl('js/delphi-nav.js');
        App()->getClientScript()->registerScriptFile($voiceJs, CClientScript::POS_END);
        App()->getClientScript()->registerScriptFile($navJs, CClientScript::POS_END);

        // Pass configuration to JS
        $ajaxUrl   = $this->getAjaxBaseUrl($surveyId);
        $roundMgr  = new DelphiRoundManager($surveyId, $this->getParticipantToken());
        $roundNum  = $roundMgr->getCurrentRound();

        $jsConfig = json_encode([
            'ajaxBase'    => $ajaxUrl,
            'currentRound' => $roundNum,
            'maxRounds'   => (int) $this->get('max_rounds', null, null, 2),
        ]);
        App()->getClientScript()->registerScript(
            'delphi_config',
            "window.DelphiConfig = {$jsConfig};",
            CClientScript::POS_HEAD
        );
    }

    // -----------------------------------------------------------------------
    // Event: beforeQuestionRender — inject voice recorder + Round 2 synthesis
    // -----------------------------------------------------------------------

    public function beforeQuestionRender(): void
    {
        $event    = $this->getEvent();
        $surveyId = (int) $event->get('surveyId');

        if (!$this->isDelphiSurvey($surveyId)) {
            return;
        }

        $qid      = (int) $event->get('qid');
        $token    = $this->getParticipantToken();
        $roundMgr = new DelphiRoundManager($surveyId, $token);
        $round    = $roundMgr->getCurrentRound();

        // Append voice recorder widget
        $recorderHtml = $this->renderView('voice_recorder', [
            'qid'         => $qid,
            'surveyId'    => $surveyId,
            'round'       => $round,
        ]);

        // In Round 2+: prepend synthesis block and previous answer
        if ($round >= 2) {
            $synthesis     = AiSynthesis::getCached($surveyId, $qid, $round - 1);
            $previousAnswer = $roundMgr->getPreviousAnswer($qid, $round - 1);

            $synthesisHtml = $this->renderView('synthesis_block', [
                'synthesis'      => $synthesis,
                'previousAnswer' => $previousAnswer,
                'round'          => $round,
            ]);

            $event->set('beforeQuestion', $synthesisHtml);
        }

        $existing = $event->get('afterQuestion') ?? '';
        $event->set('afterQuestion', $existing . $recorderHtml);
    }

    // -----------------------------------------------------------------------
    // Event: afterSurveyComplete — advance round, trigger synthesis
    // -----------------------------------------------------------------------

    public function afterSurveyComplete(): void
    {
        $event    = $this->getEvent();
        $surveyId = (int) $event->get('surveyId');

        if (!$this->isDelphiSurvey($surveyId)) {
            return;
        }

        $token    = $this->getParticipantToken();
        $roundMgr = new DelphiRoundManager($surveyId, $token);
        $round    = $roundMgr->getCurrentRound();
        $maxRounds = (int) $this->get('max_rounds', null, null, 2);

        $roundMgr->markRoundComplete($round);

        // After Round 1, generate AI synthesis if threshold is met
        if ($round === 1) {
            $this->maybeGenerateSynthesis($surveyId);
        }

        // Advance the participant to the next round if rounds remain
        if ($round < $maxRounds) {
            $roundMgr->advanceRound();
        }
    }

    // -----------------------------------------------------------------------
    // Event: newDirectRequest — AJAX endpoints
    //
    //   POST /plugins/VoiceDelphiPlugin/transcribe     — audio → text
    //   POST /plugins/VoiceDelphiPlugin/autosave       — save partial answer
    //   GET  /plugins/VoiceDelphiPlugin/synthesis      — fetch synthesis block
    //   GET  /plugins/VoiceDelphiPlugin/round-status   — participant round info
    // -----------------------------------------------------------------------

    public function newDirectRequest(): void
    {
        $event  = $this->getEvent();
        $target = $event->get('target');

        if ($target !== 'VoiceDelphiPlugin') {
            return;
        }

        $action = App()->request->getParam('action', '');

        switch ($action) {
            case 'transcribe':
                $this->handleTranscribe();
                break;
            case 'autosave':
                $this->handleAutosave();
                break;
            case 'synthesis':
                $this->handleGetSynthesis();
                break;
            case 'round-status':
                $this->handleRoundStatus();
                break;
            default:
                $this->jsonResponse(['error' => 'Unknown action'], 400);
        }

        Yii::app()->end();
    }

    // -----------------------------------------------------------------------
    // AJAX handlers
    // -----------------------------------------------------------------------

    private function handleTranscribe(): void
    {
        if (!isset($_FILES['audio']) || $_FILES['audio']['error'] !== UPLOAD_ERR_OK) {
            $this->jsonResponse(['error' => 'No audio file uploaded'], 400);
            return;
        }

        $surveyId = (int) App()->request->getPost('surveyId', 0);
        $qid      = (int) App()->request->getPost('qid', 0);
        $token    = App()->request->getPost('token', '');

        $file     = $_FILES['audio'];
        $provider = SttProviderFactory::create(
            $this->get('stt_provider', null, null, 'whisper_api'),
            $this->getSttConfig()
        );

        $transcript = $provider->transcribe($file['tmp_name'], $file['name']);

        if ($transcript === null) {
            $this->jsonResponse(['error' => 'Transcription failed'], 500);
            return;
        }

        // Optionally persist raw audio
        if ((int) $this->get('store_audio', null, null, 0) === 1) {
            $storage = new AudioStorage($this->get('audio_storage_path', null, null, '/var/limesurvey/audio'));
            $storage->store($file['tmp_name'], $surveyId, $qid, $token);
        }

        // Store transcript in DB
        $this->saveTranscript($surveyId, $qid, $token, $transcript);

        $this->jsonResponse(['transcript' => $transcript]);
    }

    private function handleAutosave(): void
    {
        $surveyId = (int) App()->request->getPost('surveyId', 0);
        $qid      = (int) App()->request->getPost('qid', 0);
        $token    = App()->request->getPost('token', '');
        $answer   = App()->request->getPost('answer', '');

        if (!$surveyId || !$token) {
            $this->jsonResponse(['error' => 'Missing parameters'], 400);
            return;
        }

        $roundMgr = new DelphiRoundManager($surveyId, $token);
        $round    = $roundMgr->getCurrentRound();

        $this->savePartialAnswer($surveyId, $qid, $token, $round, $answer);

        $this->jsonResponse(['saved' => true]);
    }

    private function handleGetSynthesis(): void
    {
        $surveyId = (int) App()->request->getParam('surveyId', 0);
        $qid      = (int) App()->request->getParam('qid', 0);
        $round    = (int) App()->request->getParam('round', 1);

        $synthesis = AiSynthesis::getCached($surveyId, $qid, $round);

        if ($synthesis === null) {
            $this->jsonResponse(['synthesis' => null, 'ready' => false]);
            return;
        }

        $this->jsonResponse(['synthesis' => $synthesis, 'ready' => true]);
    }

    private function handleRoundStatus(): void
    {
        $surveyId = (int) App()->request->getParam('surveyId', 0);
        $token    = App()->request->getParam('token', '');

        $roundMgr = new DelphiRoundManager($surveyId, $token);

        $this->jsonResponse([
            'currentRound' => $roundMgr->getCurrentRound(),
            'maxRounds'    => (int) $this->get('max_rounds', null, null, 2),
            'completed'    => $roundMgr->getCompletedRounds(),
        ]);
    }

    // -----------------------------------------------------------------------
    // Synthesis generation
    // -----------------------------------------------------------------------

    private function maybeGenerateSynthesis(int $surveyId): void
    {
        $minResponses = (int) $this->get('synthesis_min_responses', null, null, 3);

        // Get all question IDs for this survey that have voice/delphi answers
        $qids = $this->getDelphiQuestionIds($surveyId);

        foreach ($qids as $qid) {
            $responses = $this->getRound1Responses($surveyId, $qid);

            if (count($responses) < $minResponses) {
                continue;
            }

            // Skip if synthesis already generated
            if (AiSynthesis::getCached($surveyId, $qid, 1) !== null) {
                continue;
            }

            $synthesis = new AiSynthesis($this->getLlmConfig());
            $text      = $synthesis->generate($responses);

            if ($text !== null) {
                AiSynthesis::cache($surveyId, $qid, 1, $text);
            }
        }
    }

    // -----------------------------------------------------------------------
    // Database helpers
    // -----------------------------------------------------------------------

    private function runMigrations(): void
    {
        $db = Yii::app()->db;

        $db->createCommand("
            CREATE TABLE IF NOT EXISTS {{delphi_transcripts}} (
                id          INT AUTO_INCREMENT PRIMARY KEY,
                survey_id   INT          NOT NULL,
                qid         INT          NOT NULL,
                token       VARCHAR(36)  NOT NULL,
                round       TINYINT      NOT NULL DEFAULT 1,
                transcript  TEXT         NOT NULL,
                audio_path  VARCHAR(512) DEFAULT NULL,
                created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_sq  (survey_id, qid),
                INDEX idx_tok (token)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ")->execute();

        $db->createCommand("
            CREATE TABLE IF NOT EXISTS {{delphi_round_state}} (
                id            INT AUTO_INCREMENT PRIMARY KEY,
                survey_id     INT         NOT NULL,
                token         VARCHAR(36) NOT NULL,
                current_round TINYINT     NOT NULL DEFAULT 1,
                completed_rounds TEXT     DEFAULT NULL,
                updated_at    DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_survey_token (survey_id, token)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ")->execute();

        $db->createCommand("
            CREATE TABLE IF NOT EXISTS {{delphi_synthesis}} (
                id          INT AUTO_INCREMENT PRIMARY KEY,
                survey_id   INT  NOT NULL,
                qid         INT  NOT NULL,
                round       TINYINT NOT NULL,
                synthesis   MEDIUMTEXT NOT NULL,
                generated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_synthesis (survey_id, qid, round)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ")->execute();

        $db->createCommand("
            CREATE TABLE IF NOT EXISTS {{delphi_partial_answers}} (
                id          INT AUTO_INCREMENT PRIMARY KEY,
                survey_id   INT         NOT NULL,
                qid         INT         NOT NULL,
                token       VARCHAR(36) NOT NULL,
                round       TINYINT     NOT NULL DEFAULT 1,
                answer      TEXT        NOT NULL,
                saved_at    DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_partial (survey_id, qid, token, round)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ")->execute();
    }

    private function saveTranscript(int $surveyId, int $qid, string $token, string $transcript): void
    {
        $roundMgr = new DelphiRoundManager($surveyId, $token);
        $round    = $roundMgr->getCurrentRound();

        Yii::app()->db->createCommand("
            INSERT INTO {{delphi_transcripts}} (survey_id, qid, token, round, transcript)
            VALUES (:sid, :qid, :token, :round, :transcript)
        ")->execute([
            ':sid'        => $surveyId,
            ':qid'        => $qid,
            ':token'      => $token,
            ':round'      => $round,
            ':transcript' => $transcript,
        ]);
    }

    private function savePartialAnswer(int $surveyId, int $qid, string $token, int $round, string $answer): void
    {
        Yii::app()->db->createCommand("
            INSERT INTO {{delphi_partial_answers}} (survey_id, qid, token, round, answer)
            VALUES (:sid, :qid, :token, :round, :answer)
            ON DUPLICATE KEY UPDATE answer = :answer, saved_at = NOW()
        ")->execute([
            ':sid'    => $surveyId,
            ':qid'    => $qid,
            ':token'  => $token,
            ':round'  => $round,
            ':answer' => $answer,
        ]);
    }

    private function getRound1Responses(int $surveyId, int $qid): array
    {
        return Yii::app()->db->createCommand("
            SELECT transcript FROM {{delphi_transcripts}}
            WHERE survey_id = :sid AND qid = :qid AND round = 1
        ")->queryColumn([':sid' => $surveyId, ':qid' => $qid]);
    }

    private function getDelphiQuestionIds(int $surveyId): array
    {
        return Yii::app()->db->createCommand("
            SELECT DISTINCT qid FROM {{delphi_transcripts}} WHERE survey_id = :sid
        ")->queryColumn([':sid' => $surveyId]);
    }

    // -----------------------------------------------------------------------
    // Utility
    // -----------------------------------------------------------------------

    private function isDelphiSurvey(int $surveyId): bool
    {
        // A survey is a Delphi survey if the plugin is active for it.
        // Admins enable the plugin per-survey via LimeSurvey plugin settings.
        return true;
    }

    private function getParticipantToken(): string
    {
        return App()->session['token'] ?? '';
    }

    private function getAjaxBaseUrl(int $surveyId): string
    {
        return App()->createUrl('plugins/direct', [
            'plugin' => 'VoiceDelphiPlugin',
            'sid'    => $surveyId,
        ]);
    }

    private function getAssetUrl(string $path): string
    {
        $base = App()->assetManager->publish(
            dirname(__FILE__) . '/assets',
            false,
            -1,
            defined('YII_DEBUG') && YII_DEBUG
        );
        return $base . '/' . $path;
    }

    private function renderView(string $view, array $data = []): string
    {
        $file = dirname(__FILE__) . "/views/{$view}.twig";
        if (!file_exists($file)) {
            return '';
        }
        // Use LimeSurvey's Twig engine if available, else basic PHP extract+ob
        if (class_exists('LimeSurvey\Twig\TwigEnvironment')) {
            $twig = LimeSurvey\Twig\TwigEnvironment::getEngine();
            return $twig->render("@VoiceDelphiPlugin/{$view}.twig", $data);
        }

        extract($data, EXTR_SKIP);
        ob_start();
        include str_replace('.twig', '.php', $file);
        return ob_get_clean();
    }

    private function getSttConfig(): array
    {
        return [
            'openai_api_key'    => $this->get('openai_api_key', null, null, ''),
            'whisper_local_url' => $this->get('whisper_local_url', null, null, 'http://localhost:9000'),
        ];
    }

    private function getLlmConfig(): array
    {
        $apiKey = $this->get('llm_api_key', null, null, '');
        if (empty($apiKey)) {
            $apiKey = $this->get('openai_api_key', null, null, '');
        }
        return [
            'api_url' => $this->get('llm_api_url', null, null, 'https://api.openai.com/v1'),
            'api_key' => $apiKey,
            'model'   => $this->get('llm_model', null, null, 'gpt-4o'),
        ];
    }

    private function jsonResponse(array $data, int $status = 200): void
    {
        http_response_code($status);
        header('Content-Type: application/json');
        echo json_encode($data);
    }
}
