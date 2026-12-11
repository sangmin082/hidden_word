// Solo challenge: find any word that scores 95% or more against a secret word.
import { type FormEvent, useMemo, useState } from "react";
import { HOT } from "./game";
import pools from "./pools.json";
import { type Lang, type Model, nearestWords, normalize, similarity } from "./sim";
import { maybeInterstitial, rewarded, useAds } from "./monetize";
import { ConfirmButton, Rows, type T, readStored, writeStored } from "./ui";

type Try = { word: string; pct: number; hint: boolean };
type Stats = { wins: number; best: number | null };
/** How deep in the neighbour list each successive hint is taken from. */
const HINT_RANKS = [300, 120, 50, 25, 16];
const STATS_KEY = "veilword-solo-v1";

const readStats = (): Stats => {
  try {
    return { wins: 0, best: null, ...JSON.parse(readStored(STATS_KEY) ?? "{}") };
  } catch {
    return { wins: 0, best: null };
  }
};
const pickTarget = (lang: Lang, avoid?: string) => {
  const words = pools[lang].filter((w) => w !== avoid);
  return words[Math.floor(Math.random() * words.length)];
};

export default function Solo({ model, lang, t, onExit }: { model: Model; lang: Lang; t: T; onExit: () => void }) {
  const [target, setTarget] = useState(() => pickTarget(lang));
  const [tries, setTries] = useState<Try[]>([]);
  const [word, setWord] = useState("");
  const [error, setError] = useState("");
  const [gaveUp, setGaveUp] = useState(false);
  const [stats, setStats] = useState(readStats);
  const neighbours = useMemo(() => nearestWords(model, target, [target], HINT_RANKS[0] + 20), [model, target]);

  const guesses = tries.filter((x) => !x.hint).length;
  const hints = tries.length - guesses;
  const won = tries.some((x) => !x.hint && x.pct >= HOT);
  const over = won || gaveUp;
  const last = tries[tries.length - 1];
  const sorted = [...tries].sort((a, b) => b.pct - a.pct);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const w = normalize(word);
    if (!w) return;
    if (tries.some((x) => x.word === w)) return setError(t("errDup"));
    const pct = similarity(model, w, target);
    if (pct === null) return setError(t("soloUnknown"));
    setError("");
    setWord("");
    setTries([...tries, { word: w, pct, hint: false }]);
    if (pct >= HOT) {
      const total = guesses + 1;
      const next = { wins: stats.wins + 1, best: stats.best === null ? total : Math.min(stats.best, total) };
      setStats(next);
      writeStored(STATS_KEY, JSON.stringify(next));
    }
  };
  const ads = useAds();
  const [busy, setBusy] = useState(false);
  /** The first hint for each word is free; later ones cost a rewarded ad while ads are on. */
  const hintCostsAd = ads && hints > 0;
  const hint = async () => {
    if (hintCostsAd) {
      setBusy(true);
      const earned = await rewarded();
      setBusy(false);
      if (!earned) return;
    }
    const rank = HINT_RANKS[Math.min(hints, HINT_RANKS.length - 1)];
    const pick = neighbours.slice(rank - 1).concat(neighbours).find((n) => n.pct < HOT && !tries.some((x) => x.word === n.word));
    if (pick) setTries([...tries, { ...pick, hint: true }]);
  };
  const restart = () => {
    maybeInterstitial();
    setTarget(pickTarget(lang, target));
    setTries([]);
    setWord("");
    setError("");
    setGaveUp(false);
  };
  const row = (x: Try) => ({ word: x.word, pct: x.pct, warm: x.hint, tag: x.hint ? t("soloHintTag") : undefined, mark: x.hint ? "?" : String(tries.filter((y) => !y.hint).indexOf(x) + 1) });

  return (
    <main className="screen">
      <nav className="top">
        <button className="link" onClick={onExit}>
          ‹ {t("home")}
        </button>
        <span className="muted">
          {t("soloStats", { wins: stats.wins })}
          {stats.best !== null && ` · ${t("soloBest", { n: stats.best })}`}
        </span>
      </nav>
      <h2>{t("soloTitle")}</h2>
      <p className="muted">{t("soloGoal")}</p>

      {over ? (
        <section className={`card result ${won ? "solved" : ""}`}>
          <h3>{won ? t("soloWin", { n: guesses }) : t("soloLost")}</h3>
          <p>
            {t("hiddenWas")} <b className="hidden-word">{target}</b>
          </p>
          <p className="muted">
            {t("soloClosest")}: {neighbours.filter((n) => n.pct >= HOT).map((n) => n.word).join(", ")}
          </p>
          <button className="btn primary" onClick={restart}>
            {t("soloNext")}
          </button>
        </section>
      ) : (
        <>
          <form className="row" onSubmit={submit}>
            <input autoFocus value={word} placeholder={t("soloPlaceholder")} onChange={(e) => setWord(e.target.value)} autoCapitalize="off" autoComplete="off" />
            <button className="btn primary narrow">{t("soloGuess")}</button>
          </form>
          {error && <p className="error">{error}</p>}
          {last && (
            <section className="card latest">
              <Rows rows={[row(last)]} empty="" />
            </section>
          )}
        </>
      )}

      <section className="card">
        <Rows rows={sorted.map(row)} empty={t("soloEmpty")} />
      </section>
      {!over && (
        <div className="row">
          <button className="btn" disabled={busy} onClick={hint}>
            {t(hintCostsAd ? "soloHintAd" : "soloHint")}
          </button>
          <ConfirmButton className="btn" label={t("soloGiveUp")} confirm={t("soloGiveUpConfirm")} onConfirm={() => setGaveUp(true)} />
        </div>
      )}
      <p className="muted center">{t("soloCount", { n: guesses, h: hints })}</p>
    </main>
  );
}
