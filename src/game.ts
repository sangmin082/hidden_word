// Pure game rules: no UI, no timers.
import pools from "./pools.json";
import { type Lang, type Model, nearestWord, normalize, overlaps, similarity } from "./sim";

export const MAX_HINTS = 10;
export const MAX_PHASES = 3;
export const ROUNDS = 2;
export const HOT = 95;
export const HAND_SIZE = 5;
export const ENVELOPES = 6;
export const MAX_PLAYERS = ENVELOPES;

export type Player = { name: string; bot: boolean; hand: string[]; used: string[]; score: number; chances: number };
export type Clue = { word: string; pct: number; phase: number; auto: boolean };
export type Guess = { player: number; words: string[] };
export type Award = { player: number; points: number };

export type Stage =
  | "order" // show drawn order
  | "draft" // players pick envelopes
  | "choose" // setter picks the hidden word
  | "hints" // setter gives hints
  | "board" // public clue board before guessing
  | "guess" // guessers enter guesses one by one
  | "reveal" // guesses revealed, points awarded
  | "final";

export type Game = {
  lang: Lang;
  online: boolean; // one device per player: guesses come in simultaneously
  players: Player[];
  order: number[]; // seat order, as player indices
  envelopes: string[][];
  taken: boolean[];
  stage: Stage;
  pos: number; // draft position
  round: number;
  setterPos: number;
  hidden: string;
  phase: number;
  phaseHints: number;
  clues: Clue[];
  endedHot: boolean;
  guesses: Guess[];
  wrong: string[];
  awards: Award[];
  solved: boolean;
};

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newGame(seats: { name: string; bot: boolean }[], lang: Lang, online = false): Game {
  const words = shuffle(pools[lang]);
  return {
    lang,
    online,
    players: seats.map((seat) => ({ ...seat, hand: [], used: [], score: 0, chances: 1 })),
    order: shuffle(seats.map((_, i) => i)),
    envelopes: Array.from({ length: ENVELOPES }, (_, i) => words.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE)),
    taken: Array(ENVELOPES).fill(false),
    stage: "order",
    pos: 0,
    round: 1,
    setterPos: 0,
    hidden: "",
    phase: 1,
    phaseHints: 0,
    clues: [],
    endedHot: false,
    guesses: [],
    wrong: [],
    awards: [],
    solved: false,
  };
}

export const setterOf = (g: Game) => g.order[g.setterPos];
/** Guessers in seat order, starting after the setter. */
export const guessersOf = (g: Game) =>
  g.order.map((_, i) => g.order[(g.setterPos + 1 + i) % g.order.length]).filter((p) => p !== setterOf(g));
export const multiplier = (g: Game) => (g.round === ROUNDS ? 2 : 1);

export function takeEnvelope(g: Game, envelope: number): Game {
  const player = g.order[g.pos];
  return {
    ...g,
    taken: g.taken.map((t, i) => t || i === envelope),
    players: g.players.map((p, i) => (i === player ? { ...p, hand: g.envelopes[envelope] } : p)),
  };
}

export function finishDraftTurn(g: Game): Game {
  return g.pos + 1 < g.order.length ? { ...g, pos: g.pos + 1 } : { ...g, stage: "choose", pos: 0 };
}

export function chooseHidden(g: Game, word: string): Game {
  const s = setterOf(g);
  return {
    ...g,
    players: g.players.map((p, i) => (i === s ? { ...p, used: [...p.used, word] } : p)),
    hidden: word,
    phase: 1,
    clues: [],
    wrong: [],
    stage: "hints",
    phaseHints: 0,
    endedHot: false,
  };
}

export type HintError = "errUnknown" | "errOverlap" | "errDup";

export function giveHint(g: Game, m: Model, raw: string): Game | HintError {
  const word = normalize(raw);
  if (overlaps(word, g.hidden)) return "errOverlap";
  if (g.clues.some((c) => c.word === word)) return "errDup";
  const pct = similarity(m, word, g.hidden);
  if (pct === null) return "errUnknown";
  const next: Game = {
    ...g,
    clues: [...g.clues, { word, pct, phase: g.phase, auto: false }],
    phaseHints: g.phaseHints + 1,
  };
  if (pct >= HOT) return endHints(next, m, true);
  return next.phaseHints >= MAX_HINTS ? endHints(next, m, false) : next;
}

/** Closes the hint phase; without a hot hint the nearest word is revealed automatically. */
export function endHints(g: Game, m: Model, hot = false): Game {
  let clues = g.clues;
  if (!hot) {
    const near = nearestWord(m, g.hidden, [g.hidden, ...clues.map((c) => c.word)]);
    if (near) clues = [...clues, { ...near, phase: g.phase, auto: true }];
  }
  return { ...g, clues, endedHot: hot, stage: g.online ? "guess" : "board", guesses: [] };
}

