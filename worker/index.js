import { DurableObject } from 'cloudflare:workers';
import {
  AVATARS,
  REACTIONS,
  PROTECTIVE_DECISIONS,
  CLOSING_QUOTE,
  getScenariosForMode,
  getHealthStatus,
  getFinalProfile
} from './scenarios.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INITIAL_STATS = { sante: 75, stress: 30, livraison: 15 };
const MAX_PLAYERS_PER_ROOM = 120;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, Math.round(v)));
}

function sanitizeName(raw) {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
}

function secureCode(length = 4) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return out;
}

function secureToken() {
  return crypto.randomUUID().replace(/-/g, '');
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

export class GameRoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;

    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          json TEXT NOT NULL
        )
      `);
      this.loadRoom();
    });

    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  loadRoom() {
    const rows = this.ctx.storage.sql.exec('SELECT json FROM room_state WHERE id = 1').toArray();
    if (rows.length > 0 && rows[0].json) {
      try {
        this.room = JSON.parse(rows[0].json);
      } catch {
        this.room = null;
      }
    }
    return this.room;
  }

  saveRoom() {
    if (!this.room) return;
    this.room.lastActivityAt = Date.now();
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO room_state (id, json) VALUES (1, ?)',
      JSON.stringify(this.room)
    );
  }

  // RPC method called by Worker when creating a fresh room
  async initRoom(code, hostToken, options = {}) {
    const now = Date.now();
    // Avoid colliding with an active room created within last 3 hours
    if (this.room && now - (this.room.lastActivityAt || 0) < 3 * 60 * 60 * 1000) {
      return { ok: false, collision: true };
    }

    const mode = options.mode === 'classic4' ? 'classic4' : 'sprint5';
    const timeLimit = 0;

    this.room = {
      code,
      hostToken,
      phase: 'lobby',
      mode,
      timeLimit,
      roundIndex: -1,
      questionStartedAt: null,
      questionEndsAt: null,
      players: {}, // playerId -> player object
      createdAt: now,
      lastActivityAt: now
    };
    this.saveRoom();
    await this.ctx.storage.deleteAlarm();
    console.log(JSON.stringify({ event: 'room_created', code, mode, timeLimit }));
    return { ok: true, code, hostToken, state: this.buildHostState() };
  }

  async fetch(request) {
    const url = new URL(request.url);
    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    if (!this.room) {
      return new Response('Room not found', { status: 404 });
    }

    const role = url.searchParams.get('role') === 'host' ? 'host' : 'player';
    const token = url.searchParams.get('token') || '';

    if (role === 'host' && !timingSafeEqualStr(token, this.room.hostToken)) {
      return new Response('Unauthorized host token', { status: 403 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      role,
      playerId: null,
      lastReactAt: 0
    });

    if (role === 'host') {
      this.safeSend(server, { type: 'host:state', data: this.buildHostState() });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  safeSend(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      // Ignore broken socket
    }
  }

  getConnectedPlayerIds() {
    const connected = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && att.role === 'player' && att.playerId) {
        connected.add(att.playerId);
      }
    }
    return connected;
  }

  sendToHosts(obj) {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && att.role === 'host') {
        this.safeSend(ws, obj);
      }
    }
  }

  broadcastRoomState(answerProgressOnly = false) {
    if (!this.room) return;
    const hostState = this.buildHostState();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (!att) continue;
      if (att.role === 'host') {
        this.safeSend(ws, { type: 'host:state', data: hostState });
      } else if (!answerProgressOnly && att.role === 'player' && att.playerId) {
        const pState = this.buildPlayerState(att.playerId);
        if (pState) {
          this.safeSend(ws, { type: 'player:state', data: pState });
        }
      }
    }
  }

  async alarm() {
    await this.ctx.storage.deleteAlarm();
  }

  getScenarios() {
    return getScenariosForMode(this.room.mode);
  }

  recomputeRanks() {
    const sorted = Object.values(this.room.players).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.sante !== a.sante) return b.sante - a.sante;
      if (a.stress !== b.stress) return a.stress - b.stress;
      return a.joinedAt - b.joinedAt;
    });
    sorted.forEach((p, idx) => {
      p.rank = idx + 1;
    });
    return sorted;
  }

  resetPlayerStats() {
    for (const p of Object.values(this.room.players)) {
      p.sante = INITIAL_STATS.sante;
      p.stress = INITIAL_STATS.stress;
      p.livraison = INITIAL_STATS.livraison;
      p.score = 0;
      p.prevRank = null;
      p.streak = 0;
      p.bestStreak = 0;
      p.goodCount = 0;
      p.partialCount = 0;
      p.badCount = 0;
      p.answers = {};
    }
    this.recomputeRanks();
  }

  async startNextRound() {
    const scenarios = this.getScenarios();
    this.room.roundIndex += 1;

    if (this.room.roundIndex >= scenarios.length) {
      this.room.phase = 'podium';
      this.room.questionStartedAt = null;
      this.room.questionEndsAt = null;
      this.recomputeRanks();
      this.saveRoom();
      this.broadcastRoomState(false);
      return;
    }

    const now = Date.now();
    this.room.phase = 'question';
    this.room.questionStartedAt = now;
    this.room.questionEndsAt = null;

    this.saveRoom();
    this.broadcastRoomState(false);
  }

  async revealRound() {
    if (this.room.phase !== 'question') return;
    const scenarios = this.getScenarios();
    const scenario = scenarios[this.room.roundIndex];
    if (!scenario) return;

    this.recomputeRanks();
    for (const p of Object.values(this.room.players)) {
      p.prevRank = p.rank;
    }

    for (const player of Object.values(this.room.players)) {
      const rec = player.answers[this.room.roundIndex];
      const before = {
        sante: player.sante,
        stress: player.stress,
        livraison: player.livraison,
        score: player.score
      };

      if (!rec) {
        const effects = { sante: -5, stress: 10, livraison: 0 };
        player.sante = clamp(player.sante + effects.sante, 0, 100);
        player.stress = clamp(player.stress + effects.stress, 5, 100);
        player.livraison = clamp(player.livraison + effects.livraison, 0, 100);
        player.streak = 0;

        player.answers[this.room.roundIndex] = {
          choiceIndex: -1,
          timedOut: true,
          type: 'timeout',
          points: 0,
          breakdown: { base: 0, speed: 0, streak: 0, health: 0 },
          effects,
          before,
          after: {
            sante: player.sante,
            stress: player.stress,
            livraison: player.livraison,
            score: player.score
          },
          scored: true
        };
        continue;
      }

      if (rec.scored) continue;

      const decision = scenario.decisions[rec.choiceIndex];

      let base = 0;
      let streakBonus = 0;
      let healthBonus = 0;

      if (decision.type === 'bonne') {
        player.streak += 1;
        player.bestStreak = Math.max(player.bestStreak, player.streak);
        player.goodCount += 1;

        base = 300;
        streakBonus = player.streak > 1 ? 25 * Math.min(player.streak - 1, 4) : 0;
        healthBonus = before.sante >= 70 ? 50 : 0;
      } else if (decision.type === 'partielle') {
        player.streak = 0;
        player.partialCount += 1;
        base = 100;
      } else {
        player.streak = 0;
        player.badCount += 1;
        base = 0;
      }

      const points = base + streakBonus + healthBonus;
      player.score += points;

      player.sante = clamp(player.sante + decision.effects.sante, 0, 100);
      player.stress = clamp(player.stress + decision.effects.stress, 5, 100);
      player.livraison = clamp(player.livraison + decision.effects.livraison, 0, 100);

      rec.type = decision.type;
      rec.points = points;
      rec.breakdown = { base, speed: 0, streak: streakBonus, health: healthBonus };
      rec.effects = decision.effects;
      rec.before = before;
      rec.after = {
        sante: player.sante,
        stress: player.stress,
        livraison: player.livraison,
        score: player.score
      };
      rec.scored = true;
    }

    this.recomputeRanks();
    this.room.phase = 'reveal';
    this.room.questionEndsAt = null;
    this.saveRoom();
    this.broadcastRoomState(false);
  }

  getRoomAverages() {
    const list = Object.values(this.room.players);
    if (list.length === 0) {
      return {
        sante: INITIAL_STATS.sante,
        stress: INITIAL_STATS.stress,
        livraison: INITIAL_STATS.livraison,
        counts: { equilibre: 0, tension: 0, surchauffe: 0, burnout: 0 }
      };
    }
    let sante = 0;
    let stress = 0;
    let livraison = 0;
    const counts = { equilibre: 0, tension: 0, surchauffe: 0, burnout: 0 };

    for (const p of list) {
      sante += p.sante;
      stress += p.stress;
      livraison += p.livraison;
      const st = getHealthStatus(p.sante, p.stress);
      counts[st.id] = (counts[st.id] || 0) + 1;
    }

    return {
      sante: Math.round(sante / list.length),
      stress: Math.round(stress / list.length),
      livraison: Math.round(livraison / list.length),
      counts
    };
  }

  getSpecialAwards() {
    const list = Object.values(this.room.players);
    if (list.length === 0) return [];
    const scenarios = this.getScenarios();
    const sorted = this.recomputeRanks();
    const awards = [];
    const usedIds = new Set();

    const champ = sorted[0];
    if (champ) {
      usedIds.add(champ.id);
      awards.push({
        icon: 'trophy',
        title: 'Architecte de l’Équilibre',
        playerName: champ.name,
        avatar: champ.avatar,
        detail: `${champ.score} pts · ${champ.goodCount}/${scenarios.length} bonnes décisions`
      });
    }

    const zenPool = list.filter((p) => !usedIds.has(p.id));
    const zenCandidates = zenPool.length > 0 ? zenPool : list;
    const zen = [...zenCandidates].sort((a, b) => {
      if (a.stress !== b.stress) return a.stress - b.stress;
      if (b.sante !== a.sante) return b.sante - a.sante;
      return b.score - a.score;
    })[0];
    if (zen) {
      usedIds.add(zen.id);
      awards.push({
        icon: 'zen',
        title: 'Maître Zen du Sprint',
        playerName: zen.name,
        avatar: zen.avatar,
        detail: `Santé ${zen.sante}% · Stress ${zen.stress}%`
      });
    }

    const deliveryPool = list.filter((p) => !usedIds.has(p.id));
    const deliveryCandidates = deliveryPool.length > 0 ? deliveryPool : list;
    const builder = [...deliveryCandidates].sort((a, b) => {
      if (b.livraison !== a.livraison) return b.livraison - a.livraison;
      if (b.sante !== a.sante) return b.sante - a.sante;
      return b.score - a.score;
    })[0];
    if (builder) {
      awards.push({
        icon: 'livraison',
        title: 'Livraison Durable',
        playerName: builder.name,
        avatar: builder.avatar,
        detail: `Sprint ${builder.livraison}% · Santé ${builder.sante}%`
      });
    }

    return awards;
  }

  buildHostState() {
    const scenarios = this.getScenarios();
    const sorted = this.recomputeRanks();
    const connectedIds = this.getConnectedPlayerIds();
    const scenario = scenarios[this.room.roundIndex] || null;
    const activePlayers = sorted.filter((p) => connectedIds.has(p.id));
    const answeredCount = scenario
      ? sorted.filter((p) => p.answers[this.room.roundIndex] && !p.answers[this.room.roundIndex].timedOut).length
      : 0;

    let distribution = null;
    if (scenario && ['reveal', 'leaderboard', 'podium'].includes(this.room.phase)) {
      const counts = scenario.decisions.map(() => 0);
      let timeouts = 0;
      for (const p of sorted) {
        const a = p.answers[this.room.roundIndex];
        if (!a || a.timedOut || a.choiceIndex < 0) timeouts++;
        else counts[a.choiceIndex] = (counts[a.choiceIndex] || 0) + 1;
      }
      const total = Math.max(1, sorted.length);
      distribution = {
        counts,
        percents: counts.map((c) => Math.round((c / total) * 100)),
        timeouts,
        total: sorted.length
      };
    }

    return {
      code: this.room.code,
      phase: this.room.phase,
      mode: this.room.mode,
      timeLimit: 0,
      roundIndex: this.room.roundIndex,
      totalRounds: scenarios.length,
      questionStartedAt: this.room.questionStartedAt,
      questionEndsAt: null,
      serverNow: Date.now(),
      playerCount: sorted.length,
      activePlayerCount: activePlayers.length,
      answeredCount,
      averages: this.getRoomAverages(),
      players: sorted.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        connected: connectedIds.has(p.id),
        score: p.score,
        rank: p.rank,
        prevRank: p.prevRank,
        sante: p.sante,
        stress: p.stress,
        livraison: p.livraison,
        streak: p.streak,
        goodCount: p.goodCount,
        status: getHealthStatus(p.sante, p.stress),
        hasAnswered: Boolean(
          scenario && p.answers[this.room.roundIndex] && !p.answers[this.room.roundIndex].timedOut
        )
      })),
      scenario: scenario
        ? {
            id: scenario.id,
            ticket: scenario.ticket,
            day: scenario.day,
            dayShort: scenario.dayShort,
            timeTag: scenario.timeTag,
            channel: scenario.channel,
            notif: scenario.notif,
            theme: scenario.theme,
            level: scenario.level,
            situation: scenario.situation,
            takeaway: this.room.phase === 'question' ? null : scenario.takeaway,
            decisions: scenario.decisions.map((d) => ({
              letter: d.letter,
              texte: d.texte,
              type: this.room.phase === 'question' ? null : d.type,
              consequence: this.room.phase === 'question' ? null : d.consequence,
              effects: this.room.phase === 'question' ? null : d.effects
            }))
          }
        : null,
      daysTrack: scenarios.map((s, idx) => ({
        dayShort: s.dayShort,
        day: s.day,
        state: idx < this.room.roundIndex ? 'done' : idx === this.room.roundIndex ? 'current' : 'upcoming'
      })),
      distribution,
      awards: this.room.phase === 'podium' ? this.getSpecialAwards() : null,
      protectiveDecisions: this.room.phase === 'podium' ? PROTECTIVE_DECISIONS : null,
      closingQuote: this.room.phase === 'podium' ? CLOSING_QUOTE : null
    };
  }

  buildPlayerState(playerId) {
    const player = this.room.players[playerId];
    if (!player) return null;

    const scenarios = this.getScenarios();
    const sorted = this.recomputeRanks();
    const scenario = scenarios[this.room.roundIndex] || null;
    const roundAnswer = scenario ? player.answers[this.room.roundIndex] || null : null;

    return {
      code: this.room.code,
      phase: this.room.phase,
      roundIndex: this.room.roundIndex,
      totalRounds: scenarios.length,
      timeLimit: this.room.timeLimit,
      questionEndsAt: this.room.questionEndsAt,
      serverNow: Date.now(),
      playerCount: sorted.length,
      player: {
        id: player.id,
        name: player.name,
        avatar: player.avatar,
        score: player.score,
        rank: player.rank,
        prevRank: player.prevRank,
        sante: player.sante,
        stress: player.stress,
        livraison: player.livraison,
        streak: player.streak,
        goodCount: player.goodCount,
        partialCount: player.partialCount,
        badCount: player.badCount,
        status: getHealthStatus(player.sante, player.stress)
      },
      scenario: scenario
        ? {
            ticket: scenario.ticket,
            day: scenario.day,
            dayShort: scenario.dayShort,
            timeTag: scenario.timeTag,
            channel: scenario.channel,
            notif: scenario.notif,
            theme: scenario.theme,
            situation: scenario.situation,
            takeaway: this.room.phase === 'question' ? null : scenario.takeaway,
            decisions: scenario.decisions.map((d) => ({
              letter: d.letter,
              texte: d.texte,
              type: this.room.phase === 'question' ? null : d.type,
              consequence: this.room.phase === 'question' ? null : d.consequence,
              effects: this.room.phase === 'question' ? null : d.effects
            }))
          }
        : null,
      roundAnswer: roundAnswer
        ? {
            choiceIndex: roundAnswer.choiceIndex,
            timedOut: Boolean(roundAnswer.timedOut),
            type: this.room.phase === 'question' ? null : roundAnswer.type,
            points: this.room.phase === 'question' ? null : roundAnswer.points,
            breakdown: this.room.phase === 'question' ? null : roundAnswer.breakdown,
            effects: this.room.phase === 'question' ? null : roundAnswer.effects
          }
        : null,
      top3: sorted.slice(0, 3).map((p) => ({
        name: p.name,
        avatar: p.avatar,
        score: p.score,
        rank: p.rank,
        isSelf: p.id === player.id
      })),
      finalProfile: this.room.phase === 'podium' ? getFinalProfile(player) : null
    };
  }

  reply(ws, reqId, payload) {
    if (reqId) {
      this.safeSend(ws, { type: 'ack', reqId, data: payload });
    }
  }

  async webSocketMessage(ws, rawMessage) {
    if (!this.room || typeof rawMessage !== 'string') return;
    if (rawMessage === 'ping') return;

    let msg;
    try {
      msg = JSON.parse(rawMessage);
    } catch {
      return;
    }

    const att = ws.deserializeAttachment() || { role: 'player', playerId: null, lastReactAt: 0 };
    const { type, reqId, payload = {} } = msg;

    // --- HOST ACTIONS ---
    if (att.role === 'host') {
      if (type === 'host:settings' && this.room.phase === 'lobby') {
        const s = payload.settings || {};
        if (s.mode === 'sprint5' || s.mode === 'classic4') this.room.mode = s.mode;
        this.room.timeLimit = 0;
        this.saveRoom();
        this.broadcastRoomState(false);
        this.reply(ws, reqId, { ok: true });
        return;
      }

      if (type === 'host:kick') {
        const pid = payload.playerId;
        if (pid && this.room.players[pid]) {
          delete this.room.players[pid];
          for (const sock of this.ctx.getWebSockets()) {
            const sa = sock.deserializeAttachment();
            if (sa && sa.role === 'player' && sa.playerId === pid) {
              this.safeSend(sock, {
                type: 'player:kicked',
                data: { reason: 'Tu as été retiré de la salle par l’animateur.' }
              });
              sock.serializeAttachment({ ...sa, playerId: null });
            }
          }
          this.recomputeRanks();
          this.saveRoom();
          this.broadcastRoomState(false);
        }
        this.reply(ws, reqId, { ok: true });
        return;
      }

      if (type === 'host:start') {
        if (Object.keys(this.room.players).length === 0) {
          this.reply(ws, reqId, {
            ok: false,
            error: 'En attente d’au moins un participant pour lancer le sprint.'
          });
          return;
        }
        this.resetPlayerStats();
        this.room.roundIndex = -1;
        await this.startNextRound();
        this.reply(ws, reqId, { ok: true });
        return;
      }

      if (type === 'host:reveal') {
        await this.revealRound();
        this.reply(ws, reqId, { ok: true });
        return;
      }

      if (type === 'host:next') {
        const scenarios = this.getScenarios();
        if (this.room.phase === 'reveal') {
          this.room.phase = this.room.roundIndex >= scenarios.length - 1 ? 'podium' : 'leaderboard';
          this.saveRoom();
          this.broadcastRoomState(false);
        } else if (this.room.phase === 'leaderboard') {
          await this.startNextRound();
        }
        this.reply(ws, reqId, { ok: true });
        return;
      }

      if (type === 'host:reset') {
        this.resetPlayerStats();
        this.room.phase = 'lobby';
        this.room.roundIndex = -1;
        this.room.questionStartedAt = null;
        this.room.questionEndsAt = null;
        this.saveRoom();
        await this.ctx.storage.deleteAlarm();
        this.broadcastRoomState(false);
        this.reply(ws, reqId, { ok: true });
        return;
      }
      return;
    }

    // --- PLAYER ACTIONS ---
    if (type === 'player:join') {
      const { name, avatarId, playerToken } = payload;
      if (playerToken && this.room.players[playerToken]) {
        const existing = this.room.players[playerToken];
        ws.serializeAttachment({ ...att, playerId: existing.id });
        this.broadcastRoomState(true);
        this.reply(ws, reqId, {
          ok: true,
          playerToken: existing.id,
          reconnected: true,
          state: this.buildPlayerState(existing.id)
        });
        return;
      }

      if (Object.keys(this.room.players).length >= MAX_PLAYERS_PER_ROOM) {
        this.reply(ws, reqId, { ok: false, error: 'La salle est complète (120 joueurs maximum).' });
        return;
      }

      const cleanName = sanitizeName(name);
      if (!cleanName || cleanName.length < 2) {
        this.reply(ws, reqId, { ok: false, error: 'Choisis un pseudo d’au moins 2 caractères.' });
        return;
      }

      const lowerNames = new Set(
        Object.values(this.room.players).map((p) => p.name.toLowerCase())
      );
      let finalName = cleanName;
      let suffix = 2;
      while (lowerNames.has(finalName.toLowerCase())) {
        finalName = `${cleanName.slice(0, 15)} ${suffix}`;
        suffix++;
      }

      const avatar = AVATARS.find((a) => a.id === avatarId) || AVATARS[0];
      const id = secureToken();
      this.room.players[id] = {
        id,
        name: finalName,
        avatar,
        sante: INITIAL_STATS.sante,
        stress: INITIAL_STATS.stress,
        livraison: INITIAL_STATS.livraison,
        score: 0,
        prevRank: null,
        rank: Object.keys(this.room.players).length + 1,
        streak: 0,
        bestStreak: 0,
        goodCount: 0,
        partialCount: 0,
        badCount: 0,
        answers: {},
        joinedAt: Date.now()
      };

      ws.serializeAttachment({ ...att, playerId: id });
      this.recomputeRanks();
      this.saveRoom();

      this.sendToHosts({ type: 'host:state', data: this.buildHostState() });
      this.sendToHosts({ type: 'host:playerJoined', data: { name: finalName, avatar } });

      this.reply(ws, reqId, {
        ok: true,
        playerToken: id,
        reconnected: false,
        state: this.buildPlayerState(id)
      });
      return;
    }

    if (type === 'player:answer') {
      const pid = att.playerId || payload.playerToken;
      const player = pid ? this.room.players[pid] : null;
      const scenarios = this.getScenarios();
      const scenario = scenarios[this.room.roundIndex];
      const choiceIndex = Number(payload.choiceIndex);

      if (!player || this.room.phase !== 'question' || !scenario) {
        this.reply(ws, reqId, { ok: false, error: 'Les votes ne sont pas ouverts.' });
        return;
      }
      if (choiceIndex < 0 || choiceIndex >= scenario.decisions.length) {
        this.reply(ws, reqId, { ok: false, error: 'Choix invalide.' });
        return;
      }

      if (!player.answers[this.room.roundIndex]) {
        const now = Date.now();
        player.answers[this.room.roundIndex] = {
          choiceIndex,
          answeredAt: now,
          elapsedMs: Math.max(200, now - (this.room.questionStartedAt || now)),
          scored: false
        };
        this.saveRoom();
        this.broadcastRoomState(true);
      }

      this.reply(ws, reqId, { ok: true, state: this.buildPlayerState(player.id) });
      return;
    }

    if (type === 'player:react') {
      const pid = att.playerId || payload.playerToken;
      const player = pid ? this.room.players[pid] : null;
      const reaction = REACTIONS.find((r) => r.id === payload.reactionId);
      if (!player || !reaction) return;

      const now = Date.now();
      if (att.lastReactAt && now - att.lastReactAt < 650) return;
      ws.serializeAttachment({ ...att, lastReactAt: now });

      this.sendToHosts({
        type: 'host:reaction',
        data: { reaction, name: player.name }
      });
    }
  }

  async webSocketClose(ws, code, reason) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason || '');
    } catch {
      // Ignore already closed
    }
    if (this.room) {
      this.sendToHosts({ type: 'host:state', data: this.buildHostState() });
    }
  }

  async webSocketError(ws) {
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // Ignore
    }
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    const roomNs = (ctx && ctx.exports && ctx.exports.GameRoomDO) || env.GAME_ROOM;

    if (pathname === '/health') {
      return Response.json({ ok: true, runtime: 'cloudflare-workers' });
    }

    if (pathname === '/api/meta') {
      return Response.json({
        avatars: AVATARS,
        reactions: REACTIONS,
        publicUrl: url.origin,
        lanAddresses: []
      });
    }

    if (pathname === '/api/qr') {
      const target = (url.searchParams.get('url') || '').trim();
      if (!target || target.length > 500 || !/^https?:\/\//i.test(target)) {
        return Response.json({ error: 'URL invalide.' }, { status: 400 });
      }
      return Response.redirect(
        `https://api.qrserver.com/v1/create-qr-code/?size=320x320&format=svg&color=151921&bgcolor=fffdf8&data=${encodeURIComponent(target)}`,
        302
      );
    }

    if (pathname === '/api/rooms' && request.method === 'POST') {
      let options = {};
      try {
        options = await request.json();
      } catch {
        options = {};
      }
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = secureCode(4);
        const hostToken = secureToken();
        const stub = roomNs.getByName(code);
        const res = await stub.initRoom(code, hostToken, options);
        if (res && res.ok) {
          return Response.json(res);
        }
      }
      return Response.json({ ok: false, error: 'Impossible de créer la salle.' }, { status: 500 });
    }

    if (pathname === '/ws') {
      const code = (url.searchParams.get('room') || '').trim().toUpperCase();
      if (!code || !/^[A-Z0-9]{2,8}$/.test(code)) {
        return new Response('Code de salle invalide.', { status: 400 });
      }
      const stub = roomNs.getByName(code);
      return stub.fetch(request);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  }
};
