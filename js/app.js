import {
  RANKS,
  SUITS,
  SUIT_ORDERS,
  buildDeck,
  formatCard,
  formatCardFull,
  getAdjacentCard,
  getCardAtPosition,
  getMentalMathHints,
  getQuarterAnchors,
  normalizeConfig,
  rankByValue,
} from './stack.js';

import {
  getItemStats,
  getMasteryLevel,
  getRangePositions,
  loadProgress,
  loadSettings,
  pickNextPosition,
  recordResult,
  resetProgress,
  saveProgress,
  saveSettings,
  summarizeProgress,
} from './srs.js';

// ---------- State ----------
let settings = loadSettings();
let progress = loadProgress(settings);

const state = {
  view: 'drill', // 'drill' | 'coach' | 'progress'
  mode: 'card-to-pos', // 'card-to-pos' | 'pos-to-card' | 'mixed' | 'next-prev' | 'weak' | 'speed'
  current: null, // { type, position, card, targetCard, targetPos, hints, revealedHints, startedAt, answered, usedHint }
  lastPosition: null,
  numBuffer: '',
  selectedRank: null,
  selectedSuit: null,
  pendingTenPrefix: false,
  autoAdvanceTimer: null,
  // Speed run state
  speedVariant: 'sprint60', // 'sprint60' | 'race20'
  speedActive: false,
  speedStartMs: 0,
  speedCorrect: 0,
  speedTotal: 0,
  speedRaf: null,
  // Detail modal
  inspectedPos: null,
};

// ---------- DOM References ----------
const $ = (id) => document.getElementById(id);

const els = {
  stackBadgeBtn: $('stackBadgeBtn'),
  headerStreak: $('headerStreak'),
  openSettingsBtn: $('openSettingsBtn'),
  modePills: document.querySelectorAll('.mode-pill'),
  navBtns: document.querySelectorAll('.nav-btn'),
  views: {
    drill: $('view-drill'),
    coach: $('view-coach'),
    progress: $('view-progress'),
  },
  subControls: $('subControls'),
  speedHud: $('speedHud'),
  speedTimer: $('speedTimer'),
  speedScore: $('speedScore'),
  speedAcc: $('speedAcc'),
  speedStopBtn: $('speedStopBtn'),
  speedLobby: $('speedLobby'),
  speedLobbyTitle: $('speedLobbyTitle'),
  speedLobbyDesc: $('speedLobbyDesc'),
  speedVariantToggle: $('speedVariantToggle'),
  speedResultBox: $('speedResultBox'),
  startSpeedBtn: $('startSpeedBtn'),
  drillStage: $('drillStage'),
  promptBadge: $('promptBadge'),
  rangeBadge: $('rangeBadge'),
  promptVisual: $('promptVisual'),
  promptQuestion: $('promptQuestion'),
  feedbackBanner: $('feedbackBanner'),
  hintBtn: $('hintBtn'),
  nextQuestionBtn: $('nextQuestionBtn'),
  hintBox: $('hintBox'),
  numpadArea: $('numpadArea'),
  numInputDisplay: $('numInputDisplay'),
  cardPickerArea: $('cardPickerArea'),
  pickerSelection: $('pickerSelection'),
  suitRow: $('suitRow'),
  rankGrid: $('rankGrid'),
  // Coach
  coachConfigSummary: $('coachConfigSummary'),
  coachRules: $('coachRules'),
  anchorGrid: $('anchorGrid'),
  workedExample: $('workedExample'),
  newExampleBtn: $('newExampleBtn'),
  // Progress
  kpiMastered: $('kpiMastered'),
  kpiAccuracy: $('kpiAccuracy'),
  kpiSpeed: $('kpiSpeed'),
  kpiBestStreak: $('kpiBestStreak'),
  kpiDueBadge: $('kpiDueBadge'),
  speedBestsGrid: $('speedBestsGrid'),
  heatmapGrid: $('heatmapGrid'),
  resetProgressBtn: $('resetProgressBtn'),
  // Dialogs
  settingsDialog: $('settingsDialog'),
  setStep: $('setStep'),
  setSuitOrder: $('setSuitOrder'),
  rangeSelect: $('rangeSelect'),
  autoHintToggle: $('autoHintToggle'),
  setTheme: $('setTheme'),
  cardDetailDialog: $('cardDetailDialog'),
  detailTitle: $('detailTitle'),
  detailBody: $('detailBody'),
  closeDetailBtn: $('closeDetailBtn'),
  drillThisCardBtn: $('drillThisCardBtn'),
  confirmResetDialog: $('confirmResetDialog'),
  cancelResetBtn: $('cancelResetBtn'),
  confirmResetBtn: $('confirmResetBtn'),
};

