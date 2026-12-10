// A short, hands-on walkthrough shown on first launch and from the home screen.
import { type FormEvent, type ReactNode, useState } from "react";
import { type Lang, normalize } from "./sim";
import { Rows, type T } from "./ui";

const demo = {
  ko: { hidden: "기차", hints: [["바다", 31], ["여행", 62], ["버스", 88]], auto: ["열차", 99], wrong: "아직 아니에요. 버스와 아주 가깝고, 레일 위를 달립니다." },
  en: { hidden: "train", hints: [["ocean", 28], ["journey", 60], ["bus", 90]], auto: ["tram", 96], wrong: "Not yet. It's very close to a bus, and it runs on rails." },
} as const;

export default function Tutorial({ lang, t, onDone }: { lang: Lang; t: T; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [guess, setGuess] = useState("");
  const [solved, setSolved] = useState(false);
  const [missed, setMissed] = useState(false);
  const d = demo[lang];
  const rows = (n: number, withAuto = false) => [
    ...d.hints.slice(0, n).map(([word, pct]) => ({ word, pct, mark: "1" })),
    ...(withAuto ? [{ word: d.auto[0], pct: d.auto[1], mark: "1", warm: true, tag: t("systemClue") }] : []),
  ];
  const tryGuess = (e: FormEvent) => {
    e.preventDefault();
    const ok = normalize(guess) === d.hidden;
    setSolved(ok);
    setMissed(!ok);
  };

  const steps: { title: string; body: string; extra?: ReactNode }[] = [
    {
      title: t("tut1Title"),
      body: t("tut1Body"),
      extra: (
        <ol className="flow">
          {[t("tutFlow1"), t("tutFlow2"), t("tutFlow3")].map((x, i) => (
            <li key={i}>
              <span className="rank">{i + 1}</span>
              {x}
            </li>
          ))}
        </ol>
      ),
    },
    {
      title: t("tut2Title"),
      body: t("tut2Body"),
      extra: (
        <section className="card">
          <Rows rows={rows(3)} empty="" />
        </section>
      ),
    },
    {
      title: t("tut3Title"),
      body: t("tut3Body"),
      extra: (
        <section className="card">
          <Rows rows={rows(3, true)} empty="" />
        </section>
      ),
    },
    {
      title: t("tut4Title"),
      body: t("tut4Body"),
      extra: (
        <>
          <section className="card">
            <Rows rows={rows(3, true)} empty="" />
          </section>
          {solved ? (
            <p className="notice">{t("tut4Right", { word: d.hidden })}</p>
          ) : (
            <form className="row" onSubmit={tryGuess}>
              <input value={guess} placeholder={t("guessPlaceholder")} onChange={(e) => setGuess(e.target.value)} autoCapitalize="off" autoComplete="off" />
              <button className="btn primary narrow">{t("submit")}</button>
            </form>
          )}
          {missed && !solved && <p className="error">{d.wrong}</p>}
        </>
      ),
    },
    { title: t("tut5Title"), body: t("tut5Body") },
    { title: t("tut6Title"), body: t("tut6Body") },
  ];
  const s = steps[step];
  const last = step === steps.length - 1;

  return (
    <main className="screen">
      <nav className="top">
        <span className="muted">
          {t("tutorial")} {step + 1}/{steps.length}
        </span>
        <button className="link" onClick={onDone}>
          {t("skip")}
        </button>
      </nav>
      <div className="progress">
        <span style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
      </div>
      <h2>{s.title}</h2>
      {s.body.split("\n").map((line, i) => (
        <p key={i}>{line}</p>
      ))}
      {s.extra}
      <div className="grow" />
      <div className="row">
        {step > 0 && (
          <button className="btn" onClick={() => setStep(step - 1)}>
            {t("back")}
          </button>
        )}
        <button className="btn primary" onClick={() => (last ? onDone() : setStep(step + 1))}>
          {last ? t("tutDone") : t("next")}
        </button>
      </div>
    </main>
  );
}
