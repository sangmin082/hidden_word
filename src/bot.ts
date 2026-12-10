// Computer players. They only use what a human in the same seat could see.
import pools from "./pools.json";
import * as G from "./game";
import { type Model, overlaps, similarity } from "./sim";

const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];
const HINTS_PER_PHASE = 3;
/** Chance that a bot settles on its best-fitting candidate, by hint phase. */
const SHARPNESS = [0.1, 0.2, 0.3];

/** Vague-but-honest hints: pool nouns whose score sits in a band that tightens each phase. */
function botHints(g: G.Game, m: Model): string[] {
  const target = 30 + g.phase * 8;
  return pools[g.lang]
    .filter((w) => !overlaps(w, g.hidden) && !g.clues.some((c) => c.word === w))
    .map((w) => ({ w, off: Math.abs((similarity(m, w, g.hidden) ?? 0) - target) + Math.random() * 6 }))
    .sort((a, b) => a.off - b.off)
    .slice(0, HINTS_PER_PHASE)
    .map((x) => x.w);
}

/** Pool nouns ranked by how well their similarity to each clue matches the published score. */
export function rankCandidates(g: G.Game, m: Model, player: number): string[] {
  const mine = g.players[player].hand;
  return pools[g.lang]
    .filter((w) => !mine.includes(w) && !g.wrong.includes(w) && !g.clues.some((c) => overlaps(c.word, w)))
    .map((w) => ({ w, err: g.clues.reduce((s, c) => s + ((similarity(m, c.word, w) ?? 0) - c.pct) ** 2, 0) }))
    .sort((a, b) => a.err - b.err)
    .map((x) => x.w);
}

function botGuess(g: G.Game, m: Model, player: number): string[] {
  const ranked = rankCandidates(g, m, player);
  const sharp = Math.random() < SHARPNESS[g.phase - 1];
  const first = sharp ? ranked[0] : pick(ranked.slice(1, 9));
  const spendChance = g.players[player].chances > 0 && g.phase === G.MAX_PHASES;
  return spendChance ? [first, sharp ? ranked[1] : ranked[0]] : [first];
}

/** If it is a bot's move, returns the state after that move; otherwise null. */
export function botStep(g: G.Game, m: Model): G.Game | null {
  if (g.stage === "draft") {
    const player = g.order[g.pos];
    if (!g.players[player].bot) return null;
    const free = g.taken.flatMap((t, i) => (t ? [] : [i]));
    return G.finishDraftTurn(G.takeEnvelope(g, pick(free)));
  }
  const setter = g.players[G.setterOf(g)];
  if (g.stage === "choose" && setter.bot) {
    return G.chooseHidden(g, pick(setter.hand.filter((w) => !setter.used.includes(w))));
  }
  if (g.stage === "hints" && setter.bot) {
    let next = g;
    for (const hint of botHints(g, m)) {
      const result = G.giveHint(next, m, hint);
      if (typeof result !== "string") next = result;
      if (next.stage !== "hints") return next;
    }
    return G.endHints(next, m);
  }
  if (g.stage === "guess") {
    // Online, bots answer alongside the humans; on a shared device, in seat order.
    const waiting = G.pendingGuessers(g);
    const player = (g.online ? waiting : waiting.slice(0, 1)).find((p) => g.players[p].bot);
    return player === undefined ? null : G.submitGuess(g, player, botGuess(g, m, player));
  }
  return null;
}