// ---------- Helpers ----------
function clearAutoAdvance() {
  if (state.autoAdvanceTimer) {
    clearTimeout(state.autoAdvanceTimer);
    state.autoAdvanceTimer = null;
  }
}

function activeConfig() {
  return normalizeConfig(settings);
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', settings.theme === 'light' ? 'light' : 'dark');
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', settings.theme === 'light' ? '#f4f1ea' : '#0c1118');
  }
}

function updateHeader() {
  const c = activeConfig();
  const startCard = getCardAtPosition(1, c);
  els.stackBadgeBtn.textContent = `+${c.step} · ${c.suitOrder} · ${formatCard(startCard)}`;
  els.headerStreak.textContent = String(progress.streak);

  const rangeLabels = {
    all: 'Deck 1–52',
    q1: 'Q1: 1–13',
    q2: 'Q2: 14–26',
    q3: 'Q3: 27–39',
    q4: 'Q4: 40–52',
  };
  els.rangeBadge.textContent = rangeLabels[settings.range] || 'Deck 1–52';
}

function renderPlayingCardHtml(card) {
  const colorClass = card.color === 'red' ? 'red' : '';
  return `
    <div class="playing-card ${colorClass}" aria-label="${formatCardFull(card)}">
      <div class="card-corner top-left">
        <span>${card.rank}</span>
        <span>${card.symbol}</span>
      </div>
      <div class="card-center-pip" aria-hidden="true">${card.symbol}</div>
      <div class="card-corner bottom-right" aria-hidden="true">
        <span>${card.rank}</span>
        <span>${card.symbol}</span>
      </div>
    </div>
  `;
}

function renderPositionMedallionHtml(pos) {
  return `
    <div class="pos-medallion" aria-label="Stack position ${pos}">
      <span class="pos-medallion-label">Position</span>
      <span class="pos-medallion-num">#${pos}</span>
    </div>
  `;
}

// ---------- Card Picker Builder ----------
function buildCardPicker() {
  const c = activeConfig();
  const suits = SUIT_ORDERS[c.suitOrder].suits;

  els.suitRow.innerHTML = suits
    .map((code) => {
      const s = SUITS[code];
      const cls = s.color === 'red' ? 'suit-btn red' : 'suit-btn';
      return `<button type="button" class="${cls}" data-suit="${code}" aria-label="${s.name}">${s.symbol}</button>`;
    })
    .join('');

  els.rankGrid.innerHTML = RANKS.map(
    (r) => `<button type="button" class="rank-btn" data-rank="${r.value}">${r.code}</button>`
  ).join('');
}

function resetInputState() {
  state.numBuffer = '';
  state.selectedRank = null;
  state.selectedSuit = null;
  state.pendingTenPrefix = false;
  renderNumDisplay();
  renderPickerSelection();
}

function renderNumDisplay() {
  if (!state.numBuffer) {
    els.numInputDisplay.textContent = '1–52';
    els.numInputDisplay.classList.add('placeholder');
  } else {
    els.numInputDisplay.textContent = state.numBuffer;
    els.numInputDisplay.classList.remove('placeholder');
  }
}

function renderPickerSelection() {
  els.suitRow.querySelectorAll('.suit-btn').forEach((btn) => {
    btn.classList.toggle('selected', btn.dataset.suit === state.selectedSuit);
  });
  els.rankGrid.querySelectorAll('.rank-btn').forEach((btn) => {
    btn.classList.toggle('selected', Number(btn.dataset.rank) === state.selectedRank);
  });

  const rText = state.selectedRank ? rankByValue(state.selectedRank).code : '';
  const sText = state.selectedSuit ? SUITS[state.selectedSuit].symbol : '';
  els.pickerSelection.textContent = rText || sText ? `${rText}${sText}` : '—';
}

