'use strict';

const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { GameEngine } = require('./gameEngine');
const { AVATARS, REACTIONS } = require('./scenarios');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 10000,
  pingTimeout: 20000,
  transports: ['websocket', 'polling']
});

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
  // Prefer typical Wi-Fi / LAN ranges (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  addresses.sort((a, b) => {
    const score = (ip) =>
      ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
    return score(a.address) - score(b.address);
  });
  return addresses;
}

const engine = new GameEngine((room, opts = {}) => {
  broadcastRoomState(room, opts);
});

function broadcastRoomState(room, opts = {}) {
  if (room.hostSocketId) {
    io.to(room.hostSocketId).emit('host:state', engine.getHostState(room));
  }
  if (opts.answerProgressOnly) {
    // Only need to inform players who haven't synced their own answer state?
    // Actually each player already got ack on submit, so host update is enough!
    return;
  }
  for (const player of room.players.values()) {
    if (player.socketId && player.connected) {
      io.to(player.socketId).emit('player:state', engine.getPlayerState(room, player.id));
    }
  }
}

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    rooms: engine.rooms.size,
    uptimeSec: Math.round(process.uptime())
  });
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
      color: {
        dark: '#151921',
        light: '#fffdf8'
      }
    });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(svg);
  } catch (err) {
    res.status(500).json({ error: 'Impossible de générer le QR code.' });
  }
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

// Socket.IO realtime handlers
io.on('connection', (socket) => {
  // --- HOST EVENTS ---
  socket.on('host:create', (options, cb) => {
    const room = engine.createRoom(options || {});
    room.hostSocketId = socket.id;
    socket.join(`room:${room.code}`);
    const payload = {
      ok: true,
      code: room.code,
      hostToken: room.hostToken,
      state: engine.getHostState(room)
    };
    if (typeof cb === 'function') cb(payload);
  });

  socket.on('host:resume', ({ code, hostToken } = {}, cb) => {
    const room = engine.verifyHost(code, hostToken);
    if (!room) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Session expirée ou introuvable.' });
      return;
    }
    room.hostSocketId = socket.id;
    socket.join(`room:${room.code}`);
    if (typeof cb === 'function') {
      cb({ ok: true, code: room.code, hostToken: room.hostToken, state: engine.getHostState(room) });
    }
  });

  socket.on('host:settings', ({ code, hostToken, settings } = {}, cb) => {
    const room = engine.verifyHost(code, hostToken);
    if (!room) return typeof cb === 'function' && cb({ ok: false });
    engine.updateSettings(room, settings);
    broadcastRoomState(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  socket.on('host:addBots', ({ code, hostToken } = {}, cb) => {
    const room = engine.verifyHost(code, hostToken);
    if (!room) return typeof cb === 'function' && cb({ ok: false });
    const added = engine.addDemoBots(room);
    broadcastRoomState(room);
    if (typeof cb === 'function') cb({ ok: true, added });
  });

  socket.on('host:clearBots', ({ code, hostToken } = {}, cb) => {
    const room = engine.verifyHost(code, hostToken);
    if (!room) return typeof cb === 'function' && cb({ ok: false });
    const removed = engine.clearDemoBots(room);
    broadcastRoomState(room);
    if (typeof cb === 'function') cb({ ok: true, removed });
  });

  socket.on('host:kick', ({ code, hostToken, playerId } = {}, cb) => {
    const room = engine.verifyHost(code, hostToken);
    if (!room) return typeof cb === 'function' && cb({ ok: false });
    const kicked = engine.kickPlayer(room, playerId);
    if (kicked && kicked.socketId) {
      io.to(kicked.socketId).emit('player:kicked', {
        reason: 'Tu as été retiré de la salle par l’animateur.'
      });
    }
    broadcastRoomState(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  socket.on('host:start', ({ code, hostToken } = {}, cb) => {
    const room = engine.verifyHost(code, hostToken);
    if (!room) return typeof cb === 'function' && cb({ ok: false, error: 'Salle introuvable.' });
    const res = engine.startGame(room);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host:reveal', ({ code, hostToken } = {}, cb) => {
    const room = engine.verifyHost(code, hostToken);
    if (!room) return typeof cb === 'function' && cb({ ok: false });
    engine.revealRound(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  socket.on('host:next', ({ code, hostToken } = {}, cb) => {
    const room = engine.verifyHost(code, hostToken);
    if (!room) return typeof cb === 'function' && cb({ ok: false });
    engine.showLeaderboardOrAdvance(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  socket.on('host:reset', ({ code, hostToken } = {}, cb) => {
    const room = engine.verifyHost(code, hostToken);
    if (!room) return typeof cb === 'function' && cb({ ok: false });
    engine.resetToLobby(room);
    broadcastRoomState(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  // --- PLAYER EVENTS ---
  socket.on('player:join', ({ code, name, avatarId, playerToken } = {}, cb) => {
    const room = engine.getRoom(code);
    if (!room) {
      if (typeof cb === 'function') {
        cb({ ok: false, error: 'Code de salle introuvable. Vérifie les 4 caractères affichés à l’écran.' });
      }
      return;
    }

    const res = engine.joinPlayer(room, {
      name,
      avatarId,
      playerToken,
      socketId: socket.id
    });

    if (res.error) {
      if (typeof cb === 'function') cb({ ok: false, error: res.error });
      return;
    }

    socket.join(`room:${room.code}`);
    socket.data.roomCode = room.code;
    socket.data.playerId = res.player.id;

    // Notify host immediately
    if (room.hostSocketId) {
      io.to(room.hostSocketId).emit('host:state', engine.getHostState(room));
      if (!res.reconnected) {
        io.to(room.hostSocketId).emit('host:playerJoined', {
          name: res.player.name,
          avatar: res.player.avatar
        });
      }
    }

    if (typeof cb === 'function') {
      cb({
        ok: true,
        playerToken: res.player.id,
        reconnected: res.reconnected,
        state: engine.getPlayerState(room, res.player.id)
      });
    }
  });

  socket.on('player:answer', ({ code, playerToken, choiceIndex } = {}, cb) => {
    const room = engine.getRoom(code || socket.data.roomCode);
    const pid = playerToken || socket.data.playerId;
    if (!room || !pid) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Session perdue.' });
      return;
    }
    const res = engine.submitAnswer(room, pid, Number(choiceIndex));
    if (typeof cb === 'function') {
      cb({
        ok: !res.error,
        error: res.error,
        state: engine.getPlayerState(room, pid)
      });
    }
  });

  socket.on('player:react', ({ code, playerToken, reactionId } = {}) => {
    const room = engine.getRoom(code || socket.data.roomCode);
    const pid = playerToken || socket.data.playerId;
    const reaction = REACTIONS.find((r) => r.id === reactionId);
    if (!room || !pid || !reaction) return;
    const player = room.players.get(pid);
    if (!player) return;

    // Simple per-socket rate limit (max 1 reaction / 700ms)
    const now = Date.now();
    if (socket.data.lastReactAt && now - socket.data.lastReactAt < 700) return;
    socket.data.lastReactAt = now;

    if (room.hostSocketId) {
      io.to(room.hostSocketId).emit('host:reaction', {
        reaction,
        name: player.name
      });
    }
  });

  socket.on('disconnect', () => {
    const info = engine.disconnectSocket(socket.id);
    if (info && info.room.hostSocketId) {
      io.to(info.room.hostSocketId).emit('host:state', engine.getHostState(info.room));
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const lans = getLocalIPv4Addresses();
  console.log('');
  console.log('==============================================================');
  console.log('  🚀 Mission Anti-Burn-out — Sprint Survival (Live Server)');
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
