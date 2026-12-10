import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { botStep } from "./bot";
import * as G from "./game";
import { makeT, rulesBody } from "./i18n";
import { type Lang, type Model, loadModel } from "./sim";

const HINT_SECONDS = 15 * 60;
const GUESS_SECONDS = 5 * 60;
const BOT_DELAY_MS = 900;
const SAVE_KEY = "veilword-save-v1";
type T = ReturnType<typeof makeT>;
type Save = { g: G.Game; timers: boolean; unlocked: string };

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage can be unavailable (private mode, sandboxed frames)
  }
}
function readSave(): Save | null {
  try {
    return JSON.parse(readStored(SAVE_KEY) ?? "null");
  } catch {
    return null;
  }
}
function writeSave(save: Save | null) {
  try {
    if (save) localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    else localStorage.removeItem(SAVE_KEY);
  } catch {
    // Storage can be unavailable (private mode); the game still works without saving.
  }
}

function Timer({ seconds, onExpire }: { seconds: number; onExpire: () => void }) {
  const [left, setLeft] = useState(seconds);
  const expire = useRef(onExpire);
  expire.current = onExpire;
  useEffect(() => {
    const end = Date.now() + seconds * 1000;
    const id = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) {
        clearInterval(id);
        expire.current();
      }
    }, 250);
    return () => clearInterval(id);
  }, [seconds]);
  return (
    <span className={`timer ${left <= 30 ? "low" : ""}`}>
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
    </span>
  );
}

function Board({ g, t }: { g: G.Game; t: T }) {
  if (!g.clues.length) return <p className="muted center">{t("noClues")}</p>;
  return (
    <ul className="board">
      {g.clues.map((c, i) => (
        <li key={i} className={c.auto ? "auto" : ""}>
          <span className="phase-dot">{c.phase}</span>
          <span className="clue-word">
            {c.word}
            {c.auto && <em>{t("systemClue")}</em>}
          </span>
          <span className="bar">
            <span style={{ width: `${c.pct}%` }} className={c.pct >= G.HOT ? "hot" : ""} />
          </span>
          <span className="pct">{c.pct}%</span>
        </li>
      ))}
    </ul>
  );
}

function Modal({ title, onClose, t, children }: { title: string; onClose: () => void; t: T; children: ReactNode }) {
  return (
    <div className="modal" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
        <button className="btn" onClick={onClose}>
          {t("close")}
        </button>
      </div>
    </div>
  );
}

function ScoreList({ g, t }: { g: G.Game; t: T }) {
  const ranked = g.players.map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score);
  return (
    <ol className="scores">
      {ranked.map((p) => (
        <li key={p.i}>
          <span className="rank">{1 + ranked.filter((q) => q.score > p.score).length}</span>
          <span className="grow">{p.name}</span>
          <b>{t("pts", { n: p.score })}</b>
        </li>
      ))}
    </ol>
  );
}

type Seat = { name: string; bot: boolean };

function Home({ lang, setLang, onStart, onResume, t }: { lang: Lang; setLang: (l: Lang) => void; onStart: (seats: Seat[], timers: boolean) => Promise<void>; onResume?: () => Promise<void>; t: T }) {
  const [seats, setSeats] = useState<Seat[]>([
    { name: "", bot: false },
    { name: "", bot: true },
    { name: "", bot: true },
  ]);
  const [timers, setTimers] = useState(true);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const run = async (action: () => Promise<void>) => {
    setStatus("loading");
    try {
      await action();
    } catch {
      setStatus("failed");
    }
  };
  const label = (s: Seat, i: number) => t(s.bot ? "botN" : "playerN", { n: i + 1 });
  const start = () => run(() => onStart(seats.map((s, i) => ({ ...s, name: s.name.trim() || label(s, i) })), timers));
  const edit = (i: number, patch: Partial<Seat>) => setSeats(seats.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <main className="screen">
      <header className="hero">
        <h1>{t("title")}</h1>
        <p>{t("tagline")}</p>
      </header>
      <section className="card">
        <label className="label">{t("language")}</label>
        <div className="seg">
          {(["ko", "en"] as const).map((l) => (
            <button key={l} className={lang === l ? "on" : ""} onClick={() => setLang(l)}>
              {l === "ko" ? "한국어" : "English"}
            </button>
          ))}
        </div>
        <label className="label">{t("players")}</label>
        {seats.map((s, i) => (
          <div className="row" key={i}>
            <button className={`icon ${s.bot ? "on" : ""}`} aria-label={t("toggleBot")} aria-pressed={s.bot} onClick={() => edit(i, { bot: !s.bot })}>
              {s.bot ? "🤖" : "🙂"}
            </button>
            <input value={s.name} maxLength={12} placeholder={label(s, i)} onChange={(e) => edit(i, { name: e.target.value })} />
            {seats.length > 2 && (
              <button className="icon" aria-label="remove" onClick={() => setSeats(seats.filter((_, j) => j !== i))}>
                ×
              </button>
            )}
          </div>
        ))}
        <p className="muted">{t("botNote")}</p>
        {seats.length < G.MAX_PLAYERS && (
          <button className="btn ghost" onClick={() => setSeats([...seats, { name: "", bot: true }])}>
            {t("addPlayer")}
          </button>
        )}
        <label className="check">
          <input type="checkbox" checked={timers} onChange={(e) => setTimers(e.target.checked)} />
          {t("timers")}
        </label>
      </section>
      {status === "failed" && <p className="error">{t("loadFail")}</p>}
      {seats.every((s) => s.bot) && <p className="error">{t("needHuman")}</p>}
      <button className="btn primary" disabled={status === "loading" || seats.every((s) => s.bot)} onClick={start}>
        {status === "loading" ? t("loading") : t("start")}
      </button>
      {onResume && status !== "loading" && (
        <button className="btn" onClick={() => run(onResume)}>
          {t("resume")}
        </button>
      )}
    </main>
  );
}