// ---------- Sub-Controls & Mode Switching ----------
function renderSubControls() {
  if (state.mode === 'next-prev') {
    els.subControls.classList.remove('hidden');
    els.subControls.innerHTML = `
      <div class="segmented" role="group" aria-label="Direction">
        <button type="button" class="seg-btn ${settings.nextPrevDir === 'both' ? 'active' : ''}" data-dir="both">Both</button>
        <button type="button" class="seg-btn ${settings.nextPrevDir === 'next' ? 'active' : ''}" data-dir="next">Next (+1)</button>
        <button type="button" class="seg-btn ${settings.nextPrevDir === 'prev' ? 'active' : ''}" data-dir="prev">Prev (−1)</button>
      </div>
    `;
    els.subControls.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.nextPrevDir = btn.dataset.dir;
        saveSettings(settings);
        renderSubControls();
        nextQuestion();
      });
    });
  } else {
    els.subControls.classList.add('hidden');
    els.subControls.innerHTML = '';
  }
}

function setMode(mode, forcedPos = null) {
  clearAutoAdvance();
  if (state.speedActive && mode !== 'speed') {
    stopSpeedRun(false);
  }
  state.mode = mode;

  els.modePills.forEach((pill) => {
    const active = pill.dataset.mode === mode;
    pill.classList.toggle('active', active);
    pill.setAttribute('aria-selected', String(active));
  });

  renderSubControls();

  if (mode === 'speed') {
    els.speedHud.classList.add('hidden');
    els.drillStage.classList.add('hidden');
    els.speedLobby.classList.remove('hidden');
    els.speedResultBox.classList.add('hidden');
  } else {
    els.speedHud.classList.add('hidden');
    els.speedLobby.classList.add('hidden');
    els.drillStage.classList.remove('hidden');
    nextQuestion(forcedPos);
  }
}

// ---------- Question Generation ----------
function chooseQuestionType() {
  if (state.mode === 'card-to-pos') return 'card-to-pos';
  if (state.mode === 'pos-to-card') return 'pos-to-card';
  if (state.mode === 'mixed') {
    return Math.random() < 0.5 ? 'card-to-pos' : 'pos-to-card';
  }
  if (state.mode === 'next-prev') {
    if (settings.nextPrevDir === 'next') return 'next';
    if (settings.nextPrevDir === 'prev') return 'prev';
    return Math.random() < 0.5 ? 'next' : 'prev';
  }
  // weak or speed: mix all core recall types
  const pool = ['card-to-pos', 'pos-to-card', 'next', 'prev'];
  return pool[Math.floor(Math.random() * pool.length)];
}

function nextQuestion(forcedPos = null) {
  clearAutoAdvance();
  resetInputState();

  const c = activeConfig();
  const allowed = getRangePositions(settings.range);
  const pos =
    forcedPos != null
      ? forcedPos
      : pickNextPosition(progress, allowed, state.mode, state.lastPosition);
  state.lastPosition = pos;

  const type = chooseQuestionType();
  const card = getCardAtPosition(pos, c);

  let targetCard = null;
  let targetPos = null;
  let badgeText = '';
  let questionText = '';

  if (type === 'card-to-pos') {
    targetPos = pos;
    badgeText = 'Card → Position';
    questionText = 'What stack position (1–52) is this card?';
  } else if (type === 'pos-to-card') {
    targetCard = card;
    badgeText = 'Position → Card';
    questionText = `Which card sits at position #${pos}?`;
  } else if (type === 'next') {
    targetCard = getAdjacentCard(card.value, card.suit, 1, c);
    badgeText = 'Next Card (+1)';
    questionText = 'What is the NEXT card in the stack?';
  } else if (type === 'prev') {
    targetCard = getAdjacentCard(card.value, card.suit, -1, c);
    badgeText = 'Previous Card (−1)';
    questionText = 'What is the PREVIOUS card in the stack?';
  }

  const hints = getMentalMathHints(type, { position: pos, card }, c);

  state.current = {
    type,
    position: pos,
    card,
    targetCard,
    targetPos,
    hints,
    revealedHints: 0,
    startedAt: performance.now(),
    answered: false,
    usedHint: false,
  };

  // Render prompt
  els.promptBadge.textContent = badgeText;
  els.promptQuestion.textContent = questionText;
  els.promptVisual.innerHTML =
    type === 'pos-to-card' ? renderPositionMedallionHtml(pos) : renderPlayingCardHtml(card);

  // Switch input surface
  const needsNumber = type === 'card-to-pos';
  els.numpadArea.classList.toggle('hidden', !needsNumber);
  els.cardPickerArea.classList.toggle('hidden', needsNumber);

  // Reset feedback & hints
  els.feedbackBanner.className = 'feedback-banner hidden';
  els.feedbackBanner.textContent = '';
  els.nextQuestionBtn.classList.add('hidden');
  els.hintBtn.classList.toggle('hidden', state.speedActive);

  if (settings.autoHint && !state.speedActive) {
    state.current.revealedHints = 1;
    renderHints();
  } else {
    els.hintBox.classList.add('hidden');
    els.hintBox.innerHTML = '';
  }
}

