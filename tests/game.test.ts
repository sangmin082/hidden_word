import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { botStep, rankCandidates } from "../src/bot";
import * as G from "../src/game";
import pools from "../src/pools.json";
import { type Lang, buildModel, nearestWord, nearestWords, similarity } from "../src/sim";

const load = (lang: Lang) => {
  const bin = readFileSync(`public/vectors/${lang}.bin`);
  return buildModel(readFileSync(`public/vectors/${lang}.words.txt`, "utf8"), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
};
const models = { ko: load("ko"), en: load("en") };
const seats = (bots: boolean[]) => bots.map((bot, i) => ({ name: `P${i + 1}`, bot }));

/** Deals hands and brings a 3-human game to the first setter's word choice. */
function drafted(lang: Lang = "en") {
  let g: G.Game = { ...G.newGame(seats([false, false, false]), lang), stage: "draft" };
  for (let i = 0; i < 3; i++) g = G.finishDraftTurn(G.takeEnvelope(g, i));
  return g;
}

describe("similarity", () => {
  it.each(["ko", "en"] as const)("knows every pool word (%s)", (lang) => {
    expect(pools[lang].filter((w) => !models[lang].index.has(w))).toEqual([]);
    expect(new Set(pools[lang]).size).toBe(pools[lang].length);
    expect(pools[lang].length).toBeGreaterThanOrEqual(G.ENVELOPES * G.HAND_SIZE);
  });
  it("scores related words above unrelated ones", () => {
    expect(similarity(models.en, "cat", "dog")!).toBeGreaterThan(similarity(models.en, "cat", "bridge")!);
    expect(similarity(models.ko, "기차", "열차")!).toBeGreaterThan(similarity(models.ko, "기차", "치즈")!);
    expect(similarity(models.en, "Cat ", "cat")).toBe(100);
    expect(similarity(models.en, "cat", "zzzzqq")).toBeNull();
  });
  it("reveals a nearest word that doesn't contain the target", () => {
    const near = nearestWord(models.ko, "사과", ["사과"])!;
    expect(near.word).not.toContain("사과");
    expect(near.pct).toBeLessThan(100);
  });
});

describe("rules", () => {
  it("deals each player a distinct envelope of five words", () => {
    const g = drafted();
    expect(g.stage).toBe("choose");
    const all = g.players.flatMap((p) => p.hand);
    expect(all).toHaveLength(15);
    expect(new Set(all).size).toBe(15);
  });

  it("rejects unknown, repeated and give-away hints without using a hint", () => {
    let g = G.chooseHidden({ ...drafted(), players: drafted().players }, "apple");
    expect(G.giveHint(g, models.en, "zzzzqq")).toBe("errUnknown");
    expect(G.giveHint(g, models.en, "apples")).toBe("errOverlap");
    g = G.giveHint(g, models.en, "river") as G.Game;
    expect(G.giveHint(g, models.en, "River")).toBe("errDup");
    expect(g.phaseHints).toBe(1);
  });

  it("ends hinting after ten hints and reveals the nearest word", () => {
    let g = G.chooseHidden(drafted(), "apple");
    for (const w of ["river", "king", "music", "war", "clock", "money", "robot", "ghost", "bridge", "soldier"]) {
      expect(g.stage).toBe("hints");
      g = G.giveHint(g, models.en, w) as G.Game;
    }
    expect(g.stage).toBe("board");
    expect(g.clues).toHaveLength(11);
    expect(g.clues[10].auto).toBe(true);
  });

  it("pays the setter 1, 2, 3 for surviving phases, then moves on", () => {
    let g = G.chooseHidden(drafted(), "apple");
    const setter = G.setterOf(g);
    for (let phase = 1; phase <= 3; phase++) {
      g = { ...G.endHints(g, models.en), stage: "guess" };
      const [x, y] = G.guessersOf(g);
      g = G.submitGuess(G.submitGuess(g, x, ["pear"]), y, ["grape"]);
      expect(g.stage).toBe("reveal");
      expect(g.awards).toEqual([{ player: setter, points: phase }]);
      g = G.afterReveal(g);
    }
    expect(g.players[setter].score).toBe(6);
    expect(g.stage).toBe("choose");
    expect(g.setterPos).toBe(1);
  });

  it("pays every correct guesser, spends a chance on a second word, and doubles round 2", () => {
    let g = G.chooseHidden({ ...drafted(), round: 2 }, "apple");
    const [a, b] = G.guessersOf(g);
    g = { ...G.endHints(g, models.en), stage: "guess" };
    g = G.submitGuess(G.submitGuess(g, a, ["pear", " Apple "]), b, ["apple"]);
    expect(g.solved).toBe(true);
    expect(g.players[a].score).toBe(2);
    expect(g.players[b].score).toBe(2);
    expect(g.players[a].chances).toBe(0);
    expect(g.players[b].chances).toBe(1);
    expect(g.players[G.setterOf(g)].score).toBe(0);
  });
});

describe("bots", () => {
  it("usually rank the hidden word near the top from a handful of clues", () => {
    let g = G.chooseHidden(drafted("ko"), "기차");
    for (const w of ["버스", "여행", "철도", "바다"]) g = G.giveHint(g, models.ko, w) as G.Game;
    const guesser = G.guessersOf(g)[0];
    const ranked = rankCandidates({ ...g, players: g.players.map((p) => ({ ...p, hand: [] })) }, models.ko, guesser);
    expect(ranked.indexOf("기차")).toBeLessThan(3);
  });

  it.each(["ko", "en"] as const)("play whole games to the end (%s)", (lang) => {
    for (let n = 2; n <= G.MAX_PLAYERS; n++) {
      let g: G.Game = { ...G.newGame(seats(Array(n).fill(true)), lang), stage: "draft" };
      for (let steps = 0; g.stage !== "final"; steps++) {
        expect(steps).toBeLessThan(2000);
        g = botStep(g, models[lang]) ?? (g.stage === "board" ? { ...g, stage: "guess" } : G.afterReveal(g));
      }
      expect(g.players.every((p) => p.used.length === G.ROUNDS)).toBe(true);
      expect(g.players.reduce((s, p) => s + p.score, 0)).toBeGreaterThan(0);
    }
  });
});

describe("95% scale", () => {
  it.each(["ko", "en"] as const)("gives every pool word about fifteen reachable 95%+ words (%s)", (lang) => {
    for (const target of pools[lang].slice(0, 40)) {
      const top = nearestWords(models[lang], target, [], 20);
      expect(top[0].pct).toBeGreaterThanOrEqual(98);
      expect(top[13].pct).toBeGreaterThanOrEqual(G.HOT);
      expect(top[16].pct).toBeLessThan(G.HOT);
      expect(top.map((x) => x.word)).not.toContain(target + (lang === "ko" ? "의" : "s"));
    }
  });
  it("still ranks far words low", () => {
    expect(similarity(models.en, "bridge", "cat")!).toBeLessThan(50);
    expect(similarity(models.en, "kitten", "cat")!).toBeGreaterThanOrEqual(G.HOT);
  });
});

describe("actions", () => {
  const m = models.en;
  const ok = (g: G.Game, a: G.Action, by: number | null) => G.apply(g, m, a, by) as G.Game;

  it("ignores moves made out of turn", () => {
    let g = G.newGame(seats([false, false, false]), "en", true);
    g = ok(g, { t: "start" }, 0);
    const first = g.order[0];
    const other = g.order[1];
    expect(ok(g, { t: "take", envelope: 0 }, other)).toBe(g);
    g = ok(g, { t: "take", envelope: 0 }, first);
    expect(g.players[first].hand).toHaveLength(5);
    expect(ok(g, { t: "take", envelope: 1 }, first)).toBe(g);
    expect(ok(g, { t: "draftDone" }, other)).toBe(g);
    expect(ok(g, { t: "draftDone" }, first).pos).toBe(1);
  });

  it("lets online guessers answer in any order and scores once all are in", () => {
    let g: G.Game = { ...G.newGame(seats([false, false, false]), "en", true), stage: "draft" };
    for (let i = 0; i < 3; i++) g = G.finishDraftTurn(G.takeEnvelope(g, i));
    const setter = G.setterOf(g);
    const word = g.players[setter].hand[0];
    g = ok(g, { t: "choose", word }, setter);
    expect(G.apply(g, m, { t: "hint", word: "zzzzqq" }, setter)).toBe("errUnknown");
    g = ok(g, { t: "endHints" }, setter);
    expect(g.stage).toBe("guess");
    const [a, b] = G.guessersOf(g);
    expect(ok(g, { t: "guess", words: ["x"] }, setter)).toBe(g);
    g = ok(g, { t: "guess", words: ["nope"] }, b);
    expect(g.stage).toBe("guess");
    expect(ok(g, { t: "guess", words: ["again"] }, b)).toBe(g);
    g = ok(g, { t: "guess", words: [word] }, a);
    expect(g.stage).toBe("reveal");
    expect(g.awards).toEqual([{ player: a, points: 1 }]);
  });

  it("gives a second word only to players who still have a chance", () => {
    let g = G.chooseHidden(drafted(), "apple");
    g = { ...G.endHints(g, m), stage: "guess" };
    const [a] = G.guessersOf(g);
    g = { ...g, players: g.players.map((p, i) => (i === a ? { ...p, chances: 0 } : p)) };
    g = G.submitGuess(g, a, ["pear", "apple"]);
    expect(g.guesses[0].words).toEqual(["pear"]);
  });
});
