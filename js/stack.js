/**
 * Si Stebbins Stack Math & Mental-Math Coach Engine
 * Pure ES module — zero external dependencies.
 */

export const RANKS = [
  { value: 1, code: 'A', name: 'Ace' },
  { value: 2, code: '2', name: '2' },
  { value: 3, code: '3', name: '3' },
  { value: 4, code: '4', name: '4' },
  { value: 5, code: '5', name: '5' },
  { value: 6, code: '6', name: '6' },
  { value: 7, code: '7', name: '7' },
  { value: 8, code: '8', name: '8' },
  { value: 9, code: '9', name: '9' },
  { value: 10, code: '10', name: '10' },
  { value: 11, code: 'J', name: 'Jack' },
  { value: 12, code: 'Q', name: 'Queen' },
  { value: 13, code: 'K', name: 'King' },
];

export const SUITS = {
  C: { code: 'C', symbol: '♣', name: 'Clubs', color: 'black' },
  H: { code: 'H', symbol: '♥', name: 'Hearts', color: 'red' },
  S: { code: 'S', symbol: '♠', name: 'Spades', color: 'black' },
  D: { code: 'D', symbol: '♦', name: 'Diamonds', color: 'red' },
};

export const SUIT_ORDERS = {
  CHaSeD: {
    id: 'CHaSeD',
    label: 'CHaSeD (♣ ♥ ♠ ♦)',
    suits: ['C', 'H', 'S', 'D'],
    mnemonic: 'Clubs → Hearts → Spades → Diamonds',
  },
  SHoCkeD: {
    id: 'SHoCkeD',
    label: 'SHoCkeD (♠ ♥ ♣ ♦)',
    suits: ['S', 'H', 'C', 'D'],
    mnemonic: 'Spades → Hearts → Clubs → Diamonds',
  },
};

export const DEFAULT_CONFIG = {
  step: 3, // 3 or 4
  suitOrder: 'CHaSeD', // 'CHaSeD' or 'SHoCkeD'
  startValue: 1, // 1..13 (1 = Ace)
  startSuit: 'C', // 'C', 'H', 'S', 'D'
};

// Modular multiplicative inverse mod 13 for supported steps
const MOD_INV_13 = {
  3: 9,  // 3 * 9 = 27 ≡ 1 (mod 13)
  4: 10, // 4 * 10 = 40 ≡ 1 (mod 13)
};

export function mod(n, m) {
  return ((n % m) + m) % m;
}

export function rankByValue(value) {
  const v = mod(value - 1, 13) + 1;
  return RANKS[v - 1];
}

export function cardId(value, suitCode) {
  return `${rankByValue(value).code}${suitCode}`;
}

export function formatCard(card) {
  const r = rankByValue(card.value);
  const s = SUITS[card.suit];
  return `${r.code}${s.symbol}`;
}

export function formatCardFull(card) {
  const r = rankByValue(card.value);
  const s = SUITS[card.suit];
  return `${r.name} of ${s.name}`;
}

export function configKey(config) {
  const c = normalizeConfig(config);
  return `s${c.step}_${c.suitOrder}_${cardId(c.startValue, c.startSuit)}`;
}

export function normalizeConfig(config = {}) {
  const step = config.step === 4 ? 4 : 3;
  const suitOrder = SUIT_ORDERS[config.suitOrder] ? config.suitOrder : 'CHaSeD';
  return { step, suitOrder, startValue: 1, startSuit: 'C' };
}

/**
 * Get the card at stack position (1..52).
 */
export function getCardAtPosition(position, config = DEFAULT_CONFIG) {
  const c = normalizeConfig(config);
  const suits = SUIT_ORDERS[c.suitOrder].suits;
  const startSuitIdx = suits.indexOf(c.startSuit);
  const k = mod(position - 1, 52);
  const value = mod(c.startValue - 1 + k * c.step, 13) + 1;
  const suit = suits[mod(startSuitIdx + k, 4)];
  return {
    position: k + 1,
    value,
    suit,
    rank: rankByValue(value).code,
    symbol: SUITS[suit].symbol,
    color: SUITS[suit].color,
    id: cardId(value, suit),
  };
}

