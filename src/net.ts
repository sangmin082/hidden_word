// Room-code connection to the relay server. Works with both the shared 2-player relay
// and this repo's `server/`, which is a superset of the same protocol.
export type NetEvent =
  | { t: "room"; code: string } // we created a room and are its host (connection 0)
  | { t: "joined"; conn: number } // we joined someone's room
  | { t: "peer"; conn: number } // (host) a guest connected
  | { t: "msg"; from: number; data: unknown }
  | { t: "left"; conn: number; roomClosed: boolean }
  | { t: "error"; reason: string }
  | { t: "closed" };

export type Connection = { send: (data: unknown) => void; close: () => void };

export function connect(url: string, first: { type: "create" } | { type: "join"; code: string }, onEvent: (e: NetEvent) => void): Connection {
  const ws = new WebSocket(url);
  let host = false;
  let inRoom = false; // after this, server errors (e.g. a message sent before anyone joined) are not fatal
  let closed = false;
  ws.onopen = () => ws.send(JSON.stringify(first));
  ws.onmessage = (raw) => {
    let m: { type?: string; code?: string; player?: number; from?: number; move?: unknown; reason?: string };
    try {
      m = JSON.parse(String(raw.data));
    } catch {
      return;
    }
    if (m.type === "room" && m.code) {
      host = true;
      inRoom = true;
      onEvent({ t: "room", code: m.code });
    } else if (m.type === "joined") {
      inRoom = true;
      onEvent({ t: "joined", conn: m.player ?? 1 });
    } else if (m.type === "peer" || (m.type === "start" && host)) {
      // The shared relay announces its single guest with "start".
      onEvent({ t: "peer", conn: m.player ?? 1 });
    } else if (m.type === "move") {
      onEvent({ t: "msg", from: m.from ?? (host ? 1 : 0), data: m.move });
    } else if (m.type === "left") {
      // The shared relay closes the room when either side leaves.
      const legacy = m.player === undefined;
      onEvent({ t: "left", conn: m.player ?? (host ? 1 : 0), roomClosed: legacy || m.player === 0 });
    } else if (m.type === "error" && !inRoom) {
      onEvent({ t: "error", reason: m.reason ?? "server" });
    }
  };
  ws.onclose = () => {
    if (!closed) onEvent({ t: "closed" });
  };
  return {
    send: (data) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "move", move: data })),
    close: () => {
      closed = true;
      ws.close();
    },
  };
}
