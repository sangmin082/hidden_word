/**
 * Room relay server. This one is shared with the other games and seats 2 players per room.
 * For 3–6 players, deploy `server/` (see render.yaml) and point this at it.
 */
export const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "wss://reverse-chess-server.onrender.com";
