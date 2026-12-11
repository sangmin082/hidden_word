import { useEffect, useState } from "react";
import { botStep } from "./bot";
import * as G from "./game";
import { makeT } from "./i18n";
import Online from "./Online";
import Play from "./Play";
import Relate from "./Relate";
import { type Lang, type Model, loadModel } from "./sim";
import Solo from "./Solo";
import Tutorial from "./Tutorial";
import { buyRemoveAds, canPurchase, maybeInterstitial, removeAdsPrice, restorePurchases, useAds } from "./monetize";
import { type T, readStored, writeStored } from "./ui";

const BOT_DELAY_MS = 900;
const SAVE_KEY = "veilword-save-v2";
const TUTORIAL_KEY = "veilword-tutorial-seen";
type Seat = { name: string; bot: boolean };
type Save = { g: G.Game; timers: boolean };
type View = "home" | "tutorial" | "solo" | "relate" | "localSetup" | "local" | "online";

function readSave(): Save | null {
  try {
    return JSON.parse(readStored(SAVE_KEY) ?? "null");
  } catch {
    return null;
  }
}

function LocalSetup({ t, onStart, onBack }: { t: T; onStart: (seats: Seat[], timers: boolean) => void; onBack: () => void }) {
  const [seats, setSeats] = useState<Seat[]>([
    { name: "", bot: false },
    { name: "", bot: false },
    { name: "", bot: true },
  ]);
  const [timers, setTimers] = useState(true);
  const label = (s: Seat, i: number) => t(s.bot ? "botN" : "playerN", { n: i + 1 });
  const edit = (i: number, patch: Partial<Seat>) => setSeats(seats.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const noHuman = seats.every((s) => s.bot);
  return (
    <main className="screen">
      <nav className="top">
        <button className="link" onClick={onBack}>
          ‹ {t("home")}
        </button>
      </nav>
      <h2>{t("localTitle")}</h2>
      <section className="card">
        <label className="label">{t("players")}</label>
        {seats.map((s, i) => (
          <div className="row" key={i}>
            <button className={`kind ${s.bot ? "on" : ""}`} aria-label={t("toggleBot")} aria-pressed={s.bot} onClick={() => edit(i, { bot: !s.bot })}>
              {s.bot ? t("kindBot") : t("kindHuman")}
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
      {noHuman && <p className="error">{t("needHuman")}</p>}
      <button className="btn primary" disabled={noHuman} onClick={() => onStart(seats.map((s, i) => ({ ...s, name: s.name.trim() || label(s, i) })), timers)}>
        {t("start")}
      </button>
    </main>
  );
}

/** Same-device game: applies actions directly, plays the bots, and saves after every move. */
function LocalGame({ initial, model, t, lang, onExit }: { initial: Save; model: Model; t: T; lang: Lang; onExit: () => void }) {
  const [g, setG] = useState(initial.g);
  const [hintError, setHintError] = useState<G.HintError | null>(null);
  useEffect(() => {
    writeStored(SAVE_KEY, g.stage === "final" ? null : JSON.stringify({ g, timers: initial.timers }));
  }, [g]);
  useEffect(() => {
    const next = botStep(g, model);
    if (!next) return;
    const id = setTimeout(() => setG(next), BOT_DELAY_MS);
    return () => clearTimeout(id);
  }, [g, model]);
  const leave = () => {
    writeStored(SAVE_KEY, null);
    onExit();
  };
  return (
    <Play
      g={g}
      me={null}
      canAdvance
      timers={initial.timers}
      t={t}
      lang={lang}
      hintError={hintError}
      onQuit={leave}
      onAgain={leave}
      act={(a) => {
        const next = G.apply(g, model, a, null);
        setHintError(typeof next === "string" ? next : null);
        if (typeof next !== "string") setG(next);
      }}
    />
  );
}

export default function App() {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = readStored("lang");
    return saved === "ko" || saved === "en" ? saved : navigator.language.startsWith("ko") ? "ko" : "en";
  });
  const [view, setView] = useState<View>(() => (readStored(TUTORIAL_KEY) ? "home" : "tutorial"));
  const [model, setModel] = useState<Model | null>(null);
  const [local, setLocal] = useState<Save | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const t = makeT(lang);
  const saved = view === "home" ? readSave() : null;

  const setLang = (l: Lang) => {
    writeStored("lang", l);
    setLangState(l);
  };
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t("title");
    loadModel(lang).catch(() => {}); // warm up; errors surface when a mode needs the model
  }, [lang]);

  /** Loads the word model for `l`, then runs `then`; shows progress and failure on the home screen. */
  const withModel = async (l: Lang, then: () => void) => {
    setStatus("loading");
    try {
      setModel(await loadModel(l));
      setStatus("idle");
      then();
    } catch {
      setStatus("failed");
    }
  };
  const home = () => {
    setView("home");
    maybeInterstitial();
  };
  const ads = useAds();
  const [price, setPrice] = useState<string | null>(null);
  const [shopNote, setShopNote] = useState("");
  useEffect(() => {
    if (ads) removeAdsPrice().then(setPrice);
  }, [ads]);

  if (view === "tutorial") {
    return (
      <Tutorial
        lang={lang}
        t={t}
        onDone={() => {
          writeStored(TUTORIAL_KEY, "1");
          home();
        }}
      />
    );
  }
  if (view === "solo" && model) return <Solo key={lang} model={model} lang={lang} t={t} onExit={home} />;
  if (view === "relate" && model) return <Relate key={lang} model={model} t={t} onExit={home} />;
  if (view === "online") return <Online lang={lang} t={t} onExit={home} />;
  if (view === "local" && model && local) return <LocalGame initial={local} model={model} t={t} lang={lang} onExit={home} />;
  if (view === "localSetup") {
    return (
      <LocalSetup
        t={t}
        onBack={home}
        onStart={(seats, timers) =>
          withModel(lang, () => {
            setLocal({ g: G.newGame(seats, lang), timers });
            setView("local");
          })
        }
      />
    );
  }

  const busy = status === "loading";
  const modes: { key: string; title: string; sub: string; open: () => void }[] = [
    { key: "solo", title: t("modeSolo"), sub: t("modeSoloSub"), open: () => withModel(lang, () => setView("solo")) },
    { key: "relate", title: t("modeRelate"), sub: t("modeRelateSub"), open: () => withModel(lang, () => setView("relate")) },
    { key: "local", title: t("modeLocal"), sub: t("modeLocalSub"), open: () => setView("localSetup") },
    { key: "online", title: t("modeOnline"), sub: t("modeOnlineSub"), open: () => setView("online") },
  ];
  return (
    <main className="screen home">
      <div className="row between">
        <span />
        <div className="seg">
          {(["ko", "en"] as const).map((l) => (
            <button key={l} className={lang === l ? "on" : ""} onClick={() => setLang(l)}>
              {l === "ko" ? "한국어" : "English"}
            </button>
          ))}
        </div>
      </div>
      <h1 className="logo" aria-label={t("title")}>
        {[...t("title").toUpperCase()].map((c, i) => (
          <span key={i} aria-hidden>
            {c}
          </span>
        ))}
      </h1>
      <p className="tagline">{t("tagline")}</p>
      <div className="menu">
        {modes.map((m, i) => (
          <button key={m.key} className="menu-row" disabled={busy} onClick={m.open}>
            <i>{i + 1}</i>
            <span className="grow">
              <b>{m.title}</b>
              <small>{m.sub}</small>
            </span>
          </button>
        ))}
      </div>
      {busy && <p className="muted center">{t("loading")}</p>}
      {status === "failed" && <p className="error">{t("loadFail")}</p>}
      {saved && !busy && (
        <button
          className="btn"
          onClick={() =>
            withModel(saved.g.lang, () => {
              setLocal(saved);
              setView("local");
            })
          }
        >
          {t("resume")}
        </button>
      )}
      {canPurchase && ads && (
        <div className="shop">
          <button
            className="btn"
            onClick={async () => {
              setShopNote("");
              if (!(await buyRemoveAds())) setShopNote(t("shopFailed"));
            }}
          >
            {t("removeAds")}
            {price && ` · ${price}`}
          </button>
          <button
            className="link"
            onClick={async () => {
              setShopNote("");
              setShopNote(t((await restorePurchases()) ? "shopRestored" : "shopNothing"));
            }}
          >
            {t("restore")}
          </button>
        </div>
      )}
      {shopNote && <p className="muted center">{shopNote}</p>}
      <button className="link center" onClick={() => setView("tutorial")}>
        {t("tutorial")} · {t("tutorialSub")}
      </button>
      <div className="grow" />
      <p className="muted center small">{t("credits")}</p>
    </main>
  );
}