function renderHints() {
  const cur = state.current;
  if (!cur || cur.revealedHints === 0) {
    els.hintBox.classList.add('hidden');
    els.hintBox.innerHTML = '';
    return;
  }
  const visible = cur.hints.slice(0, cur.revealedHints);
  els.hintBox.innerHTML = visible
    .map(
      (h) => `
      <div class="hint-step">
        <div class="hint-step-title">${h.title}</div>
        <div>${h.detail}</div>
      </div>
    `
    )
    .join('');
  els.hintBox.classList.remove('hidden');
}

function revealNextHint() {
  const cur = state.current;
  if (!cur || state.speedActive) return;
  if (cur.revealedHints < cur.hints.length) {
    cur.revealedHints += 1;
    if (!cur.answered) cur.usedHint = true;
    renderHints();
  }
}

// ---------- Answer Evaluation ----------
function submitNumberAnswer() {
  const cur = state.current;
  if (!cur || cur.answered || cur.type !== 'card-to-pos') return;
  const parsed = parseInt(state.numBuffer, 10);
  if (Number.isNaN(parsed) || parsed < 1 || parsed > 52) return;

  const isCorrect = parsed === cur.targetPos;
  handleAnswerResult(isCorrect, `#${cur.targetPos}`, `#${parsed}`);
}

function submitCardAnswer() {
  const cur = state.current;
  if (!cur || cur.answered || cur.type === 'card-to-pos') return;
  if (!state.selectedRank || !state.selectedSuit) return;

  const isCorrect =
    state.selectedRank === cur.targetCard.value &&
    state.selectedSuit === cur.targetCard.suit;
  const userStr = `${rankByValue(state.selectedRank).code}${SUITS[state.selectedSuit].symbol}`;
  handleAnswerResult(isCorrect, formatCard(cur.targetCard), userStr);
}

function handleAnswerResult(isCorrect, expectedText, userText) {
  const cur = state.current;
  cur.answered = true;
  const elapsedMs = Math.round(performance.now() - cur.startedAt);
  const secStr = (elapsedMs / 1000).toFixed(1);

  recordResult(progress, cur.position, isCorrect, elapsedMs, cur.usedHint);
  saveProgress(activeConfig(), progress);
  updateHeader();

  if (isCorrect) {
    els.feedbackBanner.className = 'feedback-banner correct';
    els.feedbackBanner.textContent = `✓ Correct! ${expectedText} (${secStr}s)`;
  } else {
    els.feedbackBanner.className = 'feedback-banner wrong';
    els.feedbackBanner.textContent = `✗ You answered ${userText} — correct is ${expectedText}`;
    if (!state.speedActive) {
      cur.revealedHints = cur.hints.length;
      renderHints();
    }
  }

  if (state.speedActive) {
    state.speedTotal += 1;
    if (isCorrect) state.speedCorrect += 1;
    updateSpeedHudStats();

    if (state.speedVariant === 'race20' && state.speedTotal >= 20) {
      finishSpeedRun();
      return;
    }

    const delay = isCorrect ? 320 : 850;
    state.autoAdvanceTimer = setTimeout(() => nextQuestion(), delay);
    return;
  }

  els.nextQuestionBtn.classList.remove('hidden');
  if (isCorrect) {
    state.autoAdvanceTimer = setTimeout(() => nextQuestion(), 800);
  }
}

// ---------- Speed Run ----------
function startSpeedRun() {
  clearAutoAdvance();
  state.speedActive = true;
  state.speedStartMs = performance.now();
  state.speedCorrect = 0;
  state.speedTotal = 0;

  els.speedLobby.classList.add('hidden');
  els.speedHud.classList.remove('hidden');
  els.drillStage.classList.remove('hidden');
  updateSpeedHudStats();
  nextQuestion();

  const tick = () => {
    if (!state.speedActive) return;
    const elapsed = performance.now() - state.speedStartMs;
    if (state.speedVariant === 'sprint60') {
      const rem = Math.max(0, 60000 - elapsed);
      els.speedTimer.textContent = `${(rem / 1000).toFixed(1)}s`;
      if (rem <= 0) {
        finishSpeedRun();
        return;
      }
    } else {
      els.speedTimer.textContent = `${(elapsed / 1000).toFixed(1)}s`;
    }
    state.speedRaf = requestAnimationFrame(tick);
  };
  state.speedRaf = requestAnimationFrame(tick);
}

