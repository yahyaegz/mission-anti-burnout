'use strict';

const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const { GameEngine } = require('./gameEngine');
const { AVATARS, REACTIONS } = require('./scenarios');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push({ name, address: iface.address });
      }
    }
  }
  addresses.sort((a, b) => {
    const score = (ip) =>
      ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
    return score(a.address) - score(b.address);
  });
  return addresses;
}

// Track WebSockets per room
const roomSockets = new Map(); // code -> Set<ws>

function getRoomSockets(code) {
  if (!roomSockets.has(code)) roomSockets.set(code, new Set());
  return roomSockets.get(code);
}

function safeSend(ws, obj) {
  if (ws && ws.readyState === 1) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      // ignore
    }
  }
}

const engine = new GameEngine((room, opts = {}) => {
  broadcastRoomState(room, opts);
});

function broadcastRoomState(room, opts = {}) {
  const sockets = getRoomSockets(room.code);
  const hostState = engine.getHostState(room);
  for (const ws of sockets) {
    if (ws.meta.role === 'host') {
      safeSend(ws, { type: 'host:state', data: hostState });
    } else if (!opts.answerProgressOnly && ws.meta.role === 'player' && ws.meta.playerId) {
      const pState = engine.getPlayerState(room, ws.meta.playerId);
      if (pState) safeSend(ws, { type: 'player:state', data: pState });
    }
  }
}

function sendToHosts(roomCode, obj) {
  for (const ws of getRoomSockets(roomCode)) {
    if (ws.meta.role === 'host') safeSend(ws, obj);
  }
}

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/health', (_req, res) => {
  res.json({ ok: true, runtime: 'node', rooms: engine.rooms.size });
});

app.get('/api/meta', (_req, res) => {
  res.json({
    avatars: AVATARS,
    reactions: REACTIONS,
    publicUrl: PUBLIC_URL || null,
    port: PORT,
    lanAddresses: getLocalIPv4Addresses()
  });
});

app.get('/api/qr', async (req, res) => {
  const url = String(req.query.url || '').trim();
  if (!url || url.length > 500 || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ error: 'URL invalide.' });
  }
  try {
    const svg = await QRCode.toString(url, {
      type: 'svg',
      margin: 2,
      width: 320,
      color: { dark: '#151921', light: '#fffdf8' }
    });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(svg);
  } catch {
    res.status(500).json({ error: 'Impossible de générer le QR code.' });
  }
});

app.post('/api/rooms', (req, res) => {
  const room = engine.createRoom(req.body || {});
  res.json({
    ok: true,
    code: room.code,
    hostToken: room.hostToken,
    state: engine.getHostState(room)
  });
});

app.get('/host', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'host.html'));
});