/**
 * Get the 1-indexed stack position (1..52) for a given card (value 1..13, suit 'C'|'H'|'S'|'D').
 */
export function getPositionOfCard(value, suit, config = DEFAULT_CONFIG) {
  const c = normalizeConfig(config);
  const suits = SUIT_ORDERS[c.suitOrder].suits;
  const startSuitIdx = suits.indexOf(c.startSuit);
  const targetSuitIdx = suits.indexOf(suit);
  if (targetSuitIdx < 0) throw new Error(`Invalid suit: ${suit}`);

  const inv = MOD_INV_13[c.step];
  const k13 = mod((value - c.startValue) * inv, 13);
  const k4 = mod(targetSuitIdx - startSuitIdx, 4);
  const suitQuarter = mod(k4 - k13, 4);
  const k = k13 + 13 * suitQuarter;
  return k + 1;
}

/**
 * Build the complete 52-card stack array (index 0 = position 1).
 */
export function buildDeck(config = DEFAULT_CONFIG) {
  const deck = [];
  for (let pos = 1; pos <= 52; pos++) {
    deck.push(getCardAtPosition(pos, config));
  }
  return deck;
}

/**
 * Get the next or previous card in the cyclic stack (wraps 52 <-> 1).
 */
export function getAdjacentCard(value, suit, delta = 1, config = DEFAULT_CONFIG) {
  const c = normalizeConfig(config);
  const suits = SUIT_ORDERS[c.suitOrder].suits;
  const suitIdx = suits.indexOf(suit);
  const nextVal = mod(value - 1 + delta * c.step, 13) + 1;
  const nextSuit = suits[mod(suitIdx + delta, 4)];
  const pos = getPositionOfCard(nextVal, nextSuit, c);
  return getCardAtPosition(pos, c);
}

/**
 * Generate progressive mental-math coaching steps for any drill question.
 * Returns an array of { title, detail } steps.
 */