function updateSpeedHudStats() {
  const acc =
    state.speedTotal > 0 ? Math.round((state.speedCorrect / state.speedTotal) * 100) : 100;
  els.speedScore.textContent =
    state.speedVariant === 'race20'
      ? `${state.speedTotal}/20`
      : String(state.speedCorrect);
  els.speedAcc.textContent = `${acc}%`;
}

function stopSpeedRun(showSummary = false) {
  state.speedActive = false;
  if (state.speedRaf) {
    cancelAnimationFrame(state.speedRaf);
    state.speedRaf = null;
  }
  clearAutoAdvance();
  els.speedHud.classList.add('hidden');
  els.drillStage.classList.add('hidden');
  els.speedLobby.classList.remove('hidden');
  if (!showSummary) {
    els.speedResultBox.classList.add('hidden');
  }
}

function finishSpeedRun() {
  const totalMs = Math.round(performance.now() - state.speedStartMs);
  const acc =
    state.speedTotal > 0 ? Math.round((state.speedCorrect / state.speedTotal) * 100) : 0;
  let isNewBest = false;

  if (state.speedVariant === 'sprint60') {
    const prev = progress.speedBests.sprint60;
    if (!prev || state.speedCorrect > prev.correct || (state.speedCorrect === prev.correct && acc > prev.accuracy)) {
      progress.speedBests.sprint60 = {
        correct: state.speedCorrect,
        accuracy: acc,
        date: new Date().toLocaleDateString(),
      };
      isNewBest = true;
    }
  } else {
    const prev = progress.speedBests.race20;
    if (acc >= 80 && (!prev || totalMs < prev.timeMs)) {
      progress.speedBests.race20 = {
        timeMs: totalMs,
        accuracy: acc,
        date: new Date().toLocaleDateString(),
      };
      isNewBest = true;
    }
  }

  saveProgress(activeConfig(), progress);
  stopSpeedRun(true);

  const headline = isNewBest ? '🏆 New Personal Best!' : 'Run Complete';
  const detail =
    state.speedVariant === 'sprint60'
      ? `<strong>${state.speedCorrect}</strong> correct in 60s (${acc}% accuracy)`
      : `<strong>${(totalMs / 1000).toFixed(1)}s</strong> for 20 cards (${state.speedCorrect}/20 · ${acc}%)`;

  els.speedResultBox.innerHTML = `<div style="font-weight:800;margin-bottom:4px;color:var(--accent)">${headline}</div><div>${detail}</div>`;
  els.speedResultBox.classList.remove('hidden');
}

// ---------- Coach View ----------
function renderCoachView() {
  const c = activeConfig();
  const startCard = getCardAtPosition(1, c);
  const suitOrder = SUIT_ORDERS[c.suitOrder];
  const suitSymbols = suitOrder.suits.map((s) => SUITS[s].symbol).join(' → ');

  els.coachConfigSummary.textContent = `Active Stack: +${c.step} step · ${suitOrder.label} · Starting on #1 = ${formatCard(startCard)}`;

  els.coachRules.innerHTML = `
    <div class="coach-rule">
      <strong>1. Suit Cycle (${c.suitOrder})</strong>
      Every card advances 1 suit: ${suitSymbols} (${suitOrder.mnemonic}). Every 4 cards returns to the same suit; every 13 cards advances the suit by +1 while keeping the exact same value.
    </div>
    <div class="coach-rule">
      <strong>2. Value Step (+${c.step} / −${c.step})</strong>
      Add ${c.step} for the next card (wrap past K=13 by subtracting 13). Subtract ${c.step} for the previous card (wrap below A=1 by adding 13).
    </div>
    <div class="coach-rule">
      <strong>3. Card → Position Shortcut</strong>
      Find value distance from ${formatCard(startCard)} (mod 13). Add 13 until divisible by ${c.step}, divide by ${c.step} for your base step (0–12). Check the suit there, then add <strong>13</strong> for each suit step forward to match your card. Add 1 for 1-based position.
    </div>
    <div class="coach-rule">
      <strong>4. Position → Card Shortcut</strong>
      Let k = position − 1. Suit is k mod 4 steps from ${SUITS[c.startSuit].symbol}. For value, reduce k mod 13 first, multiply by ${c.step}, add ${c.startValue} (${rankByValue(c.startValue).code}), and reduce into 1–13.
    </div>
  `;

  const anchors = getQuarterAnchors(c);
  els.anchorGrid.innerHTML = anchors
    .map(
      (a) => `
      <div class="anchor-card">
        <div class="anchor-pos">#${a.position}</div>
        <div class="anchor-val ${a.color === 'red' ? 'red' : ''}">${formatCard(a)}</div>
      </div>
    `
    )
    .join('');

  renderWorkedExample();
}