app.get('/play', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'play.html'));
});

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Native WebSocket endpoint matching Cloudflare Worker /ws protocol
server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }

  const code = (url.searchParams.get('room') || '').trim().toUpperCase();
  const role = url.searchParams.get('role') === 'host' ? 'host' : 'player';
  const token = url.searchParams.get('token') || '';
  const room = engine.getRoom(code);

  if (!room) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  if (role === 'host' && room.hostToken !== token) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    ws.meta = {
      id: `ws_${Math.random().toString(36).slice(2)}`,
      roomCode: room.code,
      role,
      playerId: null,
      lastReactAt: 0
    };
    getRoomSockets(room.code).add(ws);

    if (role === 'host') {
      safeSend(ws, { type: 'host:state', data: engine.getHostState(room) });
    }

    ws.on('message', (raw) => {
      const text = raw.toString();
      if (text === 'ping') {
        try { ws.send('pong'); } catch {}
        return;
      }
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      const { type, reqId, payload = {} } = msg;
      const reply = (data) => {
        if (reqId) safeSend(ws, { type: 'ack', reqId, data });
      };

      if (ws.meta.role === 'host') {
        if (type === 'host:settings') {
          engine.updateSettings(room, payload.settings);
          broadcastRoomState(room);
          return reply({ ok: true });
        }
        if (type === 'host:addBots') {
          const added = engine.addDemoBots(room);
          broadcastRoomState(room);
          return reply({ ok: true, added });
        }
        if (type === 'host:clearBots') {
          const removed = engine.clearDemoBots(room);
          broadcastRoomState(room);
          return reply({ ok: true, removed });
        }
        if (type === 'host:kick') {
          const kicked = engine.kickPlayer(room, payload.playerId);
          if (kicked) {
            for (const s of getRoomSockets(room.code)) {
              if (s.meta.role === 'player' && s.meta.playerId === payload.playerId) {
                safeSend(s, {
                  type: 'player:kicked',
                  data: { reason: 'Tu as été retiré de la salle par l’animateur.' }
                });
                s.meta.playerId = null;
              }
            }
          }
          broadcastRoomState(room);
          return reply({ ok: true });
        }
        if (type === 'host:start') {
          return reply(engine.startGame(room));
        }
        if (type === 'host:reveal') {
          engine.revealRound(room);
          return reply({ ok: true });
        }
        if (type === 'host:next') {
          engine.showLeaderboardOrAdvance(room);
          return reply({ ok: true });
        }
        if (type === 'host:reset') {
          engine.resetToLobby(room);
          broadcastRoomState(room);
          return reply({ ok: true });
        }
        return;
      }

      // Player actions
      if (type === 'player:join') {
        const res = engine.joinPlayer(room, {
          name: payload.name,
          avatarId: payload.avatarId,
          playerToken: payload.playerToken,
          socketId: ws.meta.id
        });
        if (res.error) return reply({ ok: false, error: res.error });
        ws.meta.playerId = res.player.id;
        sendToHosts(room.code, { type: 'host:state', data: engine.getHostState(room) });
        if (!res.reconnected) {
          sendToHosts(room.code, {
            type: 'host:playerJoined',
            data: { name: res.player.name, avatar: res.player.avatar }
          });
        }
        return reply({
          ok: true,
          playerToken: res.player.id,
          reconnected: res.reconnected,
          state: engine.getPlayerState(room, res.player.id)
        });
      }

      if (type === 'player:answer') {
        const pid = ws.meta.playerId || payload.playerToken;
        if (!pid) return reply({ ok: false, error: 'Session perdue.' });
        const res = engine.submitAnswer(room, pid, Number(payload.choiceIndex));
        return reply({
          ok: !res.error,
          error: res.error,
          state: engine.getPlayerState(room, pid)
        });
      }

      if (type === 'player:react') {
        const pid = ws.meta.playerId || payload.playerToken;
        const reaction = REACTIONS.find((r) => r.id === payload.reactionId);
        const player = pid ? room.players.get(pid) : null;
        if (!player || !reaction) return;
        const now = Date.now();
        if (ws.meta.lastReactAt && now - ws.meta.lastReactAt < 650) return;
        ws.meta.lastReactAt = now;
        sendToHosts(room.code, {
          type: 'host:reaction',
          data: { reaction, name: player.name }
        });
      }
    });

    ws.on('close', () => {
      getRoomSockets(room.code).delete(ws);
      const info = engine.disconnectSocket(ws.meta.id);
      if (info) {
        sendToHosts(room.code, { type: 'host:state', data: engine.getHostState(room) });
      }
    });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const lans = getLocalIPv4Addresses();
  console.log('');
  console.log('==============================================================');
  console.log('  Mission Anti-Burn-out — Sprint Survival (Local Server)');
  console.log('==============================================================');
  console.log(`  Écran principal (Host) : http://localhost:${PORT}/host`);
  console.log(`  Écran joueur (Test)    : http://localhost:${PORT}/play`);
  if (lans.length > 0) {
    console.log(`  Réseau local (Wi-Fi)   : http://${lans[0].address}:${PORT}`);
  }
  if (PUBLIC_URL) {
    console.log(`  URL publique           : ${PUBLIC_URL}`);
  }
  console.log('==============================================================');
  console.log('');
});
