// Word-similarity engine backed by compact int8 word vectors (see tools/build_vectors.py).
export type Lang = "ko" | "en";

export type Model = {
  dim: number;
  words: string[];
  index: Map<string, number>;
  vec: Int8Array;
  norms: Float32Array;
};

/** Only reasonably common words are offered as automatic clues. */
const CLUE_CANDIDATES = 20000;
const cache: Partial<Record<Lang, Promise<Model>>> = {};

export function loadModel(lang: Lang): Promise<Model> {
  return (cache[lang] ??= (async () => {
    const base = `${import.meta.env.BASE_URL}vectors/${lang}`;
    const [wordsRes, binRes] = await Promise.all([fetch(`${base}.words.txt`), fetch(`${base}.bin`)]);
    if (!wordsRes.ok || !binRes.ok) throw new Error("vector files missing");
    return buildModel(await wordsRes.text(), await binRes.arrayBuffer());
  })().catch((e) => {
    delete cache[lang];
    throw e;
  }));
}

export function buildModel(wordList: string, buffer: ArrayBuffer): Model {
  const words = wordList.split("\n");
  const vec = new Int8Array(buffer);
  const dim = vec.length / words.length;
  const norms = new Float32Array(words.length);
  for (let i = 0; i < words.length; i++) {
    let s = 0;
    for (let d = i * dim, e = d + dim; d < e; d++) s += vec[d] * vec[d];
    norms[i] = Math.sqrt(s) || 1;
  }
  return { dim, words, index: new Map(words.map((w, i) => [w, i])), vec, norms };
}

export const normalize = (w: string) => w.trim().toLowerCase().replace(/\s+/g, "");

function cosine(m: Model, i: number, j: number) {
  let s = 0;
  const a = i * m.dim;
  const b = j * m.dim;
  for (let d = 0; d < m.dim; d++) s += m.vec[a + d] * m.vec[b + d];
  return s / (m.norms[i] * m.norms[j]);
}

const KO_PARTICLES = ["에서", "으로", "의", "을", "를", "은", "는", "에", "도", "과", "와", "로"];
/**
 * Common words that are not just another listed word plus a particle or plural ending
 * (눈의, 숲을, apples). Only these are offered as clues and counted as neighbours.
 */
const plainLists = new WeakMap<Model, number[]>();
function plainWords(m: Model): number[] {
  let list = plainLists.get(m);
  if (!list) {
    list = [];
    const n = Math.min(CLUE_CANDIDATES, m.words.length);
    for (let i = 0; i < n; i++) {
      const w = m.words[i];
      const endings = /[가-힣]/.test(w) ? KO_PARTICLES : ["es", "s"];
      if (!endings.some((e) => w.length > e.length && w.endsWith(e) && m.index.has(w.slice(0, -e.length)))) list.push(i);
    }
    plainLists.set(m, list);
  }
  return list;
}

/** How many of a target's closest words score 95% or more. */
const HOT_NEIGHBOURS = 15;

/**
 * Cosines that mark the 1st, 15th, 100th and 1000th closest common words to a target.
 * Scores are graded against these, so every target has reachable 95%+ words.
 */
const ladders = new WeakMap<Model, Map<number, number[]>>();
function ladder(m: Model, target: number): number[] {
  let cache = ladders.get(m);
  if (!cache) ladders.set(m, (cache = new Map()));
  let steps = cache.get(target);
  if (!steps) {
    const plain = plainWords(m);
    const all = Float32Array.from(plain, (i) => (i === target ? -2 : cosine(m, target, i)));
    all.sort();
    steps = [1, HOT_NEIGHBOURS, 100, 1000].map((rank) => all[all.length - rank]);
    cache.set(target, steps);
  }
  return steps;
}

const BASELINE = 0.05; // cosine of unrelated words
const between = (x: number, lo: number, hi: number) => (hi > lo ? Math.min(1, Math.max(0, (x - lo) / (hi - lo))) : 1);

/** Maps a cosine to the 0–100 score shown to players, relative to the target's own neighbours. */
function toPercent(m: Model, target: number, cos: number): number {
  const [c1, cHot, c100, c1000] = ladder(m, target);
  if (cos >= cHot) return Math.min(99, Math.round(95 + 4 * between(cos, cHot, c1)));
  if (cos >= c100) return Math.min(94, Math.round(80 + 15 * between(cos, c100, cHot)));
  if (cos >= c1000) return Math.min(79, Math.round(50 + 30 * between(cos, c1000, c100)));
  return Math.min(49, Math.round(50 * between(cos, BASELINE, c1000)));
}

/** How close `word` is to `target` (0–100), or null when either word is unknown. */
export function similarity(m: Model, word: string, target: string): number | null {
  const i = m.index.get(normalize(word));
  const j = m.index.get(normalize(target));
  if (i === undefined || j === undefined) return null;
  return i === j ? 100 : toPercent(m, j, cosine(m, i, j));
}

/** True when one word contains the other (inflections, plurals, compounds). */
export const overlaps = (a: string, b: string) => a.includes(b) || b.includes(a);

/** Common words closest to `target`, best first, skipping any that overlap a word in `exclude`. */
export function nearestWords(m: Model, target: string, exclude: string[], count: number): { word: string; pct: number }[] {
  const t = m.index.get(normalize(target));
  if (t === undefined) return [];
  const scored: { i: number; cos: number }[] = [];
  for (const i of plainWords(m)) if (i !== t) scored.push({ i, cos: cosine(m, t, i) });
  scored.sort((a, b) => b.cos - a.cos);
  const out: { word: string; pct: number }[] = [];
  for (const { i, cos } of scored) {
    if (out.length >= count) break;
    if (!exclude.some((x) => overlaps(m.words[i], x))) out.push({ word: m.words[i], pct: toPercent(m, t, cos) });
  }
  return out;
}

export const nearestWord = (m: Model, target: string, exclude: string[]) => nearestWords(m, target, exclude, 1)[0] ?? null;
