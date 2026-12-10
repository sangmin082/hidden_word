// Veilword 방 릴레이 서버 — 방 코드로 최대 6명이 모인다.
// 서버는 게임 내용을 해석하지 않고 전달만 한다. 방장(0번)의 기기가 게임을 진행한다.
//
// 프로토콜 (JSON over WebSocket) — sangmin082/reverse_chess 릴레이 서버의 상위 호환
//   클라이언트 → 서버
//     {"type":"create"}                 방 생성
//     {"type":"join","code":"ABC123"}   방 입장
//     {"type":"move","move":{...}}      방장의 메시지는 모두에게, 참가자의 메시지는 방장에게 전달
//   서버 → 클라이언트
//     {"type":"room","code":"ABC123","player":0}   방 생성 완료 (방장 = 0)
//     {"type":"joined","player":n}                 입장 완료
//     {"type":"peer","player":n}                   (방장에게) 참가자 입장
//     {"type":"move","move":{...},"from":n}        전달된 메시지
//     {"type":"left","player":n}                   퇴장. 방장이 나가면 방이 닫힌다
//     {"type":"error","reason":"...","message":"..."}

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const MAX_PLAYERS = 6;
const MAX_MESSAGE_BYTES = 64 * 1024;
// 헷갈리기 쉬운 문자(0/O, 1/I)를 뺀 코드 알파벳
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

/** code → { sockets: Map<player, ws>, nextPlayer: number } */
const rooms = new Map();

function generateCode() {
  let code;
  do {
    code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function send(ws, message) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
}

const httpServer = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Veilword 릴레이 서버 동작 중\n');
});
const wss = new WebSocketServer({ server: httpServer, maxPayload: MAX_MESSAGE_BYTES });

wss.on('connection', (ws) => {
  ws.roomCode = null;
  ws.player = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return send(ws, { type: 'error', reason: 'bad_format', message: '잘못된 메시지 형식입니다.' });
    }

    switch (msg.type) {
      case 'create': {
        if (ws.roomCode) return send(ws, { type: 'error', reason: 'already_in_room', message: '이미 방에 있습니다.' });
        const code = generateCode();
        rooms.set(code, { sockets: new Map([[0, ws]]), nextPlayer: 1 });
        ws.roomCode = code;
        ws.player = 0;
        send(ws, { type: 'room', code, player: 0 });
        break;
      }

      case 'join': {
        if (ws.roomCode) return send(ws, { type: 'error', reason: 'already_in_room', message: '이미 방에 있습니다.' });
        const code = String(msg.code || '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) return send(ws, { type: 'error', reason: 'room_not_found', message: '존재하지 않는 방 코드입니다.' });
        if (room.sockets.size >= MAX_PLAYERS) return send(ws, { type: 'error', reason: 'room_full', message: '방이 가득 찼습니다.' });
        ws.roomCode = code;
        ws.player = room.nextPlayer++;
        room.sockets.set(ws.player, ws);
        send(ws, { type: 'joined', player: ws.player });
        send(room.sockets.get(0), { type: 'peer', player: ws.player });
        break;
      }

      case 'move': {
        const room = rooms.get(ws.roomCode);
        if (!room) return send(ws, { type: 'error', reason: 'not_in_room', message: '방에 들어가 있지 않습니다.' });
        const relayed = { type: 'move', move: msg.move, from: ws.player };
        if (ws.player === 0) room.sockets.forEach((s, player) => player !== 0 && send(s, relayed));
        else send(room.sockets.get(0), relayed);
        break;
      }

      default:
        send(ws, { type: 'error', reason: 'unknown_type', message: `알 수 없는 메시지: ${msg.type}` });
    }
  });

  ws.on('close', () => {
    const room = rooms.get(ws.roomCode);
    if (!room) return;
    room.sockets.delete(ws.player);
    if (ws.player === 0) {
      // 방장이 나가면 게임을 이어갈 수 없으므로 방을 닫는다
      room.sockets.forEach((s) => { send(s, { type: 'left', player: 0 }); s.roomCode = null; });
      rooms.delete(ws.roomCode);
    } else {
      send(room.sockets.get(0), { type: 'left', player: ws.player });
    }
  });
});

// 30초마다 ping — 응답 없는(끊긴) 연결을 정리한다
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

httpServer.listen(PORT, () => console.log(`Veilword 릴레이 서버 실행 중 — ws://0.0.0.0:${PORT}`));
