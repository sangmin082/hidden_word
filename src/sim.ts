// Word-similarity engine backed by compact int8 word vectors (see tools/build_vectors.py).
export type Lang = "ko" | "en";

export type Model = {
  words: string[];
  index: Map<string, number>;
  vec: Int8Array;
  norms: Float32Array;
};

const DIM = 100;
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
  const norms = new Float32Array(words.length);
  for (let i = 0; i < words.length; i++) {
    let s = 0;
    for (let d = i * DIM, e = d + DIM; d < e; d++) s += vec[d] * vec[d];
    norms[i] = Math.sqrt(s) || 1;
  }
  return { words, index: new Map(words.map((w, i) => [w, i])), vec, norms };
}

export const normalize = (w: string) => w.trim().toLowerCase().replace(/\s+/g, "");

function cosine(m: Model, i: number, j: number) {
  let s = 0;
  const a = i * DIM;
  const b = j * DIM;
  for (let d = 0; d < DIM; d++) s += m.vec[a + d] * m.vec[b + d];
  return s / (m.norms[i] * m.norms[j]);
}

/** Maps a cosine to the 0–100 score shown to players; unrelated words sit near cosine 0.1. */
const toPercent = (cos: number) => Math.round(100 * Math.pow(Math.min(1, Math.max(0, (cos - 0.1) / 0.9)), 0.6));

/** Similarity score (0–100) between two words, or null when a word is unknown. */
export function similarity(m: Model, a: string, b: string): number | null {
  const i = m.index.get(normalize(a));
  const j = m.index.get(normalize(b));
  if (i === undefined || j === undefined) return null;
  return i === j ? 100 : toPercent(cosine(m, i, j));
}

/** True when one word contains the other (inflections, plurals, compounds). */
export const overlaps = (a: string, b: string) => a.includes(b) || b.includes(a);

/** The common word closest to `target` that doesn't overlap any word in `exclude`. */
export function nearestWord(m: Model, target: string, exclude: string[]): { word: string; pct: number } | null {
  const t = m.index.get(normalize(target));
  if (t === undefined) return null;
  let best = -1;
  let bestCos = -2;
  const n = Math.min(CLUE_CANDIDATES, m.words.length);
  for (let i = 0; i < n; i++) {
    if (i === t) continue;
    const c = cosine(m, t, i);
    if (c > bestCos && !exclude.some((x) => overlaps(m.words[i], x))) {
      best = i;
      bestCos = c;
    }
  }
  return best < 0 ? null : { word: m.words[best], pct: toPercent(bestCos) };
}
