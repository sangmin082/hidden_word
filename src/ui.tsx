import { type ReactNode, useEffect, useRef, useState } from "react";
import * as G from "./game";
import type { makeT } from "./i18n";

export type T = ReturnType<typeof makeT>;
export type ClueRow = { word: string; pct: number; tag?: string; mark?: string; warm?: boolean };

export function Timer({ seconds, onExpire }: { seconds: number; onExpire: () => void }) {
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

/** Colour band for a score: the closer to the hidden word, the hotter. */
const heat = (pct: number) => (pct >= G.HOT ? "hot" : pct >= 80 ? "warm" : pct >= 50 ? "mid" : "cool");

const GLYPHS = {
  // target: solo challenge
  solo: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
    </>
  ),
  // one phone passed between hands
  local: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2.5" />
      <path d="M11 17.5h2" />
    </>
  ),
  // two linked devices
  online: (
    <>
      <path d="M9.5 14.5l5-5" />
      <path d="M13 7l1.2-1.2a3.5 3.5 0 0 1 5 5L18 12" />
      <path d="M11 17l-1.2 1.2a3.5 3.5 0 0 1-5-5L6 12" />
    </>
  ),
  // two words compared
  relate: (
    <>
      <circle cx="8.5" cy="12" r="5.5" />
      <circle cx="15.5" cy="12" r="5.5" />
    </>
  ),
};
export type GlyphName = keyof typeof GLYPHS;
export const Glyph = ({ name }: { name: GlyphName }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {GLYPHS[name]}
  </svg>
);

export function Rows({ rows, empty }: { rows: ClueRow[]; empty: string }) {
  if (!rows.length) return <p className="muted center">{empty}</p>;
  return (
    <ul className="board">
      {rows.map((c, i) => (
        <li key={i} className={c.warm ? "auto" : ""}>
          <span className="phase-dot">{c.mark ?? i + 1}</span>
          <span className="clue-word">
            {c.word}
            {c.tag && <em>{c.tag}</em>}
          </span>
          <span className="bar">
            <span style={{ width: `${c.pct}%` }} className={heat(c.pct)} />
          </span>
          <span className={`pct ${heat(c.pct)}`}>{c.pct}%</span>
        </li>
      ))}
    </ul>
  );
}

export const Board = ({ g, t }: { g: G.Game; t: T }) => (
  <Rows
    empty={t("noClues")}
    rows={g.clues.map((c) => ({ word: c.word, pct: c.pct, mark: String(c.phase), warm: c.auto, tag: c.auto ? t("systemClue") : undefined }))}
  />
);

export function Modal({ title, onClose, t, children }: { title: string; onClose: () => void; t: T; children: ReactNode }) {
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

export function ScoreList({ g, t, me }: { g: G.Game; t: T; me?: number | null }) {
  const ranked = g.players.map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score);
  return (
    <ol className="scores">
      {ranked.map((p) => (
        <li key={p.i} className={p.i === me ? "me" : ""}>
          <span className="rank">{1 + ranked.filter((q) => q.score > p.score).length}</span>
          <span className="grow">
            {p.name}
            {p.bot && <em className="badge">{t("kindBot")}</em>}
          </span>
          <b>{t("pts", { n: p.score })}</b>
        </li>
      ))}
    </ol>
  );
}

/** A button that asks for a second tap before doing something irreversible. */
export function ConfirmButton({ label, confirm, onConfirm, className = "btn ghost danger" }: { label: string; confirm: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  return (
    <button className={className} onBlur={() => setArmed(false)} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirm : label}
    </button>
  );
}

export const Waiting = ({ text, children }: { text: string; children?: ReactNode }) => (
  <div className="waiting">
    <div className="dots" aria-hidden>
      <i />
      <i />
      <i />
    </div>
    <p>{text}</p>
    {children}
  </div>
);

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage can be unavailable (private mode, sandboxed frames)
  }
}
export function writeStored(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // not saved; everything still works for this session
  }
}
