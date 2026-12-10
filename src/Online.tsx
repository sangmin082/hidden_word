// Online play with a room code. The host's device runs the game; guests send their moves to it.
import { useEffect, useRef, useState } from "react";
import { botStep } from "./bot";
import * as G from "./game";
import { type Connection, type NetEvent, connect } from "./net";
import { SERVER_URL } from "./online-config";
import Play from "./Play";
import { type Lang, type Model, loadModel } from "./sim";
import { type T, Waiting, readStored, writeStored } from "./ui";

type Seat = { name: string; bot: boolean; conn: number | null };
type Phase = "menu" | "connecting" | "lobby" | "game" | "ended";
type EndReason = "cannotConnect" | "roomNotFound" | "roomFull" | "started" | "hostLeft" | "peerLeft" | "disconnected";
/** Messages between devices (relayed untouched by the server). */
type Wire =
  | { hello: { name: string } }
  | { act: G.Action }
  | { lobby: { seats: Seat[] } }
  | { game: G.Game; conns: (number | null)[]; timers: boolean }
  | { err: G.HintError; seat: number }
  | { bye: EndReason; conn: number };

const BOT_DELAY_MS = 900;
const NAME_KEY = "veilword-name";

export default function Online({ lang, t, onExit }: { lang: Lang; t: T; onExit: () => void }) {
  const [phase, setPhase] = useState<Phase>("menu");
  const [name, setName] = useState(() => readStored(NAME_KEY) ?? "");
  const [codeInput, setCodeInput] = useState("");
  const [code, setCode] = useState("");
  const [host, setHost] = useState(false);
  const [myConn, setMyConn] = useState(0);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [g, setG] = useState<G.Game | null>(null);
  const [conns, setConns] = useState<(number | null)[]>([]);
  const [timers, setTimers] = useState(true);
  const [model, setModel] = useState<Model | null>(null);
  const [hintError, setHintError] = useState<G.HintError | null>(null);
  const [reason, setReason] = useState<EndReason>("disconnected");
  const [starting, setStarting] = useState(false);
  const net = useRef<Connection | null>(null);
  const meRef = useRef<number | null>(null);
  // Network callbacks outlive renders, so they read the latest state through this ref.
  const now = useRef({ phase, host, myConn, seats, g, model });
  now.current = { phase, host, myConn, seats, g, model };

  const myName = name.trim() || t("playerN", { n: 1 });
  const send = (m: Wire) => net.current?.send(m);
  const end = (why: EndReason) => {
    net.current?.close();
    net.current = null;
    setReason(why);
    setPhase("ended");
  };
  useEffect(() => () => net.current?.close(), []);

  function onEvent(e: NetEvent) {
    const s = now.current;
    if (e.t === "room") {
      setHost(true);
      setCode(e.code);
      setSeats([{ name: myName, bot: false, conn: 0 }]);
      setPhase("lobby");
    } else if (e.t === "joined") {
      setMyConn(e.conn);
      setPhase("lobby");
      send({ hello: { name: myName } });
    } else if (e.t === "msg") {
      const m = e.data as Wire;
      if (s.host) {
        if ("hello" in m) {
          if (s.g) send({ bye: "started", conn: e.from });
          else if (s.seats.length >= G.MAX_PLAYERS) send({ bye: "roomFull", conn: e.from });
          else if (!s.seats.some((x) => x.conn === e.from)) setSeats([...s.seats, { name: String(m.hello.name).slice(0, 12) || t("playerN", { n: s.seats.length + 1 }), bot: false, conn: e.from }]);
        } else if ("act" in m && s.g && s.model) {
          const seat = s.seats.findIndex((x) => x.conn === e.from);
          if (seat < 0) return;
          const next = G.apply(s.g, s.model, m.act, seat);
          if (typeof next === "string") send({ err: next, seat });
          else setG(next);
        }
      } else if ("lobby" in m) {
        setSeats(m.lobby.seats);
        setG(null);
        setPhase("lobby");
      } else if ("game" in m) {
        setHintError(null);
        setG(m.game);
        setConns(m.conns);
        setTimers(m.timers);
        setPhase("game");
      } else if ("err" in m) {
        if (m.seat === meRef.current) setHintError(m.err); // only the seat that sent the hint shows it
      } else if ("bye" in m && m.conn === s.myConn) {
        end(m.bye);
      }
    } else if (e.t === "left") {
      if (!s.host) return end("hostLeft");
      if (e.roomClosed) return end("peerLeft");
      // A guest left: free the seat in the lobby, or let a bot finish their game.
      if (s.g) {
        const seat = s.seats.findIndex((x) => x.conn === e.conn);
        setSeats(s.seats.map((x) => (x.conn === e.conn ? { ...x, bot: true, conn: null } : x)));
        if (seat >= 0) setG({ ...s.g, players: s.g.players.map((p, i) => (i === seat ? { ...p, bot: true } : p)) });
      } else setSeats(s.seats.filter((x) => x.conn !== e.conn));
    } else if (e.t === "error") {
      end(e.reason === "room_not_found" ? "roomNotFound" : e.reason === "room_full" ? "roomFull" : "cannotConnect");
    } else if (e.t === "closed" && s.phase !== "ended") {
      end(s.phase === "connecting" ? "cannotConnect" : "disconnected");
    }
  }
  const open = (first: { type: "create" } | { type: "join"; code: string }) => {
    writeStored(NAME_KEY, name.trim() || null);
    setPhase("connecting");
    setG(null);
    setHost(false);
    net.current = connect(SERVER_URL, first, (e) => onEvent(e));
  };

  // Host: keep every guest in sync, and play the bots' moves.
  useEffect(() => {
    if (!host || phase === "ended" || phase === "menu") return;
    if (g) send({ game: g, conns: seats.map((s) => s.conn), timers });
    else send({ lobby: { seats } });
  }, [host, g, seats, timers, phase]);
  useEffect(() => {
    const next = host && g && model && botStep(g, model);
    if (!next) return;
    const id = setTimeout(() => setG(next), BOT_DELAY_MS);
    return () => clearTimeout(id);
  }, [host, g, model]);

  const me = host ? 0 : conns.indexOf(myConn);
  meRef.current = me;

  if (phase === "game" && g) {
    return (
      <Play
        g={g}
        me={me}
        canAdvance={host}
        timers={timers}
        t={t}
        lang={lang}
        hintError={hintError}
        onQuit={onExit}
        onAgain={() => {
          setG(null);
          setPhase("lobby");
        }}
        act={(a) => {
          setHintError(null);
          if (!host) return send({ act: a });
          if (!model) return;
          const next = G.apply(g, model, a, 0);
          if (typeof next === "string") setHintError(next);
          else setG(next);
        }}
      />
    );
  }

  const back = (
    <nav className="top">
      <button className="link" onClick={onExit}>
        ‹ {t("home")}
      </button>
    </nav>
  );

  if (phase === "ended") {
    return (
      <main className="screen">
        {back}
        <div className="pass">
          <h2>{t(`end_${reason}`)}</h2>
          <button className="btn primary" onClick={() => setPhase("menu")}>
            {t("tryAgain")}
          </button>
        </div>
      </main>
    );
  }
  if (phase === "connecting") {
    return (
      <main className="screen">
        {back}
        <Waiting text={t("connecting")}>
          <p className="muted center">{t("connectingNote")}</p>
        </Waiting>
      </main>
    );
  }
  if (phase === "lobby") {
    return (
      <main className="screen">
        {back}
        {host && (
          <section className="card center">
            <span className="label">{t("roomCode")}</span>
            <div className="code">{code}</div>
            <p className="muted">{t("shareCode")}</p>
          </section>
        )}
        <section className="card">
          <span className="label">
            {t("players")} {seats.length}/{G.MAX_PLAYERS}
          </span>
          <ol className="scores">
            {seats.map((s, i) => (
              <li key={i} className={(host ? i === 0 : s.conn === myConn) ? "me" : ""}>
                <span className="rank">{i + 1}</span>
                <span className="grow">
                  {s.name}
                  {s.bot && <em className="badge">{t("kindBot")}</em>}
                  {i === 0 && <em className="host-tag">{t("hostTag")}</em>}
                </span>
                {host && s.bot && (
                  <button className="icon small" aria-label="remove" onClick={() => setSeats(seats.filter((_, j) => j !== i))}>
                    ×
                  </button>
                )}
              </li>
            ))}
          </ol>
          {host && seats.length < G.MAX_PLAYERS && (
            <button className="btn ghost" onClick={() => setSeats([...seats, { name: t("botN", { n: seats.length + 1 }), bot: true, conn: null }])}>
              {t("addBot")}
            </button>
          )}
          {host && (
            <label className="check">
              <input type="checkbox" checked={timers} onChange={(e) => setTimers(e.target.checked)} />
              {t("timers")}
            </label>
          )}
        </section>
        {host ? (
          <button
            className="btn primary"
            disabled={seats.length < 2 || starting}
            onClick={async () => {
              setStarting(true);
              try {
                setModel(await loadModel(lang));
                setG(G.newGame(seats, lang, true));
                setPhase("game");
              } catch {
                // stay in the lobby; the button can be pressed again
              }
              setStarting(false);
            }}
          >
            {starting ? t("loading") : seats.length < 2 ? t("needTwo") : t("start")}
          </button>
        ) : (
          <Waiting text={t("waitStart")} />
        )}
      </main>
    );
  }
  const joinCode = codeInput.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (
    <main className="screen">
      {back}
      <h2>{t("onlineTitle")}</h2>
      <section className="card">
        <label className="label">{t("yourName")}</label>
        <input value={name} maxLength={12} placeholder={t("playerN", { n: 1 })} onChange={(e) => setName(e.target.value)} />
      </section>
      <button className="btn primary" onClick={() => open({ type: "create" })}>
        {t("createRoom")}
      </button>
      <section className="card">
        <label className="label">{t("joinWithCode")}</label>
        <div className="row">
          <input className="code-input" value={codeInput} maxLength={6} placeholder="ABC123" onChange={(e) => setCodeInput(e.target.value)} autoCapitalize="characters" autoComplete="off" />
          <button className="btn primary narrow" disabled={joinCode.length !== 6} onClick={() => open({ type: "join", code: joinCode })}>
            {t("join")}
          </button>
        </div>
      </section>
      <p className="muted">{t("onlineNote")}</p>
    </main>
  );
}