function renderWorkedExample() {
  const c = activeConfig();
  const pos = Math.floor(Math.random() * 52) + 1;
  const card = getCardAtPosition(pos, c);
  const c2p = getMentalMathHints('card-to-pos', { position: pos, card }, c);
  const p2c = getMentalMathHints('pos-to-card', { position: pos, card }, c);

  els.workedExample.innerHTML = `
    <div class="coach-rule">
      <strong>Card → Position: ${formatCard(card)} → #${pos}</strong>
      ${c2p.map((s) => `<div style="margin-top:4px"><em>${s.title}:</em> ${s.detail}</div>`).join('')}
    </div>
    <div class="coach-rule">
      <strong>Position → Card: #${pos} → ${formatCard(card)}</strong>
      ${p2c.map((s) => `<div style="margin-top:4px"><em>${s.title}:</em> ${s.detail}</div>`).join('')}
    </div>
  `;
}

// ---------- Progress & Heatmap View ----------
function renderProgressView() {
  const c = activeConfig();
  const summary = summarizeProgress(progress);

  els.kpiMastered.textContent = `${summary.mastered} / 52`;
  els.kpiAccuracy.textContent = `${summary.accuracy}%`;
  els.kpiSpeed.textContent = summary.avgSec === '—' ? '—' : `${summary.avgSec}s`;
  els.kpiBestStreak.textContent = String(summary.bestStreak);
  els.kpiDueBadge.textContent = `${summary.due} due`;

  const s60 = progress.speedBests.sprint60;
  const r20 = progress.speedBests.race20;
  els.speedBestsGrid.innerHTML = `
    <div class="best-box">
      <div class="muted-sm">60s Sprint</div>
      <div style="font-weight:800;font-size:16px;margin-top:2px">
        ${s60 ? `${s60.correct} cards (${s60.accuracy}%)` : 'No run yet'}
      </div>
    </div>
    <div class="best-box">
      <div class="muted-sm">20-Card Race (≥80%)</div>
      <div style="font-weight:800;font-size:16px;margin-top:2px">
        ${r20 ? `${(r20.timeMs / 1000).toFixed(1)}s (${r20.accuracy}%)` : 'No run yet'}
      </div>
    </div>
  `;

  const deck = buildDeck(c);
  els.heatmapGrid.innerHTML = deck
    .map((card) => {
      const item = progress.items[String(card.position)];
      const level = getMasteryLevel(item);
      const accStr =
        item && item.attempts > 0
          ? `${Math.round((item.correct / item.attempts) * 100)}%`
          : 'new';
      return `
        <button type="button" class="heat-cell level-${level}" data-pos="${card.position}">
          <span class="heat-pos">#${card.position}</span>
          <span class="heat-card ${card.color === 'red' ? 'red' : ''}">${formatCard(card)}</span>
          <span class="heat-meta">${accStr}</span>
        </button>
      `;
    })
    .join('');

  els.heatmapGrid.querySelectorAll('.heat-cell').forEach((cell) => {
    cell.addEventListener('click', () => openCardDetail(Number(cell.dataset.pos)));
  });
}

