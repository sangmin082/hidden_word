import { type ChildProcess, spawn } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type NetEvent, connect } from "../src/net";

const PORT = 8291;
const URL = `ws://127.0.0.1:${PORT}`;
let server: ChildProcess;

beforeAll(async () => {
  server = spawn("node", ["server/index.js"], { env: { ...process.env, PORT: String(PORT) }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve) => server.stdout!.once("data", resolve));
});
afterAll(() => void server.kill());

/** A connection whose events can be awaited one at a time. */
function client(first: Parameters<typeof connect>[1]) {
  const inbox: NetEvent[] = [];
  const waiters: ((e: NetEvent) => void)[] = [];
  const conn = connect(URL, first, (e) => (waiters.length ? waiters.shift()!(e) : inbox.push(e)));
  const next = () =>
    new Promise<NetEvent>((resolve, reject) => {
      if (inbox.length) return resolve(inbox.shift()!);
      waiters.push(resolve);
      setTimeout(() => reject(new Error("no event within 2s")), 2000);
    });
  return { ...conn, next };
}

describe("room server", () => {
  it("seats several guests, relays between host and guests, and reports who leaves", async () => {
    const host = client({ type: "create" });
    const room = await host.next();
    expect(room.t).toBe("room");
    const code = (room as { code: string }).code;
    expect(code).toMatch(/^[A-Z2-9]{6}$/);

    const a = client({ type: "join", code: code.toLowerCase() });
    expect(await a.next()).toEqual({ t: "joined", conn: 1 });
    expect(await host.next()).toEqual({ t: "peer", conn: 1 });
    const b = client({ type: "join", code });
    expect(await b.next()).toEqual({ t: "joined", conn: 2 });
    expect(await host.next()).toEqual({ t: "peer", conn: 2 });

    b.send({ hello: "b" });
    expect(await host.next()).toEqual({ t: "msg", from: 2, data: { hello: "b" } });
    host.send({ state: 1 });
    expect(await a.next()).toEqual({ t: "msg", from: 0, data: { state: 1 } });
    expect(await b.next()).toEqual({ t: "msg", from: 0, data: { state: 1 } });

    a.close();
    expect(await host.next()).toEqual({ t: "left", conn: 1, roomClosed: false });
    host.close();
    expect(await b.next()).toEqual({ t: "left", conn: 0, roomClosed: true });
    b.close();
  });

  it("rejects unknown codes and a seventh player", async () => {
    const stranger = client({ type: "join", code: "ZZZZZZ" });
    expect(await stranger.next()).toEqual({ t: "error", reason: "room_not_found" });
    stranger.close();

    const host = client({ type: "create" });
    const code = ((await host.next()) as { code: string }).code;
    const guests = [];
    for (let i = 1; i <= 5; i++) {
      const guest = client({ type: "join", code });
      expect(await guest.next()).toEqual({ t: "joined", conn: i });
      guests.push(guest);
    }
    const extra = client({ type: "join", code });
    expect(await extra.next()).toEqual({ t: "error", reason: "room_full" });
    [host, extra, ...guests].forEach((c) => c.close());
  });
});
