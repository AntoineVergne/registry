/**
 * delphi-nav.js
 *
 * - Autosaves textarea content every 10 seconds and on blur.
 * - Shows a subtle "Saved" indicator.
 * - Warns before unload if unsaved changes exist.
 * - Adds keyboard shortcut: Ctrl+S / Cmd+S to manually save.
 */

(function () {
  'use strict';

  var AUTOSAVE_INTERVAL = 10000; // ms
  var config = window.DelphiConfig || {};
  var ajaxBase = config.ajaxBase || '';
  var pendingSaves = {};     // qid -> timeout handle
  var unsaved = false;

  function getToken() {
    if (window.LSVAR_token) return window.LSVAR_token;
    var m = location.search.match(/[?&]token=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function getSurveyId() {
    var m = location.search.match(/[?&](?:sid|surveyid)=(\d+)/i);
    if (m) return m[1];
    // LimeSurvey embeds this in the page
    return (window.LSVAR_sid || '0');
  }

  function save(qid, answer, indicator) {
    var body = new URLSearchParams();
    body.append('action',   'autosave');
    body.append('surveyId', getSurveyId());
    body.append('qid',      String(qid));
    body.append('token',    getToken());
    body.append('answer',   answer);

    fetch(ajaxBase + '&action=autosave', {
      method:  'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:    body.toString(),
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data.saved && indicator) {
          indicator.textContent   = 'Saved';
          indicator.style.opacity = '1';
          setTimeout(function () {
            indicator.style.opacity = '0';
          }, 2000);
        }
        unsaved = false;
      })
      .catch(function () {
        // Silent fail — autosave is best-effort.
      });
  }

  function scheduleAutosave(qid, textarea, indicator) {
    clearTimeout(pendingSaves[qid]);
    unsaved = true;
    pendingSaves[qid] = setTimeout(function () {
      save(qid, textarea.value, indicator);
    }, AUTOSAVE_INTERVAL);
  }

  function attachToTextarea(textarea) {
    var qid = textarea.dataset.qid
           || (textarea.id && textarea.id.replace(/^answer/, ''))
           || null;

    if (!qid) return;

    // Find or create the save indicator
    var indicator = textarea.parentNode.querySelector('.delphi-save-indicator');
    if (!indicator) {
      indicator = document.createElement('span');
      indicator.className = 'delphi-save-indicator';
      indicator.style.cssText = 'opacity:0;transition:opacity .4s;font-size:.75rem;color:#666;margin-left:.5rem;';
      textarea.parentNode.appendChild(indicator);
    }

    textarea.addEventListener('input', function () {
      scheduleAutosave(qid, textarea, indicator);
    });

    textarea.addEventListener('blur', function () {
      clearTimeout(pendingSaves[qid]);
      save(qid, textarea.value, indicator);
    });

    // Ctrl+S / Cmd+S
    textarea.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        clearTimeout(pendingSaves[qid]);
        save(qid, textarea.value, indicator);
      }
    });
  }

  function init() {
    // Attach to all existing Delphi textareas
    document.querySelectorAll('textarea[data-qid], .delphi-question textarea').forEach(function (ta) {
      attachToTextarea(ta);
    });

    // Observe dynamically added textareas (LimeSurvey SPA navigation)
    if (window.MutationObserver) {
      var observer = new MutationObserver(function (mutations) {
        mutations.forEach(function (m) {
          m.addedNodes.forEach(function (node) {
            if (node.nodeType !== 1) return;
            var tas = node.querySelectorAll ? node.querySelectorAll('textarea') : [];
            tas.forEach(attachToTextarea);
            if (node.tagName === 'TEXTAREA') attachToTextarea(node);
          });
        });
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    // Warn before leaving with unsaved changes
    window.addEventListener('beforeunload', function (e) {
      if (unsaved) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
