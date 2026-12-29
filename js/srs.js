/**
 * Spaced Repetition & Weak-Spot Persistence Engine (localStorage)
 * Tracks per-card/per-position mastery, response times, streaks, and Speed Run bests,
 * isolated per stack configuration key.
 */

import { configKey, DEFAULT_CONFIG } from './stack.js';

const STORAGE_PREFIX = 'si_stebbins_trainer_v1_';
const SETTINGS_KEY = `${STORAGE_PREFIX}settings`;

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      return {
        ...DEFAULT_CONFIG,
        range: 'all', // 'all', 'q1', 'q2', 'q3', 'q4'
        nextPrevDir: 'both', // 'next', 'prev', 'both'
        autoHint: false,
        theme: 'dark', // 'dark' | 'light'
      };
    }
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG,
      range: 'all',
      nextPrevDir: 'both',
      autoHint: false,
      theme: 'dark',
      ...parsed,
      startValue: 1,
      startSuit: 'C',
    };
  } catch {
    return {
      ...DEFAULT_CONFIG,
      range: 'all',
      nextPrevDir: 'both',
      autoHint: false,
      theme: 'dark',
    };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors in private mode
  }
}

function emptyProgress() {
  return {
    items: {}, // keyed by position string "1".."52"
    streak: 0,
    bestStreak: 0,
    totalAttempts: 0,
    totalCorrect: 0,
    speedBests: {
      sprint60: null, // { correct, accuracy, date }
      race20: null,   // { timeMs, accuracy, date }
    },
    updatedAt: Date.now(),
  };
}

export function loadProgress(config) {
  const key = `${STORAGE_PREFIX}prog_${configKey(config)}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return emptyProgress();
    const parsed = JSON.parse(raw);
    return { ...emptyProgress(), ...parsed };
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(config, progress) {
  const key = `${STORAGE_PREFIX}prog_${configKey(config)}`;
  progress.updatedAt = Date.now();
  try {
    localStorage.setItem(key, JSON.stringify(progress));
  } catch {
    // Ignore storage errors
  }
}

export function resetProgress(config) {
  const key = `${STORAGE_PREFIX}prog_${configKey(config)}`;
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore
  }
  return emptyProgress();
}

export function getItemStats(progress, position) {
  const k = String(position);
  if (!progress.items[k]) {
    progress.items[k] = {
      attempts: 0,
      correct: 0,
      streak: 0,
      ease: 2.5,
      intervalMs: 0,
      dueAt: 0,
      avgMs: 0,
      lastSeenAt: 0,
      lastCorrect: null,
    };
  }
  return progress.items[k];
}

/**
 * Record an answer for a stack position (1..52) using a lightweight SM-2 schedule.
 */
export function recordResult(progress, position, isCorrect, responseMs, usedHint = false) {
  const now = Date.now();
  const item = getItemStats(progress, position);
  const clampedMs = Math.max(200, Math.min(responseMs || 3000, 60000));

  item.attempts += 1;
  item.lastSeenAt = now;
  item.lastCorrect = isCorrect;
  item.avgMs =
    item.attempts === 1
      ? clampedMs
      : Math.round(item.avgMs * 0.7 + clampedMs * 0.3);

  progress.totalAttempts += 1;

  if (isCorrect) {
    item.correct += 1;
    progress.totalCorrect += 1;
    progress.streak += 1;
    if (progress.streak > progress.bestStreak) {
      progress.bestStreak = progress.streak;
    }

    // Quality score 3..5 (fast & no hint = 5, slow or hinted = 3)
    const quality = usedHint ? 3 : clampedMs <= 3500 ? 5 : clampedMs <= 7000 ? 4 : 3;
    item.streak += 1;

    if (item.streak === 1) {
      item.intervalMs = 10 * 60 * 1000; // 10 minutes
    } else if (item.streak === 2) {
      item.intervalMs = 60 * 60 * 1000; // 1 hour
    } else {
      item.intervalMs = Math.min(
        30 * 24 * 60 * 60 * 1000,
        Math.round(item.intervalMs * item.ease)
      );
    }

    item.ease = Math.max(
      1.3,
      item.ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))
    );
    item.dueAt = now + item.intervalMs;
  } else {
    progress.streak = 0;
    item.streak = 0;
    item.ease = Math.max(1.3, item.ease - 0.25);
    item.intervalMs = 60 * 1000; // Review again in 1 minute
    item.dueAt = now + item.intervalMs;
  }

  return item;
}

/**
 * Classify a position's mastery level: 'new' | 'weak' | 'learning' | 'mastered'
 */
export function getMasteryLevel(item) {
  if (!item || item.attempts === 0) return 'new';
  const acc = item.correct / item.attempts;
  if (acc < 0.7 || (item.lastCorrect === false && item.streak === 0)) return 'weak';
  if (item.streak >= 3 && acc >= 0.85 && item.avgMs <= 6500) return 'mastered';
  return 'learning';
}

/**
 * Compute priority weight for selecting the next position in a drill.
 * In 'weak' mode, heavily prioritizes missed, overdue, slow, or unseen items.
 */
export function pickNextPosition(progress, allowedPositions, mode, lastPosition = null) {
  const candidates =
    allowedPositions.length > 1
      ? allowedPositions.filter((p) => p !== lastPosition)
      : allowedPositions;

  if (mode !== 'weak') {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  const now = Date.now();
  let totalWeight = 0;
  const weighted = candidates.map((pos) => {
    const item = progress.items[String(pos)];
    let weight = 1;
    if (!item || item.attempts === 0) {
      weight = 6; // Unseen cards need initial exposure
    } else {
      const level = getMasteryLevel(item);
      if (level === 'weak') weight = 14;
      else if (level === 'learning') weight = 6;
      else weight = 1.5;

      if (item.dueAt <= now) weight *= 1.8;
      if (item.avgMs > 6000) weight *= 1.4;
    }
    totalWeight += weight;
    return { pos, weight };
  });

  let r = Math.random() * totalWeight;
  for (const entry of weighted) {
    r -= entry.weight;
    if (r <= 0) return entry.pos;
  }
  return weighted[weighted.length - 1].pos;
}

export function getRangePositions(rangeId) {
  const ranges = {
    all: [1, 52],
    q1: [1, 13],
    q2: [14, 26],
    q3: [27, 39],
    q4: [40, 52],
  };
  const [start, end] = ranges[rangeId] || [1, 52];
  const list = [];
  for (let i = start; i <= end; i++) list.push(i);
  return list;
}

export function summarizeProgress(progress) {
  const now = Date.now();
  let mastered = 0;
  let learning = 0;
  let weak = 0;
  let unseen = 0;
  let due = 0;
  let speedSum = 0;
  let speedCount = 0;

  for (let pos = 1; pos <= 52; pos++) {
    const item = progress.items[String(pos)];
    const level = getMasteryLevel(item);
    if (level === 'mastered') mastered++;
    else if (level === 'learning') learning++;
    else if (level === 'weak') weak++;
    else unseen++;

    if (item && item.attempts > 0) {
      if (item.dueAt <= now) due++;
      speedSum += item.avgMs;
      speedCount++;
    }
  }

  const accuracy =
    progress.totalAttempts > 0
      ? Math.round((progress.totalCorrect / progress.totalAttempts) * 100)
      : 0;
  const avgSec = speedCount > 0 ? (speedSum / speedCount / 1000).toFixed(1) : '—';

  return {
    mastered,
    learning,
    weak,
    unseen,
    due,
    accuracy,
    avgSec,
    streak: progress.streak,
    bestStreak: progress.bestStreak,
    totalAttempts: progress.totalAttempts,
  };
}
