"""Build compact word-vector files for the app from fastText .vec text files.

usage: python3 tools/build_vectors.py <lang> <path/to/cc.xx.300.vec> <max_words>
Output: public/vectors/<lang>.words.txt (one word per line, frequency order)
        public/vectors/<lang>.bin       (int8, N x DIM, row-major)
"""
import json, re, sys, os
import numpy as np

DIM = 100
lang, path, max_words = sys.argv[1], sys.argv[2], int(sys.argv[3])
root = os.path.join(os.path.dirname(__file__), "..")
pat = re.compile(r"^[가-힣]{1,8}$") if lang == "ko" else re.compile(r"^[a-z]{2,16}$")
pool = json.load(open(os.path.join(root, "src", "pools.json"), encoding="utf-8"))[lang]

words, rows, seen = [], [], set()
extra = {}
with open(path, encoding="utf-8", errors="ignore") as f:
    next(f)
    for line in f:
        w, _, rest = line.rstrip("\n").partition(" ")
        if not pat.match(w) or w in seen:
            continue
        if len(words) < max_words:
            seen.add(w); words.append(w); rows.append(np.array(rest.split(), dtype=np.float32))
        elif w in pool:
            seen.add(w); extra[w] = np.array(rest.split(), dtype=np.float32)
for w, v in extra.items():
    words.append(w); rows.append(v)
missing = [w for w in pool if w not in seen]
assert not missing, f"pool words missing from vectors: {missing}"

X = np.vstack(rows)
X /= np.linalg.norm(X, axis=1, keepdims=True)
X -= X.mean(axis=0)
# PCA down to DIM dimensions
_, _, vt = np.linalg.svd(X[:40000], full_matrices=False)
Y = X @ vt[:DIM].T
Y /= np.linalg.norm(Y, axis=1, keepdims=True)
scale = 127.0 / np.percentile(np.abs(Y), 99.95)
Q = np.clip(np.round(Y * scale), -127, 127).astype(np.int8)

out = os.path.join(root, "public", "vectors")
os.makedirs(out, exist_ok=True)
open(os.path.join(out, f"{lang}.words.txt"), "w", encoding="utf-8").write("\n".join(words))
Q.tofile(os.path.join(out, f"{lang}.bin"))
print(lang, Q.shape, "bytes", Q.nbytes)

# quick sanity print
Qf = Q.astype(np.float32); Qf /= np.linalg.norm(Qf, axis=1, keepdims=True)
idx = {w: i for i, w in enumerate(words)}
for w in pool[:12]:
    s = Qf[:20000] @ Qf[idx[w]]
    top = [(words[i], round(float(s[i]), 2)) for i in np.argsort(-s)[:12] if w not in words[i] and words[i] not in w][:7]
    print(w, top)