export function getMentalMathHints(type, prompt, config = DEFAULT_CONFIG) {
  const c = normalizeConfig(config);
  const suits = SUIT_ORDERS[c.suitOrder].suits;
  const suitSymbols = suits.map((s) => SUITS[s].symbol).join(' → ');
  const startCard = getCardAtPosition(1, c);

  if (type === 'next' || type === 'prev') {
    const dir = type === 'next' ? 1 : -1;
    const verb = dir === 1 ? 'Add' : 'Subtract';
    const rawVal = prompt.card.value + dir * c.step;
    const wrapped = rawVal > 13 ? rawVal - 13 : rawVal < 1 ? rawVal + 13 : rawVal;
    const wrapNote =
      rawVal > 13
        ? ` (${rawVal} − 13 = ${wrapped}, which is ${rankByValue(wrapped).name})`
        : rawVal < 1
          ? ` (${rawVal} + 13 = ${wrapped}, which is ${rankByValue(wrapped).name})`
          : ` (${rankByValue(wrapped).name})`;

    const curIdx = suits.indexOf(prompt.card.suit);
    const nextSuit = suits[mod(curIdx + dir, 4)];

    return [
      {
        title: `Step 1 · Value (${dir === 1 ? '+' : '−'}${c.step})`,
        detail: `${rankByValue(prompt.card.value).code} has value ${prompt.card.value}. ${verb} ${c.step}: ${prompt.card.value} ${dir === 1 ? '+' : '−'} ${c.step} = ${rawVal}${wrapNote}.`,
      },
      {
        title: `Step 2 · Suit (${c.suitOrder})`,
        detail: `Cycle is ${suitSymbols}. Moving ${dir === 1 ? 'forward 1' : 'back 1'} from ${SUITS[prompt.card.suit].symbol} gives ${SUITS[nextSuit].symbol} (${SUITS[nextSuit].name}).`,
      },
      {
        title: 'Step 3 · Combine',
        detail: `Put them together: ${rankByValue(wrapped).code}${SUITS[nextSuit].symbol} (${rankByValue(wrapped).name} of ${SUITS[nextSuit].name}).`,
      },
    ];
  }

  if (type === 'pos-to-card') {
    const p = prompt.position;
    const k = p - 1;
    const kMod4 = mod(k, 4);
    const startSuitIdx = suits.indexOf(c.startSuit);
    const targetSuit = suits[mod(startSuitIdx + kMod4, 4)];
    const kMod13 = mod(k, 13);
    const quarterIdx = Math.floor(k / 13);
    const anchorPos = quarterIdx * 13 + 1;
    const anchorCard = getCardAtPosition(anchorPos, c);
    const rawVal = c.startValue + kMod13 * c.step;
    const finalVal = mod(rawVal - 1, 13) + 1;

    return [
      {
        title: 'Step 1 · Steps from Top (or Quarter Anchor)',
        detail: `Position #${p} is k = ${p} − 1 = ${k} step${k === 1 ? '' : 's'} after ${formatCard(startCard)}. (Or ${kMod13} step${kMod13 === 1 ? '' : 's'} after quarter anchor #${anchorPos} = ${formatCard(anchorCard)}.)`,
      },
      {
        title: 'Step 2 · Find the Suit (mod 4)',
        detail: `${k} mod 4 = ${kMod4}. Advance ${kMod4} suit${kMod4 === 1 ? '' : 's'} from ${SUITS[c.startSuit].symbol} in ${suitSymbols} → ${SUITS[targetSuit].symbol}.`,
      },
      {
        title: `Step 3 · Find the Value (×${c.step} mod 13)`,
        detail: `Use k mod 13 = ${kMod13}. Compute ${c.startValue} + (${kMod13} × ${c.step}) = ${rawVal}. Reduce mod 13 → ${finalVal} (${rankByValue(finalVal).name}). Answer: ${rankByValue(finalVal).code}${SUITS[targetSuit].symbol}.`,
      },
    ];
  }

  if (type === 'card-to-pos') {
    const card = prompt.card;
    const startSuitIdx = suits.indexOf(c.startSuit);
    const targetSuitIdx = suits.indexOf(card.suit);
    const diff = mod(card.value - c.startValue, 13);

    // Find smallest non-negative multiple of 13 to add to diff so it divides by c.step
    let multiplesAdded = 0;
    let adjusted = diff;
    while (adjusted % c.step !== 0) {
      adjusted += 13;
      multiplesAdded++;
    }
    const k13 = adjusted / c.step;
    const baseSuit = suits[mod(startSuitIdx + k13, 4)];
    const k4 = mod(targetSuitIdx - startSuitIdx, 4);
    const suitSteps = mod(k4 - k13, 4);
    const pos = k13 + 13 * suitSteps + 1;

    const add13Note =
      multiplesAdded === 0
        ? `${diff} divides cleanly by ${c.step}`
        : `we add ${multiplesAdded}×13 to get ${adjusted}, which divides by ${c.step}`;

    return [
      {
        title: `Step 1 · Value Distance from ${formatCard(startCard)}`,
        detail: `${rankByValue(card.value).code} (${card.value}) − ${rankByValue(c.startValue).code} (${c.startValue}) mod 13 = ${diff}. Since ${add13Note}: ${adjusted} ÷ ${c.step} = ${k13} (base position #${k13 + 1}).`,
      },
      {
        title: 'Step 2 · Align the Suit (+13 = +1 Suit)',
        detail: `At base step ${k13} (#${k13 + 1}), the suit is ${SUITS[baseSuit].symbol}. Target suit ${SUITS[card.suit].symbol} is ${suitSteps} step${suitSteps === 1 ? '' : 's'} ahead in ${suitSymbols}.`,
      },
      {
        title: 'Step 3 · Add 13 per Suit Step',
        detail: `Base #${k13 + 1} + (${suitSteps} × 13) = #${pos}.`,
      },
    ];
  }

  return [];
}

/**
 * Quarter-deck anchors (#1, #14, #27, #40) — all share the same value, cycling through the 4 suits.
 */
export function getQuarterAnchors(config = DEFAULT_CONFIG) {
  return [1, 14, 27, 40].map((pos) => getCardAtPosition(pos, config));
}
