/**
 * voice-recorder.js
 *
 * Handles in-browser audio recording via the MediaRecorder API,
 * uploads the audio blob to the server, and inserts the transcript
 * into the associated textarea.
 *
 * Depends on: window.DelphiConfig (set by VoiceDelphiPlugin.php)
 */

(function () {
  'use strict';

  const SUPPORTED_MIME = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
    'audio/mp4',
  ];

  function pickMimeType() {
    return SUPPORTED_MIME.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  }

  /**
   * VoiceRecorder — one instance per question widget.
   *
   * @param {HTMLElement} container   The .delphi-recorder element
   * @param {number}      qid         LimeSurvey question ID
   * @param {number}      surveyId
   */
  function VoiceRecorder(container, qid, surveyId) {
    this.container = container;
    this.qid = qid;
    this.surveyId = surveyId;

    this.mediaRecorder = null;
    this.chunks = [];
    this.stream = null;
    this.isRecording = false;

    this._buildUI();
  }

  VoiceRecorder.prototype._buildUI = function () {
    this.statusEl  = this.container.querySelector('.delphi-recorder__status');
    this.recordBtn = this.container.querySelector('.delphi-recorder__btn-record');
    this.stopBtn   = this.container.querySelector('.delphi-recorder__btn-stop');
    this.spinner   = this.container.querySelector('.delphi-recorder__spinner');
    this.errorEl   = this.container.querySelector('.delphi-recorder__error');
    this.textarea  = document.querySelector('textarea[data-qid="' + this.qid + '"]')
                  || document.querySelector('#answer' + this.qid);

    this.recordBtn.addEventListener('click', () => this.startRecording());
    this.stopBtn.addEventListener('click',   () => this.stopRecording());
  };

  VoiceRecorder.prototype.startRecording = async function () {
    this._clearError();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this._showError('Voice recording is not supported in this browser. Please type your response.');
      return;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      this._showError('Microphone access denied. Please allow microphone access or type your response.');
      return;
    }

    const mimeType = pickMimeType();
    const options  = mimeType ? { mimeType } : {};

    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(this.stream, options);

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };

    this.mediaRecorder.onstop = () => this._onRecordingStop();

    this.mediaRecorder.start(250); // collect chunks every 250 ms
    this.isRecording = true;

    this._setState('recording');
  };

  VoiceRecorder.prototype.stopRecording = function () {
    if (this.mediaRecorder && this.isRecording) {
      this.mediaRecorder.stop();
      this.stream.getTracks().forEach((t) => t.stop());
      this.isRecording = false;
    }
  };

  VoiceRecorder.prototype._onRecordingStop = async function () {
    this._setState('transcribing');

    const mimeType = this.mediaRecorder.mimeType || 'audio/webm';
    const ext      = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'mp4' : 'webm';
    const blob     = new Blob(this.chunks, { type: mimeType });

    const formData = new FormData();
    formData.append('audio',    blob, 'recording.' + ext);
    formData.append('action',   'transcribe');
    formData.append('surveyId', String(this.surveyId));
    formData.append('qid',      String(this.qid));
    formData.append('token',    this._getToken());

    const ajaxUrl = (window.DelphiConfig || {}).ajaxBase || '';

    try {
      const resp = await fetch(ajaxUrl + '&action=transcribe', {
        method: 'POST',
        body:   formData,
      });

      if (!resp.ok) {
        throw new Error('Server error ' + resp.status);
      }

      const data = await resp.json();

      if (data.error) {
        throw new Error(data.error);
      }

      if (data.transcript && this.textarea) {
        this.textarea.value = data.transcript;
        this.textarea.dispatchEvent(new Event('input', { bubbles: true }));
      }

      this._setState('done');
    } catch (err) {
      console.error('[VoiceRecorder] transcription error:', err);
      this._showError('Transcription failed. Please type your response manually.');
      this._setState('idle');
    }
  };

  VoiceRecorder.prototype._getToken = function () {
    // LimeSurvey sets LSVAR_token in the page; fall back to URL param or empty
    if (window.LSVAR_token) return window.LSVAR_token;
    const m = location.search.match(/[?&]token=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  };

  VoiceRecorder.prototype._setState = function (state) {
    const map = {
      idle:         { status: '',                       record: true,  stop: false, spin: false },
      recording:    { status: 'Recording…',             record: false, stop: true,  spin: false },
      transcribing: { status: 'Transcribing…',          record: false, stop: false, spin: true  },
      done:         { status: 'Transcription complete', record: true,  stop: false, spin: false },
    };
    const s = map[state] || map.idle;

    if (this.statusEl)  this.statusEl.textContent       = s.status;
    if (this.recordBtn) this.recordBtn.disabled          = !s.record;
    if (this.stopBtn)   this.stopBtn.disabled            = !s.stop;
    if (this.spinner)   this.spinner.style.display       = s.spin ? '' : 'none';

    this.container.dataset.state = state;
  };

  VoiceRecorder.prototype._showError = function (msg) {
    if (this.errorEl) {
      this.errorEl.textContent  = msg;
      this.errorEl.style.display = '';
    }
  };

  VoiceRecorder.prototype._clearError = function () {
    if (this.errorEl) {
      this.errorEl.textContent  = '';
      this.errorEl.style.display = 'none';
    }
  };

  // -------------------------------------------------------------------------
  // Auto-initialise all recorder widgets on the page
  // -------------------------------------------------------------------------

  function initRecorders() {
    document.querySelectorAll('.delphi-recorder[data-qid]').forEach(function (el) {
      const qid      = parseInt(el.dataset.qid, 10);
      const surveyId = parseInt(el.dataset.surveyId, 10);
      if (!isNaN(qid) && !isNaN(surveyId)) {
        el._voiceRecorder = new VoiceRecorder(el, qid, surveyId);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRecorders);
  } else {
    initRecorders();
  }

  // Expose for external use
  window.VoiceRecorder = VoiceRecorder;
})();
