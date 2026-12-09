(function () {
  'use strict';

  var SPECIMENS = [
    {
      quote: '"Oh really? Tell me more."',
      note: 'She definitely does not want to hear more.'
    },
    {
      quote: '"No, you\'re actually funny."',
      note: 'You have about 10 seconds before she humbles you.'
    },
    {
      quote: '"Take your time, I don\'t mind."',
      note: 'She definitely minds.'
    },
    {
      quote: '"I\'m not even being sarcastic."',
      note: 'Biggest lie of the day.'
    }
  ];

  var REVIEW_RESPONSES = {
    'Cute.': 'Wait, no sarcasm? Are you feeling okay? 😂',
    'Okay.': 'Honestly, coming from you that\'s basically a 10/10.',
    'Nice.': 'I\'ll take it. Didn\'t expect more than one word anyway.',
    'Mid.': 'And you still scrolled all the way to the bottom 😂'
  };

  var ALLOWED_VIBES = [
    'Quiet café',
    'Dessert & chill',
    'Evening walk & sit-down',
    'Calm dinner'
  ];

  var ALLOWED_ENERGIES = [
    'One-word answers',
    'Heavy sarcasm',
    'Actually talking today'
  ];

  var state = {
    sarcasm: 75,
    specimenIndex: 0,
    vibe: ALLOWED_VIBES[0],
    energy: ALLOWED_ENERGIES[1],
    dimMode: false
  };

  var rootEl = document.documentElement;
  var themeToggle = document.getElementById('theme-toggle');
  var themeToggleLabel = document.getElementById('theme-toggle-label');

  var sarcasmSlider = document.getElementById('sarcasm-slider');
  var sarcasmPercent = document.getElementById('sarcasm-percent');
  var sarcasmCard = document.getElementById('sarcasm-card');
  var survivalValue = document.getElementById('survival-value');
  var replyLenValue = document.getElementById('reply-len-value');
  var sarcasmDiagnosis = document.getElementById('sarcasm-diagnosis');

  var specimenBox = document.getElementById('specimen-box');
  var specimenQuote = document.getElementById('specimen-quote');
  var specimenNote = document.getElementById('specimen-note');
  var sliceBtn = document.getElementById('slice-btn');

  var vibeCards = document.querySelectorAll('.vibe-card');
  var energyPills = document.querySelectorAll('.energy-pill');
  var passVibe = document.getElementById('pass-vibe');
  var passEnergy = document.getElementById('pass-energy');
  var passSarcasm = document.getElementById('pass-sarcasm');
  var copyPassBtn = document.getElementById('copy-pass-btn');
  var whatsappLink = document.getElementById('whatsapp-link');
  var copyStatus = document.getElementById('copy-status');

  var reviewPills = document.querySelectorAll('.review-pill');
  var reviewResponse = document.getElementById('review-response');

  function getMoodReadout(level) {
    if (level <= 25) {
      return {
        survival: 'Looking good',
        replyLen: 'A full sentence',
        verdict: 'Suspiciously nice today. Did something good happen or are you setting me up?',
        passSarcasm: 'Light'
      };
    }
    if (level <= 55) {
      return {
        survival: 'Pretty solid',
        replyLen: '3 to 4 words',
        verdict: 'Light teasing. I can survive this.',
        passSarcasm: 'Moderate'
      };
    }
    if (level <= 84) {
      return {
        survival: '50-50',
        replyLen: 'One word',
        verdict: 'Thick enough to cut with a knife already. Classic Gina.',
        passSarcasm: 'Heavy'
      };
    }
    return {
      survival: 'Pray for me',
      replyLen: 'Just "K."',
      verdict: 'Sarcasm so heavy my phone actually feels heavier reading your texts 😂',
      passSarcasm: 'Very heavy 😂'
    };
  }

  function renderMood() {
    var level = state.sarcasm;
    var info = getMoodReadout(level);

    sarcasmPercent.textContent = level + '%';
    survivalValue.textContent = info.survival;
    replyLenValue.textContent = info.replyLen;
    sarcasmDiagnosis.textContent = info.verdict;
    passSarcasm.textContent = info.passSarcasm;

    var sinkPx = level >= 75 ? ((level - 75) / 25) * 5 : 0;
    var tiltDeg = level >= 75 ? ((level - 75) / 25) * 0.6 : 0;
    sarcasmCard.style.setProperty('--sink-y', sinkPx.toFixed(2) + 'px');
    sarcasmCard.style.setProperty('--tilt-deg', tiltDeg.toFixed(2) + 'deg');

    updatePassActions();
  }

  function buildReplyMessage() {
    return (
      'Hey, I picked "' +
      state.vibe +
      '" (' +
      state.energy +
      ') from the page you made 😂'
    );
  }

  function updatePassActions() {
    passVibe.textContent = state.vibe;
    passEnergy.textContent = state.energy;
    whatsappLink.setAttribute('href', 'https://wa.me/?text=' + encodeURIComponent(buildReplyMessage()));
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

  function sliceSpecimen() {
    specimenBox.classList.remove('is-slicing');
    void specimenBox.offsetWidth;
    specimenBox.classList.add('is-slicing');

    state.specimenIndex = (state.specimenIndex + 1) % SPECIMENS.length;
    var next = SPECIMENS[state.specimenIndex];
    specimenQuote.textContent = next.quote;
    specimenNote.textContent = next.note;
  }

  function handleVibeSelect(button) {
    var chosen = button.getAttribute('data-vibe');
    if (ALLOWED_VIBES.indexOf(chosen) === -1) {
      return;
    }

    state.vibe = chosen;
    vibeCards.forEach(function (card) {
      var isMatch = card === button;
      card.classList.toggle('is-selected', isMatch);
      card.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });

    updatePassActions();
  }

  function handleEnergySelect(button) {
    var chosen = button.getAttribute('data-energy');
    if (ALLOWED_ENERGIES.indexOf(chosen) === -1) {
      return;
    }

    state.energy = chosen;
    energyPills.forEach(function (pill) {
      var isMatch = pill === button;
      pill.classList.toggle('is-selected', isMatch);
      pill.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });

    updatePassActions();
  }

  function showCopyFeedback(message) {
    copyStatus.textContent = message;
    window.setTimeout(function () {
      if (copyStatus.textContent === message) {
        copyStatus.textContent = '';
      }
    }, 2600);
  }

  function copyPassToClipboard() {
    var text = buildReplyMessage();

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(
        function () {
          showCopyFeedback('Copied');
        },
        function () {
          fallbackCopy(text);
        }
      );
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    try {
      document.execCommand('copy');
      showCopyFeedback('Copied');
    } catch (err) {
      showCopyFeedback('Could not copy, use WhatsApp instead');
    }
    document.body.removeChild(helper);
  }

  function handleReviewSelect(button) {
    var word = button.getAttribute('data-review');
    var reply = Object.prototype.hasOwnProperty.call(REVIEW_RESPONSES, word)
      ? REVIEW_RESPONSES[word]
      : null;
    if (!reply) {
      return;
    }

    reviewPills.forEach(function (pill) {
      var isMatch = pill === button;
      pill.classList.toggle('is-selected', isMatch);
      pill.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });

    reviewResponse.textContent = reply;
  }

  function setupRevealAnimations() {
    var reveals = document.querySelectorAll('.reveal');
    var prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || !('IntersectionObserver' in window)) {
      reveals.forEach(function (el) {
        el.classList.add('is-visible');
      });
      return;
    }

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );

    reveals.forEach(function (el) {
      observer.observe(el);
    });
  }

  themeToggle.addEventListener('click', toggleTheme);

  sarcasmSlider.addEventListener('input', function () {
    var parsed = parseInt(sarcasmSlider.value, 10);
    if (!Number.isNaN(parsed)) {
      state.sarcasm = Math.min(100, Math.max(0, parsed));
      renderMood();
    }
  });

  sliceBtn.addEventListener('click', sliceSpecimen);

  vibeCards.forEach(function (card) {
    card.addEventListener('click', function () {
      handleVibeSelect(card);
    });
  });

  energyPills.forEach(function (pill) {
    pill.addEventListener('click', function () {
      handleEnergySelect(pill);
    });
  });

  copyPassBtn.addEventListener('click', copyPassToClipboard);

  reviewPills.forEach(function (pill) {
    pill.addEventListener('click', function () {
      handleReviewSelect(pill);
    });
  });

  setupRevealAnimations();
  renderMood();
})();