function openCardDetail(pos) {
  const c = activeConfig();
  const card = getCardAtPosition(pos, c);
  const item = getItemStats(progress, pos);
  const prevCard = getAdjacentCard(card.value, card.suit, -1, c);
  const nextCard = getAdjacentCard(card.value, card.suit, 1, c);
  const hints = getMentalMathHints('card-to-pos', { position: pos, card }, c);

  state.inspectedPos = pos;
  els.detailTitle.textContent = `#${pos} · ${formatCard(card)} (${formatCardFull(card)})`;
  els.detailBody.innerHTML = `
    <div style="display:flex;justify-content:space-between;background:var(--surface-2);padding:10px 12px;border-radius:10px;font-size:13px">
      <span>Prev: <strong>${formatCard(prevCard)}</strong></span>
      <span>Attempts: <strong>${item.attempts}</strong></span>
      <span>Next: <strong>${formatCard(nextCard)}</strong></span>
    </div>
    <div class="coach-steps" style="margin-top:0">
      ${hints
        .map(
          (h) => `
          <div class="coach-rule">
            <strong>${h.title}</strong>
            ${h.detail}
          </div>
        `
        )
        .join('')}
    </div>
  `;
  els.cardDetailDialog.showModal();
}

// ---------- Navigation & Settings ----------
function switchView(viewName) {
  state.view = viewName;
  Object.entries(els.views).forEach(([k, el]) => {
    el.classList.toggle('active', k === viewName);
  });
  els.navBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });

  if (viewName === 'coach') renderCoachView();
  if (viewName === 'progress') renderProgressView();
}

function populateSettingsDialog() {
  els.setStep.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.val) === settings.step);
  });
  els.setSuitOrder.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.val === settings.suitOrder);
  });
  els.setTheme.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.val === settings.theme);
  });
  els.rangeSelect.value = settings.range;
  els.autoHintToggle.checked = Boolean(settings.autoHint);
}

function onConfigChanged() {
  saveSettings(settings);
  progress = loadProgress(activeConfig());
  applyTheme();
  updateHeader();
  buildCardPicker();
  if (state.view === 'coach') renderCoachView();
  if (state.view === 'progress') renderProgressView();
  if (state.mode !== 'speed') nextQuestion();
}