function Hints({ g, t, timers, onHint, onFinish }: { g: G.Game; t: T; timers: boolean; onHint: (w: string) => G.HintError | null; onFinish: () => void }) {
  const [word, setWord] = useState("");
  const [error, setError] = useState<G.HintError | null>(null);
  const [peek, setPeek] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!word.trim()) return;
    const err = onHint(word);
    setError(err);
    if (!err) setWord("");
  };
  return (
    <>
      <div className="row between">
        <h2>{t("phase", { p: g.phase })}</h2>
        {timers && <Timer seconds={HINT_SECONDS} onExpire={onFinish} />}
      </div>
      <button
        className="peek"
        onPointerDown={() => setPeek(true)}
        onPointerUp={() => setPeek(false)}
        onPointerLeave={() => setPeek(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        {peek ? g.hidden : t("peek")}
      </button>
      <section className="card">
        <Board g={g} t={t} />
      </section>
      <form className="row" onSubmit={submit}>
        <input autoFocus value={word} placeholder={t("hintPlaceholder")} onChange={(e) => setWord(e.target.value)} autoCapitalize="off" autoComplete="off" />
        <button className="btn primary narrow">{t("give")}</button>
      </form>
      {error && <p className="error">{t(error)}</p>}
      <p className="muted center">{t("hintsLeft", { n: G.MAX_HINTS - g.phaseHints })}</p>
      <button className="btn" onClick={onFinish}>
        {t("finishHints")}
      </button>
    </>
  );
}

function GuessForm({ g, t, timers, onSubmit }: { g: G.Game; t: T; timers: boolean; onSubmit: (words: string[]) => void }) {
  const me = g.players[G.guessersOf(g)[g.pos]];
  const [first, setFirst] = useState("");
  const [extra, setExtra] = useState("");
  const [useChance, setUseChance] = useState(false);
  const send = () => onSubmit(useChance ? [first, extra] : [first]);
  return (
    <>
      <div className="row between">
        <h2>{t("guessTitle", { name: g.players[G.setterOf(g)].name })}</h2>
        {timers && <Timer seconds={GUESS_SECONDS} onExpire={send} />}
      </div>
      <section className="card">
        <Board g={g} t={t} />
        {g.wrong.length > 0 && (
          <p className="muted">
            {t("wrongSoFar")}: {g.wrong.join(", ")}
          </p>
        )}
      </section>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (first.trim()) send();
        }}
      >
        <input autoFocus value={first} placeholder={t("guessPlaceholder")} onChange={(e) => setFirst(e.target.value)} autoCapitalize="off" autoComplete="off" />
        {me.chances > 0 && (
          <label className="check">
            <input type="checkbox" checked={useChance} onChange={(e) => setUseChance(e.target.checked)} />
            {t("useToken", { n: me.chances })}
          </label>
        )}
        {useChance && <input value={extra} placeholder={t("extraPlaceholder")} onChange={(e) => setExtra(e.target.value)} autoCapitalize="off" autoComplete="off" />}
        <button className="btn primary" disabled={!first.trim()}>
          {t("submit")}
        </button>
      </form>
    </>
  );
}

