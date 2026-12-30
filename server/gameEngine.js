'use strict';

const crypto = require('crypto');
const {
  AVATARS,
  DEMO_BOT_PROFILES,
  PROTECTIVE_DECISIONS,
  CLOSING_QUOTE,
  getScenariosForMode,
  getHealthStatus,
  getFinalProfile
} = require('./scenarios');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INITIAL_STATS = { sante: 75, stress: 30, livraison: 15 };
const MAX_PLAYERS_PER_ROOM = 120;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, Math.round(v)));
}

function sanitizeName(raw) {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  return cleaned;
}

function generateCode(existingCodes) {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!existingCodes.has(code)) return code;
  }
  return crypto.randomBytes(2).toString('hex').toUpperCase();
}

function generateToken() {
  return crypto.randomBytes(12).toString('hex');
}

class GameEngine {
  constructor(onRoomChanged) {
    this.rooms = new Map();
    this.onRoomChanged = onRoomChanged;

    // Clean up stale rooms every 15 minutes
    this.cleanupInterval = setInterval(() => {
      const cutoff = Date.now() - 3 * 60 * 60 * 1000;
      for (const [code, room] of this.rooms.entries()) {
        if (room.lastActivityAt < cutoff) {
          this.clearRoomTimers(room);
          this.rooms.delete(code);
        }
      }
    }, 15 * 60 * 1000);
    if (this.cleanupInterval.unref) this.cleanupInterval.unref();
  }

  createRoom(options = {}) {
    const code = generateCode(this.rooms);
    const hostToken = generateToken();
    const mode = options.mode === 'classic4' ? 'classic4' : 'sprint5';
    const timeLimit = [0, 15, 25, 35].includes(Number(options.timeLimit))
      ? Number(options.timeLimit)
      : 25;

    const room = {
      code,
      hostToken,
      hostSocketId: null,
      phase: 'lobby', // lobby | question | reveal | leaderboard | podium
      mode,
      timeLimit,
      scenarios: getScenariosForMode(mode),
      roundIndex: -1,
      questionStartedAt: null,
      questionEndsAt: null,
      players: new Map(), // playerId -> player
      timers: {
        questionTimeout: null,
        earlyRevealTimeout: null,
        botTimeouts: []
      },
      createdAt: Date.now(),
      lastActivityAt: Date.now()
    };

    this.rooms.set(code, room);
    return room;
  }

  getRoom(code) {
    if (!code) return null;
    return this.rooms.get(String(code).trim().toUpperCase()) || null;
  }

  verifyHost(code, hostToken) {
    const room = this.getRoom(code);
    if (!room || !hostToken || room.hostToken !== hostToken) return null;
    room.lastActivityAt = Date.now();
    return room;
  }

  clearRoomTimers(room) {
    if (room.timers.questionTimeout) {
      clearTimeout(room.timers.questionTimeout);
      room.timers.questionTimeout = null;
    }
    if (room.timers.earlyRevealTimeout) {
      clearTimeout(room.timers.earlyRevealTimeout);
      room.timers.earlyRevealTimeout = null;
    }
    for (const t of room.timers.botTimeouts) {
      clearTimeout(t);
    }
    room.timers.botTimeouts = [];
  }

  updateSettings(room, settings = {}) {
    if (room.phase !== 'lobby') return false;
    if (settings.mode === 'sprint5' || settings.mode === 'classic4') {
      room.mode = settings.mode;
      room.scenarios = getScenariosForMode(room.mode);
    }
    if ([0, 15, 25, 35].includes(Number(settings.timeLimit))) {
      room.timeLimit = Number(settings.timeLimit);
    }
    room.lastActivityAt = Date.now();
    return true;
  }

  joinPlayer(room, { name, avatarId, playerToken, socketId }) {
    room.lastActivityAt = Date.now();

    // Try reconnect first
    if (playerToken && room.players.has(playerToken)) {
      const existing = room.players.get(playerToken);
      existing.socketId = socketId;
      existing.connected = true;
      return { player: existing, reconnected: true };
    }

    if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
      return { error: 'La salle est complète (120 joueurs maximum).' };
    }

    const cleanName = sanitizeName(name);
    if (!cleanName || cleanName.length < 2) {
      return { error: 'Choisis un pseudo d’au moins 2 caractères.' };
    }