// ---------- Event Listeners ----------
function bindEvents() {
  // Navigation
  els.navBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Modes
  els.modePills.forEach((pill) => {
    pill.addEventListener('click', () => setMode(pill.dataset.mode));
  });

  // Hints & Next
  els.hintBtn.addEventListener('click', revealNextHint);
  els.nextQuestionBtn.addEventListener('click', () => nextQuestion());

  // Touch Numpad
  els.numpadArea.addEventListener('click', (e) => {
    const btn = e.target.closest('.pad-key');
    if (!btn) return;
    if (btn.dataset.digit !== undefined) {
      if (state.numBuffer.length < 2) {
        state.numBuffer += btn.dataset.digit;
        renderNumDisplay();
      }
    } else if (btn.dataset.action === 'backspace') {
      state.numBuffer = state.numBuffer.slice(0, -1);
      renderNumDisplay();
    } else if (btn.dataset.action === 'submit') {
      submitNumberAnswer();
    }
  });

  // Touch Card Picker
  els.suitRow.addEventListener('click', (e) => {
    const btn = e.target.closest('.suit-btn');
    if (!btn || !state.current || state.current.answered) return;
    state.selectedSuit = btn.dataset.suit;
    renderPickerSelection();
    if (state.selectedRank && state.selectedSuit) submitCardAnswer();
  });

  els.rankGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('.rank-btn');
    if (!btn || !state.current || state.current.answered) return;
    state.selectedRank = Number(btn.dataset.rank);
    renderPickerSelection();
    if (state.selectedRank && state.selectedSuit) submitCardAnswer();
  });

  // Speed Run Controls
  els.speedVariantToggle.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.speedVariant = btn.dataset.variant;
      els.speedVariantToggle.querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });
  els.startSpeedBtn.addEventListener('click', startSpeedRun);
  els.speedStopBtn.addEventListener('click', () => stopSpeedRun(false));

  // Coach
  els.newExampleBtn.addEventListener('click', renderWorkedExample);

  // Settings modal
  const openSettings = () => {
    populateSettingsDialog();
    els.settingsDialog.showModal();
  };
  els.openSettingsBtn.addEventListener('click', openSettings);
  els.stackBadgeBtn.addEventListener('click', openSettings);
  els.rangeBadge.addEventListener('click', openSettings);

  els.setStep.querySelectorAll('.seg-btn').forEach((b) => {
    b.addEventListener('click', () => {
      settings.step = Number(b.dataset.val);
      populateSettingsDialog();
      onConfigChanged();
    });
  });

  els.setSuitOrder.querySelectorAll('.seg-btn').forEach((b) => {
    b.addEventListener('click', () => {
      settings.suitOrder = b.dataset.val;
      populateSettingsDialog();
      onConfigChanged();
    });
  });

  els.setTheme.querySelectorAll('.seg-btn').forEach((b) => {
    b.addEventListener('click', () => {
      settings.theme = b.dataset.val;
      populateSettingsDialog();
      saveSettings(settings);
      applyTheme();
    });
  });

  els.rangeSelect.addEventListener('change', () => {
    settings.range = els.rangeSelect.value;
    saveSettings(settings);
    updateHeader();
    if (state.mode !== 'speed') nextQuestion();
  });

  els.autoHintToggle.addEventListener('change', () => {
    settings.autoHint = els.autoHintToggle.checked;
    saveSettings(settings);
  });

  // Card Detail Modal
  els.closeDetailBtn.addEventListener('click', () => els.cardDetailDialog.close());
  els.drillThisCardBtn.addEventListener('click', () => {
    const pos = state.inspectedPos;
    els.cardDetailDialog.close();
    switchView('drill');
    setMode('mixed', pos);
  });

  // Reset Progress Modal
  els.resetProgressBtn.addEventListener('click', () => els.confirmResetDialog.showModal());
  els.cancelResetBtn.addEventListener('click', () => els.confirmResetDialog.close());
  els.confirmResetBtn.addEventListener('click', () => {
    progress = resetProgress(activeConfig());
    updateHeader();
    renderProgressView();
    els.confirmResetDialog.close();
  });

  // Mac Physical Keyboard Shortcuts
  document.addEventListener('keydown', (e) => {
    if (state.view !== 'drill') return;
    if (els.settingsDialog.open || els.cardDetailDialog.open || els.confirmResetDialog.open) return;
    if (state.mode === 'speed' && !state.speedActive) return;

    const cur = state.current;
    if (!cur) return;

    const key = e.key;

    if (cur.answered) {
      if (key === 'Enter' || key === ' ') {
        e.preventDefault();
        nextQuestion();
      }
      return;
    }

    if (key.toLowerCase() === 'h' && cur.type === 'card-to-pos') {
      e.preventDefault();
      revealNextHint();
      return;
    }

    if (cur.type === 'card-to-pos') {
      if (/^[0-9]$/.test(key)) {
        if (state.numBuffer.length < 2) {
          state.numBuffer += key;
          renderNumDisplay();
        }
      } else if (key === 'Backspace') {
        state.numBuffer = state.numBuffer.slice(0, -1);
        renderNumDisplay();
      } else if (key === 'Enter') {
        e.preventDefault();
        submitNumberAnswer();
      }
    } else {
      // Card picker keyboard typing: A, 2-9, 0/T (or 1+0 for 10), J, Q, K + C, H, S, D
      const upper = key.toUpperCase();
      if (upper === 'A') {
        state.selectedRank = 1;
        state.pendingTenPrefix = false;
      } else if (upper === 'J') {
        state.selectedRank = 11;
        state.pendingTenPrefix = false;
      } else if (upper === 'Q') {
        state.selectedRank = 12;
        state.pendingTenPrefix = false;
      } else if (upper === 'K') {
        state.selectedRank = 13;
        state.pendingTenPrefix = false;
      } else if (upper === 'T' || upper === '0') {
        state.selectedRank = 10;
        state.pendingTenPrefix = false;
      } else if (upper === '1') {
        state.pendingTenPrefix = true;
        state.selectedRank = 1;
      } else if (/^[2-9]$/.test(upper)) {
        state.selectedRank = Number(upper);
        state.pendingTenPrefix = false;
      } else if (['C', 'H', 'S', 'D'].includes(upper)) {
        state.selectedSuit = upper;
        state.pendingTenPrefix = false;
      } else if (key === 'Enter' && state.selectedRank && state.selectedSuit) {
        e.preventDefault();
        submitCardAnswer();
        return;
      } else {
        return;
      }

      renderPickerSelection();
      if (state.selectedRank && state.selectedSuit && !state.pendingTenPrefix) {
        submitCardAnswer();
      }
    }
  });
}

// ---------- Init ----------
function init() {
  applyTheme();
  updateHeader();
  buildCardPicker();
  bindEvents();
  setMode('card-to-pos');

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
