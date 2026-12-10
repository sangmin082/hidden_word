"""Build the app's compact word-vector files from a full fastText model.

usage: python3 tools/build_vectors.py <lang> <cc.xx.300.bin> <dictionary.txt> <frequent_count>

The vocabulary is the model's most frequent words (so everyday and inflected forms work),
followed by every dictionary headword. Words the model never saw get a vector from its
subword units, so every dictionary word can be scored.

Output: public/vectors/<lang>.words.txt (one word per line; frequent words first)
        public/vectors/<lang>.bin       (int8, N x DIM, row-major)

Sources used for the shipped files:
  models       https://fasttext.cc/docs/en/crawl-vectors.html (cc.ko.300.bin, cc.en.300.bin)
  ko headwords https://github.com/acidsound/korean_wordlist (wordslist.txt)
  en headwords https://github.com/dwyl/english-words (words_alpha.txt)
"""
import json, os, re, sys
import numpy as np
from gensim.models.fasttext import load_facebook_vectors

DIM = 64
lang, model_path, dict_path, frequent = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
root = os.path.join(os.path.dirname(__file__), "..")
pat = re.compile(r"^[가-힣]{1,8}$") if lang == "ko" else re.compile(r"^[a-z]{2,16}$")
pool = json.load(open(os.path.join(root, "src", "pools.json"), encoding="utf-8"))[lang]

kv = load_facebook_vectors(model_path)
words, seen = [], set()
for w in kv.index_to_key:  # frequency order
    if len(words) >= frequent:
        break
    if pat.match(w) and w not in seen:
        seen.add(w); words.append(w)
headwords = [w.strip() for w in open(dict_path, encoding="utf-8", errors="ignore")]
for w in pool + headwords:
    if pat.match(w) and w not in seen:
        seen.add(w); words.append(w)

rows, kept = [], []
for w in words:
    try:
        v = kv.get_vector(w)
    except KeyError:  # no usable subwords
        continue
    n = np.linalg.norm(v)
    if n > 0:
        rows.append(v / n); kept.append(w)
words = kept
assert not [w for w in pool if w not in set(words)]

X = np.vstack(rows).astype(np.float32)
del rows, kv
X -= X[:frequent].mean(axis=0)
_, _, vt = np.linalg.svd(X[:40000], full_matrices=False)  # PCA basis from the frequent words
Y = X @ vt[:DIM].T
Y /= np.linalg.norm(Y, axis=1, keepdims=True)
scale = 127.0 / np.percentile(np.abs(Y[:frequent]), 99.95)
Q = np.clip(np.round(Y * scale), -127, 127).astype(np.int8)

out = os.path.join(root, "public", "vectors")
os.makedirs(out, exist_ok=True)
open(os.path.join(out, f"{lang}.words.txt"), "w", encoding="utf-8").write("\n".join(words))
Q.tofile(os.path.join(out, f"{lang}.bin"))
print(lang, Q.shape, "bytes", Q.nbytes, "| frequent", frequent, "| dictionary-only", len(words) - frequent)

# sanity print: neighbours among the frequent words, and a few rare dictionary words
Qf = Q.astype(np.float32); Qf /= np.linalg.norm(Qf, axis=1, keepdims=True)
idx = {w: i for i, w in enumerate(words)}
for w in pool[:8] + words[-3:]:
    s = Qf[:20000] @ Qf[idx[w]]
    print(w, [(words[i], round(float(s[i]), 2)) for i in np.argsort(-s)[:10] if w not in words[i] and words[i] not in w][:6])