/** Guessers who have not submitted yet this phase, in seat order. */
export const pendingGuessers = (g: Game) => guessersOf(g).filter((p) => !g.guesses.some((x) => x.player === p));

export function submitGuess(g: Game, player: number, words: string[]): Game {
  if (g.stage !== "guess" || !pendingGuessers(g).includes(player)) return g;
  const allowed = g.players[player].chances > 0 ? 2 : 1;
  const cleaned = [...new Set(words.map(normalize).filter(Boolean))].slice(0, allowed);
  const next: Game = {
    ...g,
    guesses: [...g.guesses, { player, words: cleaned }],
    players: g.players.map((p, i) => (i === player && cleaned.length > 1 ? { ...p, chances: p.chances - 1 } : p)),
  };
  return pendingGuessers(next).length ? next : score(next);
}

function score(g: Game): Game {
  const mult = multiplier(g);
  const winners = g.guesses.filter((x) => x.words.includes(g.hidden)).map((x) => x.player);
  const awards: Award[] = winners.length
    ? winners.map((player) => ({ player, points: mult }))
    : [{ player: setterOf(g), points: g.phase * mult }];
  return {
    ...g,
    stage: "reveal",
    awards,
    solved: winners.length > 0,
    wrong: [...g.wrong, ...g.guesses.flatMap((x) => x.words).filter((w) => w !== g.hidden)],
    players: g.players.map((p, i) => ({
      ...p,
      score: p.score + awards.filter((a) => a.player === i).reduce((s, a) => s + a.points, 0),
    })),
  };
}

export const turnOver = (g: Game) => g.solved || g.phase >= MAX_PHASES;
export const gameOver = (g: Game) =>
  turnOver(g) && g.round === ROUNDS && g.setterPos === g.order.length - 1;

export function afterReveal(g: Game): Game {
  if (!turnOver(g)) return { ...g, stage: "hints", phase: g.phase + 1, phaseHints: 0, endedHot: false };
  if (gameOver(g)) return { ...g, stage: "final" };
  const lastSeat = g.setterPos === g.order.length - 1;
  return { ...g, stage: "choose", round: lastSeat ? g.round + 1 : g.round, setterPos: lastSeat ? 0 : g.setterPos + 1 };
}

/** Who must act next, or null when anyone at the table may continue. */
export function actorOf(g: Game): number | null {
  if (g.stage === "draft") return g.order[g.pos];
  if (g.stage === "choose" || g.stage === "hints") return setterOf(g);
  if (g.stage === "guess" && !g.online) return pendingGuessers(g)[0] ?? null;
  return null;
}

export type Action =
  | { t: "start" }
  | { t: "take"; envelope: number }
  | { t: "draftDone" }
  | { t: "choose"; word: string }
  | { t: "hint"; word: string }
  | { t: "endHints" }
  | { t: "toGuess" }
  | { t: "guess"; words: string[] }
  | { t: "next" };

/**
 * Applies a player's action. `by` is the acting player's index, or null on a shared device
 * (where whoever holds it acts). Actions that are out of turn or invalid leave the game unchanged.
 */
export function apply(g: Game, m: Model, a: Action, by: number | null): Game | HintError {
  const actor = actorOf(g);
  const mine = by === null || by === actor;
  const hand = actor === null ? [] : g.players[actor].hand;
  switch (a.t) {
    case "start":
      return g.stage === "order" ? { ...g, stage: "draft" } : g;
    case "take":
      return g.stage === "draft" && mine && !hand.length && g.taken[a.envelope] === false ? takeEnvelope(g, a.envelope) : g;
    case "draftDone":
      return g.stage === "draft" && mine && hand.length ? finishDraftTurn(g) : g;
    case "choose":
      return g.stage === "choose" && mine && hand.includes(a.word) && !g.players[actor!].used.includes(a.word)
        ? chooseHidden(g, a.word)
        : g;
    case "hint":
      return g.stage === "hints" && mine ? giveHint(g, m, a.word) : g;
    case "endHints":
      return g.stage === "hints" && mine ? endHints(g, m) : g;
    case "toGuess":
      return g.stage === "board" ? { ...g, stage: "guess" } : g;
    case "guess": {
      const player = by ?? actor;
      return player === null ? g : submitGuess(g, player, a.words);
    }
    case "next":
      return g.stage === "reveal" ? afterReveal(g) : g;
  }
}
