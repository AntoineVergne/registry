-- =============================================================================
-- 001_create_delphi_tables.sql
-- Voice-Enabled Delphi Platform — initial schema
--
-- These tables are created automatically by the plugin on activation
-- (VoiceDelphiPlugin::beforeActivate). This file serves as a reference
-- and for manual installation or migrations.
--
-- Table prefix {{}} is replaced by LimeSurvey with the configured prefix.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- delphi_transcripts
-- Stores STT transcriptions (and optional audio path) per participant/question.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS {{delphi_transcripts}} (
    id          INT          NOT NULL AUTO_INCREMENT,
    survey_id   INT          NOT NULL COMMENT 'LimeSurvey survey ID',
    qid         INT          NOT NULL COMMENT 'LimeSurvey question ID',
    token       VARCHAR(36)  NOT NULL COMMENT 'Participant token (opaque, no PII)',
    round       TINYINT      NOT NULL DEFAULT 1,
    transcript  TEXT         NOT NULL,
    audio_path  VARCHAR(512) DEFAULT NULL COMMENT 'Null unless audio storage is enabled',
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    INDEX idx_sq    (survey_id, qid),
    INDEX idx_token (token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- delphi_round_state
-- Tracks the current Delphi round and completed rounds per participant.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS {{delphi_round_state}} (
    id               INT         NOT NULL AUTO_INCREMENT,
    survey_id        INT         NOT NULL,
    token            VARCHAR(36) NOT NULL,
    current_round    TINYINT     NOT NULL DEFAULT 1,
    completed_rounds TEXT        DEFAULT NULL COMMENT 'JSON array of completed round numbers',
    updated_at       DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP
                                 ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_survey_token (survey_id, token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- delphi_synthesis
-- Caches AI-generated synthesis per survey/question/round.
-- Populated between rounds; read in Round 2+ question rendering.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS {{delphi_synthesis}} (
    id           INT         NOT NULL AUTO_INCREMENT,
    survey_id    INT         NOT NULL,
    qid          INT         NOT NULL,
    round        TINYINT     NOT NULL COMMENT 'Round whose responses were synthesised',
    synthesis    MEDIUMTEXT  NOT NULL,
    generated_at DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_synthesis (survey_id, qid, round)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- delphi_partial_answers
-- Autosaved text answers (including revised answers in Round 2+).
-- One row per participant/question/round — upserted on every autosave.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS {{delphi_partial_answers}} (
    id        INT         NOT NULL AUTO_INCREMENT,
    survey_id INT         NOT NULL,
    qid       INT         NOT NULL,
    token     VARCHAR(36) NOT NULL,
    round     TINYINT     NOT NULL DEFAULT 1,
    answer    TEXT        NOT NULL,
    saved_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP
                          ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_partial (survey_id, qid, token, round),
    INDEX idx_token (token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
