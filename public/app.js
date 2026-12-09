(function () {
  'use strict';

  var rootEl = document.documentElement;
  var themeToggle = document.getElementById('theme-toggle');
  var themeToggleLabel = document.getElementById('theme-toggle-label');
  var lockBtn = document.getElementById('lock-btn');

  var lockView = document.getElementById('lock-view');
  var appView = document.getElementById('app-view');
  var loginForm = document.getElementById('login-form');
  var passphraseInput = document.getElementById('passphrase-input');
  var unlockBtn = document.getElementById('unlock-btn');
  var loginError = document.getElementById('login-error');

  var pingChannelBadge = document.getElementById('ping-channel-badge');
  var pingReasonPills = document.querySelectorAll('[data-ping-reason]');
  var pingMessageInput = document.getElementById('ping-message');
  var pingBtn = document.getElementById('ping-btn');
  var pingStatus = document.getElementById('ping-status');

  var noteForm = document.getElementById('note-form');
  var authorPills = document.querySelectorAll('[data-author]');
  var tagPills = document.querySelectorAll('[data-tag]');
  var noteTextarea = document.getElementById('note-text');
  var charCount = document.getElementById('char-count');
  var noteNotifyCheck = document.getElementById('note-notify');
  var saveNoteBtn = document.getElementById('save-note-btn');
  var noteStatus = document.getElementById('note-status');

  var filterTabs = document.querySelectorAll('[data-filter]');
  var boardCount = document.getElementById('board-count');
  var notesList = document.getElementById('notes-list');

  var state = {
    dimMode: false,
    pingReason: 'Check WhatsApp',
    author: 'Gina',
    tag: 'Talk later',
    filter: 'open',
    notes: [],
    pendingDeleteId: null
  };

  function getCsrfToken() {
    var raw = document.cookie || '';
    var parts = raw.split(';');
    for (var i = 0; i < parts.length; i += 1) {
      var segment = parts[i].trim();
      if (segment.indexOf('__Host-gina_csrf=') === 0) {
        return decodeURIComponent(segment.slice('__Host-gina_csrf='.length));
      }
      if (segment.indexOf('gina_csrf_dev=') === 0) {
        return decodeURIComponent(segment.slice('gina_csrf_dev='.length));
      }
    }
    return '';
  }

  function apiFetch(url, options) {
    var opts = options || {};
    var headers = Object.assign({}, opts.headers || {});
    var method = (opts.method || 'GET').toUpperCase();

    if (method !== 'GET' && method !== 'HEAD') {
      headers['Content-Type'] = 'application/json';
      var csrf = getCsrfToken();
      if (csrf) {
        headers['x-csrf-token'] = csrf;
      }
    }

    return fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: headers,
      body: opts.body
    }).then(function (resp) {
      return resp
        .json()
        .catch(function () {
          return {};
        })
        .then(function (data) {
          return { ok: resp.ok, status: resp.status, data: data };
        });
    });
  }

  function setStatus(el, msg, isError) {
    el.textContent = msg;
    el.classList.toggle('form-status-error', Boolean(isError));
  }

  function toggleTheme() {
    state.dimMode = !state.dimMode;
    if (state.dimMode) {
      rootEl.setAttribute('data-theme', 'dim');
      themeToggle.setAttribute('aria-pressed', 'true');
      themeToggleLabel.textContent = 'Daylight';
    } else {
      rootEl.removeAttribute('data-theme');
      themeToggle.setAttribute('aria-pressed', 'false');
      themeToggleLabel.textContent = 'Evening';
    }
  }

  function formatTimestamp(isoString) {
    var d = new Date(isoString);
    if (Number.isNaN(d.getTime())) {
      return '';
    }
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function updateChannelBadge(channels) {
    if (Array.isArray(channels) && channels.length > 0) {
      pingChannelBadge.textContent = 'Live (' + channels.join(', ') + ')';
    } else {
      pingChannelBadge.textContent = 'Local mode';
    }
  }

  function showApp(channels) {
    lockView.hidden = true;
    appView.hidden = false;
    lockBtn.hidden = false;
    updateChannelBadge(channels);
    loadNotes();
  }

  function showLock() {
    state.notes = [];
    appView.hidden = true;
    lockBtn.hidden = true;
    lockView.hidden = false;
  }

  function loadNotes() {
    apiFetch('/api/notes').then(function (res) {
      if (res.status === 401) {
        showLock();
        return;
      }
      if (!res.ok) {
        return;
      }
      state.notes = Array.isArray(res.data.notes) ? res.data.notes : [];
      renderNotes();
    });
  }

  function renderNotes() {
    var visible = state.notes.filter(function (note) {
      if (state.filter === 'open') return !note.done;
      if (state.filter === 'done') return Boolean(note.done);
      return true;
    });

    boardCount.textContent = visible.length === 1 ? '1 note' : visible.length + ' notes';

    if (visible.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent =
        state.filter === 'done'
          ? 'Nothing marked talked about yet.'
          : 'Nothing saved yet. Drop a thought above whenever.';
      notesList.replaceChildren(empty);
      return;
    }

    var nodes = visible.map(function (note) {
      var card = document.createElement('article');
      card.className = 'note-item' + (note.done ? ' is-done' : '');

      var top = document.createElement('div');
      top.className = 'note-top';

      var who = document.createElement('span');
      who.className = 'note-who';
      who.textContent = note.author + ' · ' + note.tag;

      var time = document.createElement('span');
      time.className = 'note-time';
      time.textContent = formatTimestamp(note.createdAt);

      top.appendChild(who);
      top.appendChild(time);

      var body = document.createElement('p');
      body.className = 'note-content';
      body.textContent = note.text;

      var actions = document.createElement('div');
      actions.className = 'note-actions';

      var toggleDoneBtn = document.createElement('button');
      toggleDoneBtn.type = 'button';
      toggleDoneBtn.className = 'note-action-btn';
      toggleDoneBtn.textContent = note.done ? 'Reopen' : 'Mark talked about';
      toggleDoneBtn.addEventListener('click', function () {
        updateNoteDone(note.id, !note.done);
      });

      var deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'note-action-btn note-action-danger';
      var isArmed = state.pendingDeleteId === note.id;
      deleteBtn.textContent = isArmed ? 'Confirm remove?' : 'Remove';
      deleteBtn.addEventListener('click', function () {
        if (state.pendingDeleteId !== note.id) {
          state.pendingDeleteId = note.id;
          renderNotes();
          return;
        }
        state.pendingDeleteId = null;
        removeNote(note.id);
      });

      actions.appendChild(toggleDoneBtn);
      actions.appendChild(deleteBtn);

      card.appendChild(top);
      card.appendChild(body);
      card.appendChild(actions);
      return card;
    });

    notesList.replaceChildren.apply(notesList, nodes);
  }

  function updateNoteDone(id, done) {
    apiFetch('/api/notes/' + encodeURIComponent(id), {
      method: 'PATCH',
      body: JSON.stringify({ done: done })
    }).then(function (res) {
      if (res.status === 401) {
        showLock();
        return;
      }
      if (res.ok && res.data.note) {
        state.notes = state.notes.map(function (n) {
          return n.id === id ? res.data.note : n;
        });
        renderNotes();
      }
    });
  }

  function removeNote(id) {
    apiFetch('/api/notes/' + encodeURIComponent(id), {
      method: 'DELETE'
    }).then(function (res) {
      if (res.status === 401) {
        showLock();
        return;
      }
      if (res.ok) {
        state.notes = state.notes.filter(function (n) {
          return n.id !== id;
        });
        renderNotes();
      }
    });
  }

  loginForm.addEventListener('submit', function (evt) {
    evt.preventDefault();
    var passphrase = passphraseInput.value;
    if (!passphrase || passphrase.length < 8) {
      setStatus(loginError, 'Enter the full passphrase.', true);
      return;
    }

    unlockBtn.disabled = true;
    setStatus(loginError, '', false);

    apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ passphrase: passphrase })
    }).then(function (res) {
      unlockBtn.disabled = false;
      passphraseInput.value = '';
      if (!res.ok) {
        setStatus(loginError, res.data.error || 'Could not unlock.', true);
        return;
      }
      showApp(res.data.channelsConfigured || []);
    });
  });

  lockBtn.addEventListener('click', function () {
    apiFetch('/api/auth/logout', { method: 'POST', body: '{}' }).then(function () {
      state.notes = [];
      window.location.reload();
    });
  });

  pingReasonPills.forEach(function (pill) {
    pill.addEventListener('click', function () {
      state.pingReason = pill.getAttribute('data-ping-reason');
      pingReasonPills.forEach(function (p) {
        var match = p === pill;
        p.classList.toggle('is-selected', match);
        p.setAttribute('aria-pressed', match ? 'true' : 'false');
      });
    });
  });

  pingBtn.addEventListener('click', function () {
    pingBtn.disabled = true;
    setStatus(pingStatus, 'Sending ping...', false);

    apiFetch('/api/ping', {
      method: 'POST',
      body: JSON.stringify({
        reason: state.pingReason,
        message: pingMessageInput.value.trim()
      })
    }).then(function (res) {
      pingBtn.disabled = false;
      if (res.status === 401) {
        showLock();
        return;
      }
      if (!res.ok) {
        setStatus(pingStatus, res.data.error || 'Could not send ping.', true);
        return;
      }
      pingMessageInput.value = '';
      var notif = res.data.notification || {};
      if (notif.delivered) {
        setStatus(pingStatus, 'Ping delivered (' + notif.channels.join(', ') + ').', false);
      } else {
        setStatus(
          pingStatus,
          'Ping recorded locally (add Telegram/ntfy env vars for phone push).',
          false
        );
      }
    });
  });

  authorPills.forEach(function (pill) {
    pill.addEventListener('click', function () {
      state.author = pill.getAttribute('data-author');
      authorPills.forEach(function (p) {
        var match = p === pill;
        p.classList.toggle('is-selected', match);
        p.setAttribute('aria-pressed', match ? 'true' : 'false');
      });
    });
  });

  tagPills.forEach(function (pill) {
    pill.addEventListener('click', function () {
      state.tag = pill.getAttribute('data-tag');
      tagPills.forEach(function (p) {
        var match = p === pill;
        p.classList.toggle('is-selected', match);
        p.setAttribute('aria-pressed', match ? 'true' : 'false');
      });
    });
  });

  noteTextarea.addEventListener('input', function () {
    charCount.textContent = noteTextarea.value.length + ' / 1000';
  });

  noteForm.addEventListener('submit', function (evt) {
    evt.preventDefault();
    var text = noteTextarea.value.trim();
    if (!text) {
      setStatus(noteStatus, 'Write something first.', true);
      return;
    }

    saveNoteBtn.disabled = true;
    setStatus(noteStatus, 'Saving...', false);

    apiFetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({
        text: text,
        author: state.author,
        tag: state.tag,
        notify: Boolean(noteNotifyCheck.checked)
      })
    }).then(function (res) {
      saveNoteBtn.disabled = false;
      if (res.status === 401) {
        showLock();
        return;
      }
      if (!res.ok) {
        setStatus(noteStatus, res.data.error || 'Could not save note.', true);
        return;
      }
      noteTextarea.value = '';
      charCount.textContent = '0 / 1000';
      if (res.data.note) {
        state.notes.unshift(res.data.note);
        renderNotes();
      }
      var notif = res.data.notification || {};
      if (notif.delivered) {
        setStatus(noteStatus, 'Saved and pinged.', false);
      } else {
        setStatus(noteStatus, 'Saved for later.', false);
      }
    });
  });

  filterTabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      state.filter = tab.getAttribute('data-filter');
      state.pendingDeleteId = null;
      filterTabs.forEach(function (t) {
        var match = t === tab;
        t.classList.toggle('is-active', match);
        t.setAttribute('aria-selected', match ? 'true' : 'false');
      });
      renderNotes();
    });
  });

  themeToggle.addEventListener('click', toggleTheme);

  apiFetch('/api/auth/me').then(function (res) {
    if (res.ok && res.data.authenticated) {
      showApp(res.data.channelsConfigured || []);
    } else {
      showLock();
    }
  });
})();

