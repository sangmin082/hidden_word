// Look up how related words are: a base word's closest words, and optionally a second word's score.
import { type FormEvent, useState } from "react";
import { type Model, nearestWords, normalize, similarity } from "./sim";
import { Rows, type T } from "./ui";

type Result = { base: string; other: string; pct: number | null; nearest: { word: string; pct: number }[] };
const NEAREST_SHOWN = 20;

export default function Relate({ model, t, onExit }: { model: Model; t: T; onExit: () => void }) {
  const [base, setBase] = useState("");
  const [other, setOther] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  const check = (e: FormEvent) => {
    e.preventDefault();
    const b = normalize(base);
    const o = normalize(other);
    if (!b) return;
    const unknown = [b, o].find((w) => w && !model.index.has(w));
    if (unknown) {
      setResult(null);
      return setError(t("relateUnknown", { word: unknown }));
    }
    setError("");
    setResult({ base: b, other: o, pct: o ? similarity(model, o, b) : null, nearest: nearestWords(model, b, [b], NEAREST_SHOWN) });
  };

  return (
    <main className="screen">
      <nav className="top">
        <button className="link" onClick={onExit}>
          ‹ {t("home")}
        </button>
      </nav>
      <h2>{t("relateTitle")}</h2>
      <p className="muted">{t("relateNote")}</p>
      <form className="stack" onSubmit={check}>
        <input autoFocus value={base} placeholder={t("relateBase")} onChange={(e) => setBase(e.target.value)} autoCapitalize="off" autoComplete="off" />
        <input value={other} placeholder={t("relateOther")} onChange={(e) => setOther(e.target.value)} autoCapitalize="off" autoComplete="off" />
        <button className="btn primary" disabled={!base.trim()}>
          {t("relateCheck")}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {result?.pct != null && (
        <section className="card center">
          <span className="label">{t("relateResult", { base: result.base, other: result.other })}</span>
          <div className="big-number">{result.pct}%</div>
        </section>
      )}
      {result && (
        <section className="card">
          <span className="label">{t("relateNearest", { base: result.base })}</span>
          <Rows rows={result.nearest} empty="" />
        </section>
      )}
    </main>
  );
}
