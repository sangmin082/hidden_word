// The game table, shared by same-device and online play.
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import * as G from "./game";
import { rulesBody } from "./i18n";
import type { Lang } from "./sim";
import { Board, ConfirmButton, Modal, ScoreList, type T, Timer, Waiting } from "./ui";

const HINT_SECONDS = 15 * 60;
const GUESS_SECONDS = 5 * 60;

export type PlayProps = {
  g: G.Game;
  /** This device's player when online; null when everyone shares the device. */
  me: number | null;
  /** Whether this device may move the table on (always on a shared device; the host online). */
  canAdvance: boolean;
  act: (a: G.Action) => void;
  hintError: G.HintError | null;
  timers: boolean;
  t: T;
  lang: Lang;
  onQuit: () => void;
  onAgain: () => void;
};

function Hints({ g, t, timers, act, error }: { g: G.Game; t: T; timers: boolean; act: (a: G.Action) => void; error: G.HintError | null }) {
  const [word, setWord] = useState("");
  const [peek, setPeek] = useState(false);
  useEffect(() => setWord(""), [g.clues.length]); // accepted hints clear the field
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (word.trim()) act({ t: "hint", word });
  };
  return (
    <>
      <div className="row between">
        <h2>{t("phase", { p: g.phase })}</h2>
        {timers && <Timer seconds={HINT_SECONDS} onExpire={() => act({ t: "endHints" })} />}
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
      <button className="btn" onClick={() => act({ t: "endHints" })}>
        {t("finishHints")}
      </button>
    </>
  );
}

const Notice = ({ g, t }: { g: G.Game; t: T }) => <p className={`notice ${g.endedHot ? "hot" : ""}`}>{g.endedHot ? t("hot") : t("revealedNearest")}</p>;