    // Ensure unique nickname (case-insensitive)
    const lowerNames = new Set(
      Array.from(room.players.values()).map((p) => p.name.toLowerCase())
    );
    let finalName = cleanName;
    let suffix = 2;
    while (lowerNames.has(finalName.toLowerCase())) {
      finalName = `${cleanName.slice(0, 15)} ${suffix}`;
      suffix++;
    }

    const avatar = AVATARS.find((a) => a.id === avatarId) || AVATARS[0];
    const id = generateToken();

    const player = {
      id,
      socketId,
      name: finalName,
      avatar,
      isBot: false,
      connected: true,
      sante: INITIAL_STATS.sante,
      stress: INITIAL_STATS.stress,
      livraison: INITIAL_STATS.livraison,
      score: 0,
      prevRank: null,
      rank: room.players.size + 1,
      streak: 0,
      bestStreak: 0,
      goodCount: 0,
      partialCount: 0,
      badCount: 0,
      totalGoodAnswerMs: 0,
      answers: {}, // roundIndex -> { choiceIndex, answeredAt, elapsedMs, points, type, effects, before, after }
      joinedAt: Date.now()
    };

    room.players.set(id, player);
    this.recomputeRanks(room, false);
    return { player, reconnected: false };
  }

  disconnectSocket(socketId) {
    for (const room of this.rooms.values()) {
      if (room.hostSocketId === socketId) {
        room.hostSocketId = null;
      }
      for (const player of room.players.values()) {
        if (player.socketId === socketId) {
          player.connected = false;
          player.socketId = null;
          return { room, player };
        }
      }
    }
    return null;
  }

  kickPlayer(room, playerId) {
    const player = room.players.get(playerId);
    if (!player) return null;
    room.players.delete(playerId);
    this.recomputeRanks(room, false);
    room.lastActivityAt = Date.now();
    return player;
  }

  addDemoBots(room) {
    if (room.phase !== 'lobby') return 0;
    let added = 0;
    const existingNames = new Set(
      Array.from(room.players.values()).map((p) => p.name.toLowerCase())
    );
    for (const profile of DEMO_BOT_PROFILES) {
      if (existingNames.has(profile.name.toLowerCase())) continue;
      if (room.players.size >= MAX_PLAYERS_PER_ROOM) break;
      const avatar = AVATARS.find((a) => a.id === profile.avatarId) || AVATARS[0];
      const id = `bot_${generateToken()}`;
      room.players.set(id, {
        id,
        socketId: null,
        name: profile.name,
        avatar,
        isBot: true,
        botStyle: profile.style,
        connected: true,
        sante: INITIAL_STATS.sante,
        stress: INITIAL_STATS.stress,
        livraison: INITIAL_STATS.livraison,
        score: 0,
        prevRank: null,
        rank: room.players.size + 1,
        streak: 0,
        bestStreak: 0,
        goodCount: 0,
        partialCount: 0,
        badCount: 0,
        totalGoodAnswerMs: 0,
        answers: {},
        joinedAt: Date.now()
      });
      added++;
    }
    this.recomputeRanks(room, false);
    room.lastActivityAt = Date.now();
    return added;
  }

  clearDemoBots(room) {
    let removed = 0;
    for (const [id, player] of room.players.entries()) {
      if (player.isBot) {
        room.players.delete(id);
        removed++;
      }
    }
    this.recomputeRanks(room, false);
    room.lastActivityAt = Date.now();
    return removed;
  }

  startGame(room) {
    if (room.players.size === 0) {
      return { error: 'Ajoute au moins un joueur (ou les bots de démo) avant de lancer le sprint.' };
    }
    this.resetPlayerStats(room);
    room.roundIndex = -1;
    this.startNextRound(room);
    return { ok: true };
  }

  resetToLobby(room) {
    this.clearRoomTimers(room);
    this.resetPlayerStats(room);
    room.phase = 'lobby';
    room.roundIndex = -1;
    room.questionStartedAt = null;
    room.questionEndsAt = null;
    room.lastActivityAt = Date.now();
  }

  resetPlayerStats(room) {
    for (const p of room.players.values()) {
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
      p.totalGoodAnswerMs = 0;
      p.answers = {};
    }
    this.recomputeRanks(room, false);
  }

  startNextRound(room) {
    this.clearRoomTimers(room);
    room.roundIndex += 1;
    room.lastActivityAt = Date.now();

    if (room.roundIndex >= room.scenarios.length) {
      room.phase = 'podium';
      room.questionStartedAt = null;
      room.questionEndsAt = null;
      this.recomputeRanks(room, false);
      this.onRoomChanged(room);
      return;
    }

    room.phase = 'question';
    room.questionStartedAt = Date.now();
    room.questionEndsAt =
      room.timeLimit > 0 ? room.questionStartedAt + room.timeLimit * 1000 : null;

    if (room.timeLimit > 0) {
      room.timers.questionTimeout = setTimeout(() => {
        if (room.phase === 'question') {
          this.revealRound(room);
        }
      }, room.timeLimit * 1000 + 250);
    }

    this.scheduleBotAnswers(room);
    this.onRoomChanged(room);
  }

  scheduleBotAnswers(room) {
    const scenario = room.scenarios[room.roundIndex];
    if (!scenario) return;

    const maxDelay = room.timeLimit > 0 ? Math.min(room.timeLimit * 1000 * 0.68, 12000) : 7000;

    for (const player of room.players.values()) {
      if (!player.isBot) continue;
      const delay = 1800 + Math.floor(Math.random() * maxDelay);
      const t = setTimeout(() => {
        if (room.phase !== 'question') return;
        const choiceIndex = this.pickBotDecision(scenario, player.botStyle);
        this.submitAnswer(room, player.id, choiceIndex);
      }, delay);
      room.timers.botTimeouts.push(t);
    }
  }

  pickBotDecision(scenario, style) {
    const goodIdx = scenario.decisions.findIndex((d) => d.type === 'bonne');
    const partialIdx = scenario.decisions.findIndex((d) => d.type === 'partielle');
    const badIdx = scenario.decisions.findIndex((d) => d.type === 'mauvaise');
    const r = Math.random();

    if (style === 'balanced') {
      if (r < 0.8) return goodIdx;
      return partialIdx;
    }
    if (style === 'cautious') {
      if (r < 0.55) return goodIdx;
      if (r < 0.9) return partialIdx;
      return badIdx;
    }
    if (style === 'overworker') {
      if (r < 0.6) return badIdx;
      if (r < 0.88) return partialIdx;
      return goodIdx;
    }
    // mixed
    if (r < 0.45) return goodIdx;
    if (r < 0.8) return partialIdx;
    return badIdx;
  }

  submitAnswer(room, playerId, choiceIndex) {
    if (room.phase !== 'question') return { error: 'Les votes ne sont pas ouverts.' };
    const player = room.players.get(playerId);
    if (!player) return { error: 'Joueur introuvable.' };

    const scenario = room.scenarios[room.roundIndex];
    if (!scenario || choiceIndex < 0 || choiceIndex >= scenario.decisions.length) {
      return { error: 'Choix invalide.' };
    }

    if (player.answers[room.roundIndex]) {
      return { alreadyAnswered: true };
    }

    const now = Date.now();
    const elapsedMs = Math.max(200, now - (room.questionStartedAt || now));

    player.answers[room.roundIndex] = {
      choiceIndex,
      answeredAt: now,
      elapsedMs,
      scored: false
    };
    room.lastActivityAt = now;

    // Check if all active (connected or bot) players have answered
    const activePlayers = Array.from(room.players.values()).filter(
      (p) => p.connected || p.isBot
    );
    const answeredActive = activePlayers.filter((p) => p.answers[room.roundIndex]);

    if (activePlayers.length > 0 && answeredActive.length >= activePlayers.length) {
      if (!room.timers.earlyRevealTimeout) {
        room.timers.earlyRevealTimeout = setTimeout(() => {
          if (room.phase === 'question') {
            this.revealRound(room);
          }
        }, 900);
      }
    }

    this.onRoomChanged(room, { answerProgressOnly: true });
    return { ok: true };
  }

  revealRound(room) {
    if (room.phase !== 'question') return;
    this.clearRoomTimers(room);
    room.lastActivityAt = Date.now();

    const scenario = room.scenarios[room.roundIndex];
    if (!scenario) return;

    // Snapshot previous ranks
    this.recomputeRanks(room, false);
    for (const p of room.players.values()) {
      p.prevRank = p.rank;
    }

    const totalTimeMs = room.timeLimit > 0 ? room.timeLimit * 1000 : 25000;

    for (const player of room.players.values()) {
      const rec = player.answers[room.roundIndex];
      const before = {
        sante: player.sante,
        stress: player.stress,
        livraison: player.livraison,
        score: player.score
      };

      if (!rec) {
        // Did not answer in time
        const effects = { sante: -5, stress: 10, livraison: 0 };
        player.sante = clamp(player.sante + effects.sante, 0, 100);
        player.stress = clamp(player.stress + effects.stress, 5, 100);
        player.livraison = clamp(player.livraison + effects.livraison, 0, 100);
        player.streak = 0;

        player.answers[room.roundIndex] = {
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
      const remainingRatio =
        room.timeLimit > 0
          ? Math.max(0, Math.min(1, 1 - rec.elapsedMs / totalTimeMs))
          : 0.5;

      let base = 0;
      let speed = 0;
      let streakBonus = 0;
      let healthBonus = 0;

      if (decision.type === 'bonne') {
        player.streak += 1;
        player.bestStreak = Math.max(player.bestStreak, player.streak);
        player.goodCount += 1;
        player.totalGoodAnswerMs += rec.elapsedMs;

        base = 300;
        speed = Math.round(100 * remainingRatio);
        streakBonus = player.streak > 1 ? 25 * Math.min(player.streak - 1, 4) : 0;
        healthBonus = before.sante >= 70 ? 25 : 0;
      } else if (decision.type === 'partielle') {
        player.streak = 0;
        player.partialCount += 1;
        base = 100;
        speed = Math.round(30 * remainingRatio);
      } else {
        // Sacrifier sa santé ne rapporte jamais de points
        player.streak = 0;
        player.badCount += 1;
        base = 0;
      }

      const points = base + speed + streakBonus + healthBonus;
      player.score += points;

      player.sante = clamp(player.sante + decision.effects.sante, 0, 100);
      player.stress = clamp(player.stress + decision.effects.stress, 5, 100);
      player.livraison = clamp(player.livraison + decision.effects.livraison, 0, 100);

      rec.type = decision.type;
      rec.points = points;
      rec.breakdown = { base, speed, streak: streakBonus, health: healthBonus };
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

    this.recomputeRanks(room, false);
    room.phase = 'reveal';
    room.questionEndsAt = null;
    this.onRoomChanged(room);
  }

  showLeaderboardOrAdvance(room) {
    room.lastActivityAt = Date.now();
    if (room.phase === 'reveal') {
      if (room.roundIndex >= room.scenarios.length - 1) {
        room.phase = 'podium';
        this.onRoomChanged(room);
      } else {
        room.phase = 'leaderboard';
        this.onRoomChanged(room);
      }
      return;
    }
    if (room.phase === 'leaderboard') {
      this.startNextRound(room);
    }
  }

  recomputeRanks(room) {
    const sorted = Array.from(room.players.values()).sort((a, b) => {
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

  getRoomAverages(room) {
    const list = Array.from(room.players.values());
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

  getSpecialAwards(room) {
    const list = Array.from(room.players.values());
    if (list.length === 0) return [];

    const sorted = this.recomputeRanks(room);
    const awards = [];
    const usedIds = new Set();

    // 1. Champion
    const champ = sorted[0];
    if (champ) {
      usedIds.add(champ.id);
      awards.push({
        icon: 'trophy',
        title: 'Architecte de l’Équilibre',
        playerName: champ.name,
        avatar: champ.avatar,
        detail: `${champ.score} pts · ${champ.goodCount}/${room.scenarios.length} bonnes décisions`
      });
    }

    // 2. Maître Zen (lowest stress, highest health — prefer distinct player when tied/close)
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

    // 3. Réflexe Anti-Burn-out (fastest average among players with >= 1 good answer, prefer distinct)
    const allFast = list.filter((p) => p.goodCount >= 1);
    const distinctFast = allFast.filter((p) => !usedIds.has(p.id));
    const fastCandidates = distinctFast.length > 0 ? distinctFast : allFast;
    if (fastCandidates.length > 0) {
      const fastest = [...fastCandidates].sort(
        (a, b) => a.totalGoodAnswerMs / a.goodCount - b.totalGoodAnswerMs / b.goodCount
      )[0];
      const avgSec = (fastest.totalGoodAnswerMs / fastest.goodCount / 1000).toFixed(1);
      awards.push({
        icon: 'bolt',
        title: 'Réflexe Anti-Burn-out',
        playerName: fastest.name,
        avatar: fastest.avatar,
        detail: `${avgSec} s en moyenne`
      });
    }

    return awards;
  }

  getHostState(room) {
    const sorted = this.recomputeRanks(room);
    const scenario = room.scenarios[room.roundIndex] || null;
    const activePlayers = sorted.filter((p) => p.connected || p.isBot);
    const answeredCount = scenario
      ? sorted.filter((p) => p.answers[room.roundIndex] && !p.answers[room.roundIndex].timedOut).length
      : 0;

    let distribution = null;
    if (scenario && (room.phase === 'reveal' || room.phase === 'leaderboard' || room.phase === 'podium')) {
      const counts = scenario.decisions.map(() => 0);
      let timeouts = 0;
      for (const p of sorted) {
        const a = p.answers[room.roundIndex];
        if (!a || a.timedOut || a.choiceIndex < 0) {
          timeouts++;
        } else {
          counts[a.choiceIndex] = (counts[a.choiceIndex] || 0) + 1;
        }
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
      code: room.code,
      phase: room.phase,
      mode: room.mode,
      timeLimit: room.timeLimit,
      roundIndex: room.roundIndex,
      totalRounds: room.scenarios.length,
      questionStartedAt: room.questionStartedAt,
      questionEndsAt: room.questionEndsAt,
      serverNow: Date.now(),
      playerCount: sorted.length,
      activePlayerCount: activePlayers.length,
      answeredCount,
      hasBots: sorted.some((p) => p.isBot),
      averages: this.getRoomAverages(room),
      players: sorted.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: p.isBot,
        connected: p.connected,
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
          scenario && p.answers[room.roundIndex] && !p.answers[room.roundIndex].timedOut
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
            takeaway: room.phase === 'question' ? null : scenario.takeaway,
            decisions: scenario.decisions.map((d) => ({
              letter: d.letter,
              texte: d.texte,
              type: room.phase === 'question' ? null : d.type,
              consequence: room.phase === 'question' ? null : d.consequence,
              effects: room.phase === 'question' ? null : d.effects
            }))
          }
        : null,
      daysTrack: room.scenarios.map((s, idx) => ({
        dayShort: s.dayShort,
        day: s.day,
        state: idx < room.roundIndex ? 'done' : idx === room.roundIndex ? 'current' : 'upcoming'
      })),
      distribution,
      awards: room.phase === 'podium' ? this.getSpecialAwards(room) : null,
      protectiveDecisions: room.phase === 'podium' ? PROTECTIVE_DECISIONS : null,
      closingQuote: room.phase === 'podium' ? CLOSING_QUOTE : null
    };
  }

  getPlayerState(room, playerId) {
    const player = room.players.get(playerId);
    if (!player) return null;

    const sorted = this.recomputeRanks(room);
    const scenario = room.scenarios[room.roundIndex] || null;
    const roundAnswer = scenario ? player.answers[room.roundIndex] || null : null;
    const status = getHealthStatus(player.sante, player.stress);

    return {
      code: room.code,
      phase: room.phase,
      roundIndex: room.roundIndex,
      totalRounds: room.scenarios.length,
      timeLimit: room.timeLimit,
      questionEndsAt: room.questionEndsAt,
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
        status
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
            takeaway: room.phase === 'question' ? null : scenario.takeaway,
            decisions: scenario.decisions.map((d) => ({
              letter: d.letter,
              texte: d.texte,
              type: room.phase === 'question' ? null : d.type,
              consequence: room.phase === 'question' ? null : d.consequence,
              effects: room.phase === 'question' ? null : d.effects
            }))
          }
        : null,
      roundAnswer: roundAnswer
        ? {
            choiceIndex: roundAnswer.choiceIndex,
            timedOut: Boolean(roundAnswer.timedOut),
            type: room.phase === 'question' ? null : roundAnswer.type,
            points: room.phase === 'question' ? null : roundAnswer.points,
            breakdown: room.phase === 'question' ? null : roundAnswer.breakdown,
            effects: room.phase === 'question' ? null : roundAnswer.effects
          }
        : null,
      top3: sorted.slice(0, 3).map((p) => ({
        name: p.name,
        avatar: p.avatar,
        score: p.score,
        rank: p.rank,
        isSelf: p.id === player.id
      })),
      finalProfile: room.phase === 'podium' ? getFinalProfile(player) : null
    };
  }
}

module.exports = { GameEngine };