function Reveal({ g, t, onNext }: { g: G.Game; t: T; onNext: () => void }) {
  const over = G.turnOver(g);
  return (
    <>
      <h2>{t("revealTitle")}</h2>
      <section className="card">
        <ul className="guesses">
          {g.guesses.map((x) => (
            <li key={x.player}>
              <span className="grow">{g.players[x.player].name}</span>
              {x.words.length ? (
                x.words.map((w, i) => (
                  <span key={i} className={`chip ${w === g.hidden ? "right" : "wrong"}`}>
                    {w}
                  </span>
                ))
              ) : (
                <span className="muted">{t("noGuess")}</span>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className={`card result ${g.solved ? "solved" : ""}`}>
        <h3>{g.solved ? t("correct") : t("survived")}</h3>
        {over && (
          <p>
            {t("hiddenWas")} <b className="hidden-word">{g.hidden}</b>
          </p>
        )}
        {g.awards.map((a) => (
          <p key={a.player} className="award">
            {t("pointsTo", { name: g.players[a.player].name, n: a.points })}
          </p>
        ))}
      </section>
      <button className="btn primary" onClick={onNext}>
        {!over ? t("nextPhase", { p: g.phase + 1 }) : G.gameOver(g) ? t("seeResults") : t("nextSetter")}
      </button>
    </>
  );
}

export default function App() {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = readStored("lang");
    return saved === "ko" || saved === "en" ? saved : navigator.language.startsWith("ko") ? "ko" : "en";
  });
  const [g, setG] = useState<G.Game | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [timers, setTimers] = useState(true);
  const [unlocked, setUnlocked] = useState("");
  const [saved, setSaved] = useState<Save | null>(readSave);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [modal, setModal] = useState<"rules" | "scores" | null>(null);
  const t = makeT(lang);

  const setLang = (l: Lang) => {
    try {
      localStorage.setItem("lang", l);
    } catch {
      // not saved; the choice still applies for this session
    }
    setLangState(l);
  };
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t("title");
    loadModel(lang).catch(() => {}); // warm up; errors surface when starting a game
  }, [lang]);

  // Keep the game across app restarts, and let bots take their moves.
  useEffect(() => {
    if (!g) return;
    const save = g.stage === "final" ? null : { g, timers, unlocked };
    writeSave(save);
    setSaved(save);
  }, [g, timers, unlocked]);
  useEffect(() => {
    const next = g && model && botStep(g, model);
    if (!next) return;
    const id = setTimeout(() => setG(next), BOT_DELAY_MS);
    return () => clearTimeout(id);
  }, [g, model]);

  if (!g || !model) {
    return (
      <Home
        lang={lang}
        setLang={setLang}
        t={t}
        onStart={async (seats, useTimers) => {
          setModel(await loadModel(lang));
          setTimers(useTimers);
          setUnlocked("");
          setG(G.newGame(seats, lang));
        }}
        onResume={
          saved
            ? async () => {
                setModel(await loadModel(saved.g.lang));
                setTimers(saved.timers);
                setUnlocked(saved.unlocked);
                setG(saved.g);
              }
            : undefined
        }
      />
    );
  }

  const setter = G.setterOf(g);
  const turn = `${g.round}-${g.setterPos}`;
  const botTurn = botStep(g, model) !== null;
  // With a single human there is nobody to hide the screen from.
  const shared = g.players.filter((p) => !p.bot).length > 1;
  // Screens only one player may see are gated behind a "pass the device" step.
  const secret: { key: string; holder: number } | null =
    botTurn
      ? null
      : g.stage === "draft"
      ? { key: `draft-${g.pos}`, holder: g.order[g.pos] }
      : g.stage === "choose" || g.stage === "hints"
        ? { key: `set-${turn}-${g.stage === "choose" ? 1 : g.phase}`, holder: setter }
        : g.stage === "guess"
          ? { key: `guess-${turn}-${g.phase}-${g.pos}`, holder: G.guessersOf(g)[g.pos] }
          : null;

  let body: ReactNode;
  if (botTurn) {
    const actor = g.stage === "draft" ? g.order[g.pos] : g.stage === "guess" ? G.guessersOf(g)[g.pos] : setter;
    body = (
      <div className="pass">
        <div className="bot-face">🤖</div>
        <h2>{t("botThinking", { name: g.players[actor].name })}</h2>
      </div>
    );
  } else if (shared && secret && secret.key !== unlocked) {
    const name = g.players[secret.holder].name;
    body = (
      <div className="pass">
        <h2>{t("passTo", { name })}</h2>
        <p className="muted">{t("passNote")}</p>
        <button className="btn primary" onClick={() => setUnlocked(secret.key)}>
          {t("imReady", { name })}
        </button>
      </div>
    );
  } else if (g.stage === "order") {
    body = (
      <>
        <h2>{t("orderTitle")}</h2>
        <p className="muted">{t("orderNote")}</p>
        <ol className="scores">
          {g.order.map((p, i) => (
            <li key={p}>
              <span className="rank">{i + 1}</span>
              <span className="grow">{g.players[p].name}</span>
            </li>
          ))}
        </ol>
        <button className="btn primary" onClick={() => setG({ ...g, stage: "draft" })}>
          {t("next")}
        </button>
      </>
    );
  } else if (g.stage === "draft") {
    const hand = g.players[g.order[g.pos]].hand;
    body = hand.length ? (
      <>
        <h2>{t("yourWords")}</h2>
        <div className="words">
          {hand.map((w) => (
            <span key={w} className="word">
              {w}
            </span>
          ))}
        </div>
        <p className="muted center">{t("memorize")}</p>
        <button className="btn primary" onClick={() => setG(G.finishDraftTurn(g))}>
          {t("next")}
        </button>
      </>
    ) : (
      <>
        <h2>{t("pickEnvelope")}</h2>
        <div className="envelopes">
          {g.envelopes.map((_, i) => (
            <button key={i} className="envelope" disabled={g.taken[i]} onClick={() => setG(G.takeEnvelope(g, i))}>
              <span>✉</span>
              {g.taken[i] ? t("taken") : t("envelope", { n: i + 1 })}
            </button>
          ))}
        </div>
      </>
    );
  } else if (g.stage === "choose") {
    const me = g.players[setter];
    body = (
      <>
        <h2>{t("chooseHidden")}</h2>
        <div className="words">
          {me.hand.map((w) => (
            <button key={w} className="word pick" disabled={me.used.includes(w)} onClick={() => setG(G.chooseHidden(g, w))}>
              {w}
              {me.used.includes(w) && <em>{t("used")}</em>}
            </button>
          ))}
        </div>
      </>
    );
  } else if (g.stage === "hints") {
    body = (
      <Hints
        key={`set-${turn}-${g.phase}`}
        g={g}
        t={t}
        timers={timers}
        onFinish={() => setG(G.endHints(g, model))}
        onHint={(w) => {
          const next = G.giveHint(g, model, w);
          if (typeof next === "string") return next;
          setG(next);
          return null;
        }}
      />
    );
  } else if (g.stage === "board") {
    body = (
      <>
        <h2>{t("board")}</h2>
        <p className={`notice ${g.endedHot ? "hot" : ""}`}>{g.endedHot ? t("hot") : t("revealedNearest")}</p>
        <section className="card">
          <Board g={g} t={t} />
        </section>
        <button className="btn primary" onClick={() => setG({ ...g, stage: "guess" })}>
          {t("toGuess")}
        </button>
      </>
    );
  } else if (g.stage === "guess") {
    body = <GuessForm key={`guess-${turn}-${g.phase}-${g.pos}`} g={g} t={t} timers={timers} onSubmit={(words) => setG(G.submitGuess(g, words))} />;
  } else if (g.stage === "reveal") {
    body = <Reveal g={g} t={t} onNext={() => setG(G.afterReveal(g))} />;
  } else {
    body = (
      <>
        <h2>{t("finalTitle")}</h2>
        <section className="card">
          <ScoreList g={g} t={t} />
        </section>
        <button className="btn primary" onClick={() => setG(null)}>
          {t("again")}
        </button>
      </>
    );
  }

  return (
    <main className="screen">
      <nav className="top">
        <div>
          <b>{t("round", { r: g.round })}</b>
          {g.round === G.ROUNDS && <span className="tag">{t("double")}</span>}
          {["choose", "hints", "board", "guess", "reveal"].includes(g.stage) && (
            <span className="muted">
              {" · "}
              {t("setter")}: {g.players[setter].name}
            </span>
          )}
        </div>
        <div className="row tight">
          <button className="link" onClick={() => setModal("scores")}>
            {t("scores")}
          </button>
          <button className="link" onClick={() => setModal("rules")}>
            {t("rules")}
          </button>
        </div>
      </nav>
      {body}
      {modal === "rules" && (
        <Modal title={t("rules")} onClose={() => setModal(null)} t={t}>
          <ol className="rules">
            {rulesBody(lang).map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ol>
        </Modal>
      )}
      {modal === "scores" && (
        <Modal
          title={t("scores")}
          t={t}
          onClose={() => {
            setConfirmQuit(false);
            setModal(null);
          }}
        >
          <ScoreList g={g} t={t} />
          <button
            className="btn ghost danger"
            onClick={() => {
              if (!confirmQuit) return setConfirmQuit(true);
              setConfirmQuit(false);
              setModal(null);
              writeSave(null);
              setSaved(null);
              setG(null);
            }}
          >
            {confirmQuit ? t("quitConfirm") : t("quit")}
          </button>
        </Modal>
      )}
    </main>
  );
}