function GuessForm({ g, t, timers, player, act }: { g: G.Game; t: T; timers: boolean; player: number; act: (a: G.Action) => void }) {
  const [first, setFirst] = useState("");
  const [extra, setExtra] = useState("");
  const [useChance, setUseChance] = useState(false);
  const chances = g.players[player].chances;
  const send = () => act({ t: "guess", words: useChance ? [first, extra] : [first] });
  return (
    <>
      <div className="row between">
        <h2>{t("guessTitle", { name: g.players[G.setterOf(g)].name })}</h2>
        {timers && <Timer seconds={GUESS_SECONDS} onExpire={send} />}
      </div>
      {g.online && <Notice g={g} t={t} />}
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
        {chances > 0 && (
          <label className="check">
            <input type="checkbox" checked={useChance} onChange={(e) => setUseChance(e.target.checked)} />
            {t("useToken", { n: chances })}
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

function Reveal({ g, t, canAdvance, act }: { g: G.Game; t: T; canAdvance: boolean; act: (a: G.Action) => void }) {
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
      {canAdvance ? (
        <button className="btn primary" onClick={() => act({ t: "next" })}>
          {!over ? t("nextPhase", { p: g.phase + 1 }) : G.gameOver(g) ? t("seeResults") : t("nextSetter")}
        </button>
      ) : (
        <p className="muted center">{t("waitHost")}</p>
      )}
    </>
  );
}

export default function Play({ g, me, canAdvance, act, hintError, timers, t, lang, onQuit, onAgain }: PlayProps) {
  const [unlocked, setUnlocked] = useState("");
  const [modal, setModal] = useState<"rules" | "scores" | null>(null);
  const setter = G.setterOf(g);
  const actor = G.actorOf(g);
  const turn = `${g.round}-${g.setterPos}`;
  const name = (p: number) => g.players[p].name;
  // On a shared device, private screens sit behind a "pass the device" step (unless only one human plays).
  const shared = me === null && g.players.filter((p) => !p.bot).length > 1;
  const secretKey =
    g.stage === "draft" ? `draft-${g.pos}` : g.stage === "choose" ? `set-${turn}-1` : g.stage === "hints" ? `set-${turn}-${g.phase}` : g.stage === "guess" ? `guess-${turn}-${g.phase}-${actor}` : "";
  const myMove = me === null ? actor !== null && !g.players[actor].bot : actor === me;
  const pending = G.pendingGuessers(g);

  let body: ReactNode;
  if (g.stage === "order") {
    body = (
      <>
        <h2>{t("orderTitle")}</h2>
        <p className="muted">{t("orderNote")}</p>
        <ol className="scores">
          {g.order.map((p, i) => (
            <li key={p} className={p === me ? "me" : ""}>
              <span className="rank">{i + 1}</span>
              <span className="grow">{name(p)}</span>
            </li>
          ))}
        </ol>
        {canAdvance ? (
          <button className="btn primary" onClick={() => act({ t: "start" })}>
            {t("next")}
          </button>
        ) : (
          <p className="muted center">{t("waitHost")}</p>
        )}
      </>
    );
  } else if (g.stage === "board") {
    body = (
      <>
        <h2>{t("board")}</h2>
        <Notice g={g} t={t} />
        <section className="card">
          <Board g={g} t={t} />
        </section>
        <button className="btn primary" onClick={() => act({ t: "toGuess" })}>
          {t("toGuess")}
        </button>
      </>
    );
  } else if (g.stage === "reveal") {
    body = <Reveal g={g} t={t} canAdvance={canAdvance} act={act} />;
  } else if (g.stage === "final") {
    body = (
      <>
        <h2>{t("finalTitle")}</h2>
        <section className="card">
          <ScoreList g={g} t={t} me={me} />
        </section>
        {canAdvance ? (
          <button className="btn primary" onClick={onAgain}>
            {t("again")}
          </button>
        ) : (
          <p className="muted center">{t("waitHost")}</p>
        )}
        {me !== null && (
          <button className="btn" onClick={onQuit}>
            {t("leave")}
          </button>
        )}
      </>
    );
  } else if (g.stage === "guess" && me !== null) {
    // Online: everyone guesses at once on their own device.
    body = pending.includes(me) ? (
      <GuessForm key={`${turn}-${g.phase}`} g={g} t={t} timers={timers} player={me} act={act} />
    ) : (
      <>
        <h2>{t("phase", { p: g.phase })}</h2>
        <section className="card">
          <Board g={g} t={t} />
        </section>
        <Waiting text={t("waitGuesses", { n: g.guesses.length, m: G.guessersOf(g).length })} />
      </>
    );
  } else if (!myMove) {
    // Someone else (or a bot) is acting.
    const who = actor === null ? "" : name(actor);
    const text = actor !== null && g.players[actor].bot ? t("botThinking", { name: who }) : g.stage === "draft" ? t("waitDraft", { name: who }) : g.stage === "choose" ? t("waitChoose", { name: who }) : t("waitHints", { name: who });
    body = (
      <>
        {g.stage === "hints" && (
          <>
            <h2>{t("phase", { p: g.phase })}</h2>
            <section className="card">
              <Board g={g} t={t} />
            </section>
          </>
        )}
        <Waiting text={text} />
      </>
    );
  } else if (shared && secretKey !== unlocked) {
    body = (
      <div className="pass">
        <h2>{t("passTo", { name: name(actor!) })}</h2>
        <p className="muted">{t("passNote")}</p>
        <button className="btn primary" onClick={() => setUnlocked(secretKey)}>
          {t("imReady", { name: name(actor!) })}
        </button>
      </div>
    );
  } else if (g.stage === "draft") {
    const hand = g.players[actor!].hand;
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
        <button className="btn primary" onClick={() => act({ t: "draftDone" })}>
          {t("next")}
        </button>
      </>
    ) : (
      <>
        <h2>{t("pickEnvelope")}</h2>
        <div className="envelopes">
          {g.envelopes.map((_, i) => (
            <button key={i} className="envelope" disabled={g.taken[i]} onClick={() => act({ t: "take", envelope: i })}>
              <span>✉</span>
              {g.taken[i] ? t("taken") : t("envelope", { n: i + 1 })}
            </button>
          ))}
        </div>
      </>
    );
  } else if (g.stage === "choose") {
    const p = g.players[setter];
    body = (
      <>
        <h2>{t("chooseHidden")}</h2>
        <div className="words">
          {p.hand.map((w) => (
            <button key={w} className="word pick" disabled={p.used.includes(w)} onClick={() => act({ t: "choose", word: w })}>
              {w}
              {p.used.includes(w) && <em>{t("used")}</em>}
            </button>
          ))}
        </div>
      </>
    );
  } else if (g.stage === "hints") {
    body = <Hints key={`${turn}-${g.phase}`} g={g} t={t} timers={timers} act={act} error={hintError} />;
  } else {
    body = <GuessForm key={secretKey} g={g} t={t} timers={timers} player={actor!} act={act} />;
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
              {t("setter")}: {name(setter)}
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
        <Modal title={t("scores")} onClose={() => setModal(null)} t={t}>
          <ScoreList g={g} t={t} me={me} />
          <ConfirmButton label={me === null ? t("quit") : t("leave")} confirm={t("quitConfirm")} onConfirm={onQuit} />
        </Modal>
      )}
    </main>
  );
}
