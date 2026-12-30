(function () {
  'use strict';

  const I = window.GameIcons;
  let roomSocket = null;
  const mainEl = document.getElementById('host-main');
  const topCodeEl = document.getElementById('top-code');
  const topPlayersEl = document.getElementById('top-players');
  const topDaysEl = document.getElementById('top-days-track');
  const reactionsLayer = document.getElementById('reactions-layer');
  const qrModal = document.getElementById('qr-modal');
  const urlModal = document.getElementById('url-modal');

  // Hydrate static topbar SVG icons
  document.getElementById('ico-qr').innerHTML = I.icon('qr');
  document.getElementById('ico-link').innerHTML = I.icon('link');
  document.getElementById('ico-sound').innerHTML = I.icon('soundOn');
  document.getElementById('ico-full').innerHTML = I.icon('fullscreen');
  document.getElementById('ico-reset').innerHTML = I.icon('reset');

  let roomCode = sessionStorage.getItem('mab_host_code') || null;
  let hostToken = sessionStorage.getItem('mab_host_token') || null;
  let customBaseUrl = localStorage.getItem('mab_custom_base_url') || '';
  let serverMeta = { publicUrl: null, port: 3000, lanAddresses: [] };

  let currentState = null;
  let lastRenderedPhase = null;
  let lastRenderedRound = null;
  let serverClockOffset = 0;
  let timerRAF = null;
  let lastTickSecond = null;
  let confettiRunning = false;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getBaseJoinOrigin() {
    if (customBaseUrl && /^https?:\/\//i.test(customBaseUrl)) {
      return customBaseUrl.replace(/\/+$/, '');
    }
    if (serverMeta.publicUrl) {
      return serverMeta.publicUrl.replace(/\/+$/, '');
    }
    const loc = window.location;
    const isLocalhost =
      loc.hostname === 'localhost' || loc.hostname === '127.0.0.1' || loc.hostname === '::1';
    if (isLocalhost && serverMeta.lanAddresses && serverMeta.lanAddresses.length > 0) {
      return `${loc.protocol}//${serverMeta.lanAddresses[0].address}:${loc.port || serverMeta.port}`;
    }
    return loc.origin;
  }

  function getJoinUrl() {
    const base = getBaseJoinOrigin();
    return roomCode ? `${base}/play?code=${encodeURIComponent(roomCode)}` : `${base}/play`;
  }

  function getQrSrc() {
    const target = getJoinUrl();
    if (typeof window.qrcode === 'function') {
      try {
        const qr = window.qrcode(0, 'M');
        qr.addData(target);
        qr.make();
        const count = qr.getModuleCount();
        const margin = 2;
        const total = count + margin * 2;
        const paths = [];
        for (let r = 0; r < count; r++) {
          for (let c = 0; c < count; c++) {
            if (qr.isDark(r, c)) paths.push(`M${c + margin},${r + margin}h1v1h-1z`);
          }
        }
        const svg =
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">` +
          `<rect width="${total}" height="${total}" fill="#fffdf8"/>` +
          `<path fill="#151921" d="${paths.join('')}"/>` +
          `</svg>`;
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      } catch {
        // fallback below
      }
    }
    return `/api/qr?url=${encodeURIComponent(target)}`;
  }

  function isLocalOnlyOrigin() {
    const origin = getBaseJoinOrigin();
    return /localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\./i.test(origin);
  }

  function santeClass(val) {
    return val >= 65 ? 'sante-high' : val >= 35 ? 'sante-mid' : 'sante-low';
  }

  function stressClass(val) {
    return val <= 40 ? 'stress-low' : val <= 70 ? 'stress-mid' : 'stress-high';
  }

  function formatDelta(val, invertGood) {
    if (val === 0) return { text: '0', cls: 'neutral' };
    const sign = val > 0 ? '+' : '';
    const isGood = invertGood ? val < 0 : val > 0;
    return { text: `${sign}${val}`, cls: isGood ? 'good' : 'bad' };
  }

  function effectChipsHtml(effects) {
    if (!effects) return '';
    const s = formatDelta(effects.sante, false);
    const st = formatDelta(effects.stress, true);
    const l = formatDelta(effects.livraison, false);
    return `
      <div class="delta-row">
        <span class="delta-chip ${s.cls}">SANTÉ ${s.text}</span>
        <span class="delta-chip ${st.cls}">STRESS ${st.text}</span>
        <span class="delta-chip ${l.cls}">SPRINT ${l.text}</span>
      </div>
    `;
  }

  function collectiveTelemetryHtml(avg) {
    if (!avg) return '';
    const c = avg.counts || {};
    return `
      <div class="telemetry-3">
        <div class="meter-block">
          <div class="meter-head">
            <span class="lbl">${I.icon('sante')} Santé</span>
            <span class="val">${avg.sante}%</span>
          </div>
          ${I.segmentedMeter(avg.sante, santeClass(avg.sante), 10)}
        </div>
        <div class="meter-block">
          <div class="meter-head">
            <span class="lbl">${I.icon('stress')} Stress</span>
            <span class="val">${avg.stress}%</span>
          </div>
          ${I.segmentedMeter(avg.stress, stressClass(avg.stress), 10)}
        </div>
        <div class="meter-block">
          <div class="meter-head">
            <span class="lbl">${I.icon('livraison')} Sprint</span>
            <span class="val">${avg.livraison}%</span>
          </div>
          ${I.segmentedMeter(avg.livraison, 'livraison', 10)}
        </div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap">
        <div style="display:flex;gap:0.4rem;flex-wrap:wrap">
          <span class="tag vert">${c.equilibre || 0} Équilibré${(c.equilibre || 0) > 1 ? 's' : ''}</span>
          <span class="tag ambre">${c.tension || 0} Tension</span>
          <span class="tag rouge">${(c.surchauffe || 0) + (c.burnout || 0)} Zone rouge</span>
        </div>
        <div class="ecg-wrap" title="Pouls de stress moyen de la salle">
          ${I.stressWave(avg.stress)}
          <span class="mono" style="font-size:0.7rem;font-weight:700">${avg.stress} BPM</span>
        </div>
      </div>
    `;
  }

  function spawnSticker(iconName, label, name, tone) {
    const el = document.createElement('div');
    el.className = `floating-sticker tone-${tone || 'cobalt'}`;
    const tilt = ((Math.random() - 0.5) * 12).toFixed(1);
    el.style.setProperty('--tilt', `${tilt}deg`);
    el.style.left = `${8 + Math.random() * 80}%`;
    el.innerHTML = `${I.icon(iconName)} <span>${escapeHtml(label)}</span> <span class="st-name">· ${escapeHtml(name)}</span>`;
    reactionsLayer.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function updateTopbar(state) {
    topCodeEl.textContent = state.code;
    topPlayersEl.innerHTML = `${I.icon('users')} ${state.playerCount} ingénieur${state.playerCount > 1 ? 's' : ''}`;

    if (state.phase === 'lobby') {
      topDaysEl.innerHTML = '';
    } else if (state.daysTrack) {
      topDaysEl.innerHTML = state.daysTrack
        .map(
          (d) =>
            `<span class="day-tab ${state.phase === 'podium' ? 'done' : d.state}">${escapeHtml(d.dayShort)}</span>`
        )
        .join('');
    }

    document.getElementById('modal-code').textContent = state.code;
    document.getElementById('modal-url').textContent = getJoinUrl();
    document.getElementById('modal-qr-img').src = getQrSrc();
  }

  function renderLobby(state) {
    const joinUrl = getJoinUrl();
    const isLocal = isLocalOnlyOrigin();

    const rosterHtml = state.players.length
      ? state.players
          .map(
            (p) => `
            <span class="player-tag ${p.isBot ? 'bot' : ''} ${!p.connected && !p.isBot ? 'offline' : ''}">
              ${I.roleBadge(p.avatar, 'sm')}
              <span>${escapeHtml(p.name)}</span>
              <span class="r-code">${escapeHtml(p.isBot ? 'BOT' : p.avatar.code)}</span>
              <button type="button" class="kick-x" data-kick="${escapeHtml(p.id)}" title="Retirer ${escapeHtml(p.name)}">✕</button>
            </span>`
          )
          .join('')
      : `<div class="empty-roster">
          <strong style="font-size:1.05rem;color:var(--ink)">Salle ouverte — en attente de l’équipe</strong>
          <span style="font-size:0.9rem">Scannez le QR code ou saisissez le code <strong>${escapeHtml(state.code)}</strong> depuis vos téléphones.</span>
        </div>`;

    mainEl.innerHTML = `
      <div class="lobby-grid">
        <section class="sheet ticket-panel">
          <div class="ticket-head">
            <span><i class="led-dot"></i>ACCÈS JOUEURS</span>
            <span>CLIC = ZOOM</span>
          </div>
          <div class="ticket-body">
            <div class="qr-plate" id="lobby-qr-box" title="Cliquer pour agrandir le QR code">
              <img src="${getQrSrc()}" alt="QR Code de la salle">
            </div>
            <div>
              <div class="kicker" style="margin-bottom:0.35rem">Code de la salle</div>
              <div class="room-code-display">${escapeHtml(state.code)}</div>
            </div>
            <div class="url-strip">${escapeHtml(joinUrl)}</div>
            ${
              isLocal
                ? `<div class="local-hint">
                    <strong>Réseau local :</strong> même Wi-Fi / partage de connexion, ou cliquez sur <strong>URL QR</strong> en haut pour utiliser un lien public.
                  </div>`
                : ''
            }
          </div>
        </section>

        <section class="sheet lobby-right">
          <div class="lobby-headline">
            <p class="kicker">Atelier interactif · Santé au travail en IT</p>
            <h1>Votre promo peut-elle <span class="serif-italic">survivre au sprint</span> ?</h1>
            <p>
              Chaque participant joue individuellement sur son téléphone et pilote ses 3 jauges :
              <strong>Santé</strong>, <strong>Stress</strong> et <strong>Sprint</strong>. Sacrifier sa santé ne rapporte jamais de points.
            </p>
          </div>

          <div class="console-settings">
            <div class="setting-col">
              <span class="kicker">Format du sprint</span>
              <div class="seg-switch">
                <button type="button" class="seg-opt ${state.mode === 'sprint5' ? 'active' : ''}" data-mode="sprint5">
                  Sprint complet · 5 jours
                </button>
                <button type="button" class="seg-opt ${state.mode === 'classic4' ? 'active' : ''}" data-mode="classic4">
                  Classique Slide 14 · 4 scénarios
                </button>
              </div>
            </div>

            <div class="setting-col">
              <span class="kicker">Chrono par décision</span>
              <div class="seg-switch">
                ${[15, 25, 35, 0]
                  .map(
                    (t) =>
                      `<button type="button" class="seg-opt ${state.timeLimit === t ? 'active' : ''}" data-time="${t}">${
                        t === 0 ? 'Illimité' : t + ' s'
                      }</button>`
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:0.45rem;flex:1;min-height:0">
            <div style="display:flex;align-items:baseline;justify-content:space-between;gap:0.5rem">
              <h3>Ingénieurs prêts <span class="mono accent-vermilion">(${state.playerCount})</span></h3>
              <span class="kicker">Cliquer ✕ pour retirer un joueur</span>
            </div>
            <div class="roster-box" id="roster-grid">${rosterHtml}</div>
          </div>

          <div class="lobby-footer">
            <div style="display:flex;gap:0.55rem;flex-wrap:wrap">
              ${
                state.hasBots
                  ? `<button type="button" class="btn danger-outline sm" id="btn-clear-bots">${I.icon('bot')} Retirer les bots</button>`
                  : `<button type="button" class="btn paper sm" id="btn-add-bots">${I.icon('bot')} Ajouter 6 bots de démo</button>`
              }
              <a href="/play?code=${encodeURIComponent(state.code)}" target="_blank" rel="noopener" class="btn paper sm">
                ${I.icon('phone')} Ouvrir un joueur test ↗
              </a>
            </div>
            <button type="button" class="btn lg" id="btn-start-game" ${state.playerCount === 0 ? 'disabled' : ''}>
              Lancer le Sprint (${state.playerCount}) →
            </button>
          </div>
        </section>
      </div>
    `;

    document.getElementById('lobby-qr-box').onclick = () => qrModal.classList.add('open');

    mainEl.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.onclick = () => {
        if (roomSocket) roomSocket.send('host:settings', { settings: { mode: btn.dataset.mode } });
      };
    });

    mainEl.querySelectorAll('[data-time]').forEach((btn) => {
      btn.onclick = () => {
        if (roomSocket) roomSocket.send('host:settings', { settings: { timeLimit: Number(btn.dataset.time) } });
      };
    });

    mainEl.querySelectorAll('[data-kick]').forEach((btn) => {
      btn.onclick = () => {
        if (roomSocket) roomSocket.send('host:kick', { playerId: btn.dataset.kick });
      };
    });

    const addBotsBtn = document.getElementById('btn-add-bots');
    if (addBotsBtn) {
      addBotsBtn.onclick = () => {
        window.SoundFX.playJoin();
        if (roomSocket) roomSocket.send('host:addBots', {});
      };
    }

    const clearBotsBtn = document.getElementById('btn-clear-bots');
    if (clearBotsBtn) {
      clearBotsBtn.onclick = () => {
        if (roomSocket) roomSocket.send('host:clearBots', {});
      };
    }

    const startBtn = document.getElementById('btn-start-game');
    if (startBtn) {
      startBtn.onclick = () => {
        window.SoundFX.playStart();
        if (roomSocket) roomSocket.send('host:start', {});
      };
    }
  }

  function renderQuestion(state) {
    const sc = state.scenario;
    const isUnlimited = !state.questionEndsAt;

    mainEl.innerHTML = `
      <section class="sheet incident-slip">
        <div class="incident-bar">
          <div class="incident-bar-left">
            <span class="incident-ticket-id">${escapeHtml(sc.ticket || 'SPR-01')}</span>
            <span><i class="led-dot red"></i>${escapeHtml(sc.day)} / ${state.totalRounds} · ${escapeHtml(sc.timeTag)}</span>
            <span style="opacity:0.75">${escapeHtml(sc.channel)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:0.75rem">
            <span style="color:#fbbf24">${escapeHtml(sc.notif)}</span>
            <span id="answer-counter" style="background:rgba(255,255,255,0.14);padding:0.18rem 0.6rem;border-radius:5px">
              ${state.answeredCount} / ${state.activePlayerCount} RÉPONSES
            </span>
          </div>
        </div>

        <div class="incident-body">
          <div>
            <span class="tag cobalt" style="margin-bottom:0.55rem">${escapeHtml(sc.theme)}</span>
            <p class="incident-text">${sc.situation}</p>
          </div>
          <div class="chrono-dial" id="timer-pill">
            <span class="kicker" style="font-size:0.65rem">CHRONO</span>
            <span class="chrono-num" id="timer-num">${isUnlimited ? '∞' : state.timeLimit + 's'}</span>
          </div>
        </div>

        <div class="timer-rail">
          <div class="timer-rail-fill" id="timer-bar-fill" style="width:100%"></div>
        </div>
      </section>

      <section class="decisions-grid">
        ${sc.decisions
          .map(
            (d) => `
            <article class="sheet action-card">
              <div class="action-head">
                <span class="index-tab">${escapeHtml(d.letter)}</span>
                <span class="kicker">Option ${escapeHtml(d.letter)}</span>
              </div>
              <p class="action-text">${escapeHtml(d.texte)}</p>
            </article>`
          )
          .join('')}
      </section>

      <section class="sheet voters-bar">
        <div class="voters-chips" id="voter-dots">${voterDotsHtml(state)}</div>
        <button type="button" class="btn ink" id="btn-reveal-now">
          Révéler les conséquences →
        </button>
      </section>
    `;

    document.getElementById('btn-reveal-now').onclick = () => {
      if (roomSocket) roomSocket.send('host:reveal', {});
    };

    startTimerLoop(state);
  }

  function voterDotsHtml(state) {
    const shown = state.players.slice(0, 26);
    const extra = state.players.length - shown.length;
    return (
      shown
        .map(
          (p) =>
            `<span class="voter-pill ${p.hasAnswered ? 'voted' : ''}">
              ${p.hasAnswered ? I.icon('check') : '<span class="mono" style="opacity:0.5">·</span>'}
              <span>${escapeHtml(p.name)}</span>
            </span>`
        )
        .join('') +
      (extra > 0 ? `<span class="voter-pill">+${extra} autres</span>` : '')
    );
  }

  function updateQuestionProgress(state) {
    const counter = document.getElementById('answer-counter');
    if (counter) {
      counter.textContent = `${state.answeredCount} / ${state.activePlayerCount} RÉPONSES`;
    }
    const dots = document.getElementById('voter-dots');
    if (dots) {
      dots.innerHTML = voterDotsHtml(state);
    }
  }

  function stopTimerLoop() {
    if (timerRAF) {
      cancelAnimationFrame(timerRAF);
      timerRAF = null;
    }
    lastTickSecond = null;
  }

  function startTimerLoop(state) {
    stopTimerLoop();
    if (!state.questionEndsAt || !state.timeLimit) return;

    const totalMs = state.timeLimit * 1000;
    const dial = document.getElementById('timer-pill');
    const num = document.getElementById('timer-num');
    const bar = document.getElementById('timer-bar-fill');

    function frame() {
      if (!currentState || currentState.phase !== 'question' || !currentState.questionEndsAt) return;
      const nowServer = Date.now() + serverClockOffset;
      const remMs = Math.max(0, currentState.questionEndsAt - nowServer);
      const remSec = Math.ceil(remMs / 1000);
      const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));

      if (num) num.textContent = `${remSec}s`;
      if (dial) {
        dial.classList.toggle('warn', remSec <= 10 && remSec > 5);
        dial.classList.toggle('urgent', remSec <= 5);
      }
      if (bar) {
        bar.style.width = `${pct}%`;
        bar.classList.toggle('warn', remSec <= 10 && remSec > 5);
        bar.classList.toggle('urgent', remSec <= 5);
      }

      if (remSec <= 5 && remSec > 0 && remSec !== lastTickSecond) {
        lastTickSecond = remSec;
        window.SoundFX.playTick(remSec <= 3);
      }

      if (remMs > 0) {
        timerRAF = requestAnimationFrame(frame);
      }
    }

    timerRAF = requestAnimationFrame(frame);
  }

  function renderReveal(state) {
    stopTimerLoop();
    const sc = state.scenario;
    const dist = state.distribution || { counts: [0, 0, 0], percents: [0, 0, 0], timeouts: 0 };
    const isLast = state.roundIndex >= state.totalRounds - 1;

    const stamps = {
      bonne: { text: 'APPROUVÉ · +300', cls: 'vert' },
      partielle: { text: 'COMPROMIS · +100', cls: 'ambre' },
      mauvaise: { text: 'PIÈGE · 0 PT', cls: 'rouge' }
    };

    mainEl.innerHTML = `
      <div class="section-head">
        <div>
          <span class="kicker">${escapeHtml(sc.ticket || '')} · ${escapeHtml(sc.day)} / ${state.totalRounds} · Niveau : ${escapeHtml(sc.level)}</span>
          <h2>Conséquences · <span class="serif-italic">${escapeHtml(sc.theme)}</span></h2>
        </div>
        <button type="button" class="btn lg" id="btn-next-step">
          ${isLast ? 'Ouvrir le podium final →' : 'Voir le classement →'}
        </button>
      </div>

      <section class="decisions-grid">
        ${sc.decisions
          .map((d, idx) => {
            const st = stamps[d.type] || stamps.partielle;
            const count = dist.counts[idx] || 0;
            const pct = dist.percents[idx] || 0;
            return `
            <article class="sheet action-card ${escapeHtml(d.type)}">
              <div class="action-head">
                <span class="index-tab">${escapeHtml(d.letter)}</span>
                <span class="stamp-seal ${st.cls}">${st.text}</span>
              </div>
              <p class="action-text">${escapeHtml(d.texte)}</p>
              <div class="vote-meter">
                <div class="vote-meter-head">
                  <span>${count} vote${count > 1 ? 's' : ''}</span>
                  <span>${pct}%</span>
                </div>
                <div class="vote-meter-track">
                  <div class="vote-meter-fill" style="width:${pct}%"></div>
                </div>
              </div>
              ${effectChipsHtml(d.effects)}
              <p class="consequence-note">${escapeHtml(d.consequence)}</p>
            </article>`;
          })
          .join('')}
      </section>

      <div class="reveal-bottom">
        <section class="sheet telemetry-panel">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem">
            <span class="kicker">Télémétrie collective de la promo</span>
            ${
              dist.timeouts > 0
                ? `<span class="kicker" style="color:var(--vermilion)">${dist.timeouts} hors délai</span>`
                : ''
            }
          </div>
          ${collectiveTelemetryHtml(state.averages)}
        </section>

        <section class="editorial-note">
          <span class="kicker">Principe à retenir</span>
          <p>« ${escapeHtml(sc.takeaway)} »</p>
        </section>
      </div>
    `;

    document.getElementById('btn-next-step').onclick = () => {
      if (roomSocket) roomSocket.send('host:next', {});
    };
  }

  function renderLeaderboard(state) {
    stopTimerLoop();
    const topPlayers = state.players.slice(0, 8);

    const rowsHtml = topPlayers
      .map((p, idx) => {
        let deltaHtml = '';
        if (p.prevRank !== null && p.prevRank !== undefined) {
          const diff = p.prevRank - p.rank;
          if (diff > 0) deltaHtml = `<span class="rank-shift up">+${diff}</span>`;
          else if (diff < 0) deltaHtml = `<span class="rank-shift down">${diff}</span>`;
        }
        return `
          <div class="lb-row ${idx === 0 ? 'rank-1' : ''}" style="animation-delay:${idx * 0.035}s">
            <div class="lb-num">0${p.rank}</div>
            <div class="lb-who">
              ${I.roleBadge(p.avatar)}
              <div style="min-width:0">
                <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap">
                  <span class="lb-name">${escapeHtml(p.name)}</span>
                  ${deltaHtml}
                  ${p.streak >= 2 ? `<span class="tag ambre" style="font-size:0.68rem">SÉRIE ×${p.streak}</span>` : ''}
                </div>
                <span class="tag ${escapeHtml(p.status.color)}" style="font-size:0.68rem;margin-top:0.2rem">
                  ${escapeHtml(p.status.label)}
                </span>
              </div>
            </div>
            <div class="lb-bars">
              <div class="meter-block">
                <div class="meter-head"><span class="lbl">SAN</span><span class="val">${p.sante}</span></div>
                ${I.segmentedMeter(p.sante, santeClass(p.sante), 6)}
              </div>
              <div class="meter-block">
                <div class="meter-head"><span class="lbl">STR</span><span class="val">${p.stress}</span></div>
                ${I.segmentedMeter(p.stress, stressClass(p.stress), 6)}
              </div>
              <div class="meter-block">
                <div class="meter-head"><span class="lbl">SPR</span><span class="val">${p.livraison}</span></div>
                ${I.segmentedMeter(p.livraison, 'livraison', 6)}
              </div>
            </div>
            <div class="lb-pts">${p.score} <span class="kicker">PTS</span></div>
          </div>`;
      })
      .join('');

    mainEl.innerHTML = `
      <div class="section-head">
        <div>
          <span class="kicker">Point d’étape · Après ${escapeHtml(state.scenario.day)}</span>
          <h2>Classement <span class="serif-italic">Anti-Burn-out</span></h2>
        </div>
        <button type="button" class="btn lg" id="btn-next-round">
          Jour ${state.roundIndex + 2} / ${state.totalRounds} →
        </button>
      </div>

      <div class="lb-grid">
        <div class="lb-rows">${rowsHtml}</div>
        <aside class="sheet telemetry-panel sidebar-stack" style="padding:1.25rem">
          <span class="kicker">Bilan mi-sprint</span>
          <h3 style="margin-top:-0.25rem">État de la promo</h3>
          ${collectiveTelemetryHtml(state.averages)}
          <p class="text-muted" style="font-size:0.86rem;line-height:1.45;padding-top:0.5rem;border-top:1.5px dashed var(--rule)">
            Les ingénieurs qui maintiennent leur <strong>Santé ≥ 70 %</strong> gagnent un bonus d’équilibre à chaque bonne décision.
          </p>
        </aside>
      </div>
    `;

    document.getElementById('btn-next-round').onclick = () => {
      window.SoundFX.playStart();
      if (roomSocket) roomSocket.send('host:next', {});
    };
  }

  function renderPodium(state) {
    stopTimerLoop();
    const p1 = state.players[0];
    const p2 = state.players[1];
    const p3 = state.players[2];
    const rest = state.players.slice(3, 8);
    const healthyCount = state.players.filter((p) => p.sante >= 60).length;
    const healthyPct = state.players.length ? Math.round((healthyCount / state.players.length) * 100) : 0;

    function podiumSlot(player, cls, label) {
      if (!player) return '<div></div>';
      return `
        <div class="podium-slot ${cls}">
          ${I.roleBadge(player.avatar, cls === 'p1' ? 'xl' : 'lg')}
          <div class="podium-name">${escapeHtml(player.name)}</div>
          <div class="podium-pts">${player.score} PTS</div>
          <span class="tag ${escapeHtml(player.status.color)}" style="font-size:0.7rem">
            Santé ${player.sante}%
          </span>
          <div class="podium-pedestal">${label}</div>
        </div>
      `;
    }

    mainEl.innerHTML = `
      <div class="section-head">
        <div>
          <span class="kicker">Fin du Sprint · Bilan collectif</span>
          <h2>Podium & <span class="serif-italic">Résultats de la promo</span></h2>
        </div>
        <button type="button" class="btn paper" id="btn-play-again">
          ${I.icon('reset')} Rejouer avec la même salle
        </button>
      </div>

      <div class="podium-grid">
        <section class="sheet" style="padding:1.35rem 1.5rem">
          <div class="podium-stage">
            ${podiumSlot(p2, 'p2', '02')}
            ${podiumSlot(p1, 'p1', '01')}
            ${podiumSlot(p3, 'p3', '03')}
          </div>

          ${
            state.awards && state.awards.length
              ? `<div class="awards-row">
                  ${state.awards
                    .map(
                      (a) => `
                    <div class="award-tile">
                      <div class="a-head">${I.icon(a.icon)} <span>${escapeHtml(a.title)}</span></div>
                      <div class="a-who">${I.roleBadge(a.avatar, 'sm')} ${escapeHtml(a.playerName)}</div>
                      <div class="a-meta">${escapeHtml(a.detail)}</div>
                    </div>`
                    )
                    .join('')}
                </div>`
              : ''
          }

          ${
            rest.length
              ? `<div style="margin-top:0.95rem;display:flex;gap:0.45rem;flex-wrap:wrap">
                  ${rest
                    .map(
                      (p) =>
                        `<span class="tag">#${p.rank} ${escapeHtml(p.name)} · ${p.score} pts</span>`
                    )
                    .join('')}
                </div>`
              : ''
          }
        </section>

        <aside class="sheet sidebar-stack" style="padding:1.35rem 1.5rem;display:flex;flex-direction:column;gap:0.95rem">
          <div>
            <span class="kicker">Survie au sprint</span>
            <h3 style="font-size:1.5rem;margin-top:0.2rem">
              <span class="accent-emerald">${healthyPct} %</span> terminent en bonne santé
            </h3>
          </div>
          ${collectiveTelemetryHtml(state.averages)}

          <div style="padding-top:0.6rem;border-top:1.5px dashed var(--rule)">
            <span class="kicker" style="display:block;margin-bottom:0.55rem">Les 4 décisions qui protègent</span>
            <ul class="rules-list">
              ${(state.protectiveDecisions || [])
                .map(
                  (item, idx) => `
                  <li>
                    <span class="rule-num">${escapeHtml(item.num || '0' + (idx + 1))}</span>
                    <div><strong>${escapeHtml(item.title)}</strong>${escapeHtml(item.desc)}</div>
                  </li>`
                )
                .join('')}
            </ul>
          </div>

          <div class="closing-manifesto">
            « ${escapeHtml(state.closingQuote || '')} »
          </div>
        </aside>
      </div>
    `;

    document.getElementById('btn-play-again').onclick = () => {
      if (roomSocket) roomSocket.send('host:reset', {});
    };

    launchConfetti();
  }

  function launchConfetti() {
    if (confettiRunning) return;
    confettiRunning = true;
    const canvas = document.getElementById('confetti-canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    // Warm risograph ink paper ribbons
    const colors = ['#d63c24', '#137a56', '#1d4ed8', '#c6760c', '#151921'];
    const particles = Array.from({ length: 95 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * canvas.height * 0.55,
      vx: (Math.random() - 0.5) * 3.6,
      vy: 2.3 + Math.random() * 4.2,
      size: 7 + Math.random() * 7,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.15,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    const start = performance.now();
    function step(now) {
      const elapsed = now - start;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const alpha = elapsed > 3600 ? Math.max(0, 1 - (elapsed - 3600) / 1400) : 1;
      ctx.globalAlpha = alpha;

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.5);
        ctx.restore();
      }

      if (elapsed < 5000) {
        requestAnimationFrame(step);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        confettiRunning = false;
      }
    }
    requestAnimationFrame(step);
  }

  function handleState(state) {
    if (!state) return;
    serverClockOffset = state.serverNow - Date.now();
    const phaseChanged = state.phase !== lastRenderedPhase || state.roundIndex !== lastRenderedRound;
    currentState = state;
    updateTopbar(state);

    if (state.phase === 'question' && !phaseChanged) {
      updateQuestionProgress(state);
      return;
    }

    if (phaseChanged) {
      if (state.phase === 'reveal') window.SoundFX.playReveal();
      if (state.phase === 'podium') window.SoundFX.playPodium();
    }

    lastRenderedPhase = state.phase;
    lastRenderedRound = state.roundIndex;

    if (state.phase === 'lobby') renderLobby(state);
    else if (state.phase === 'question') renderQuestion(state);
    else if (state.phase === 'reveal') renderReveal(state);
    else if (state.phase === 'leaderboard') renderLeaderboard(state);
    else if (state.phase === 'podium') renderPodium(state);
  }

  // Topbar & Modals Controls
  document.getElementById('top-qr-trigger').onclick = () => qrModal.classList.add('open');
  document.getElementById('btn-close-qr').onclick = () => qrModal.classList.remove('open');
  qrModal.addEventListener('click', (e) => {
    if (e.target === qrModal) qrModal.classList.remove('open');
  });

  const urlInput = document.getElementById('custom-base-url');
  const lanSuggestionsEl = document.getElementById('lan-suggestions');

  document.getElementById('btn-url-config').onclick = () => {
    urlInput.value = customBaseUrl || getBaseJoinOrigin();
    lanSuggestionsEl.innerHTML = (serverMeta.lanAddresses || [])
      .map((item) => {
        const u = `${window.location.protocol}//${item.address}:${window.location.port || serverMeta.port}`;
        return `<button type="button" class="seg-opt mono" data-suggest-url="${escapeHtml(u)}">Wi-Fi : ${escapeHtml(
          item.address
        )}</button>`;
      })
      .join('');
    lanSuggestionsEl.querySelectorAll('[data-suggest-url]').forEach((b) => {
      b.onclick = () => {
        urlInput.value = b.dataset.suggestUrl;
      };
    });
    urlModal.classList.add('open');
  };

  document.getElementById('btn-cancel-url').onclick = () => urlModal.classList.remove('open');
  document.getElementById('btn-reset-url').onclick = () => {
    customBaseUrl = '';
    localStorage.removeItem('mab_custom_base_url');
    urlModal.classList.remove('open');
    if (currentState) {
      lastRenderedPhase = null;
      handleState(currentState);
    }
  };
  document.getElementById('btn-save-url').onclick = () => {
    const val = (urlInput.value || '').trim().replace(/\/+$/, '');
    if (val && /^https?:\/\//i.test(val)) {
      customBaseUrl = val;
      localStorage.setItem('mab_custom_base_url', customBaseUrl);
    }
    urlModal.classList.remove('open');
    if (currentState) {
      lastRenderedPhase = null;
      handleState(currentState);
    }
  };
  urlModal.addEventListener('click', (e) => {
    if (e.target === urlModal) urlModal.classList.remove('open');
  });

  const soundBtn = document.getElementById('btn-sound');
  soundBtn.onclick = () => {
    const muted = window.SoundFX.toggle();
    document.getElementById('ico-sound').innerHTML = I.icon(muted ? 'soundOff' : 'soundOn');
    document.getElementById('lbl-sound').textContent = muted ? 'Muet' : 'Son';
  };

  document.getElementById('btn-fullscreen').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
  };

  document.getElementById('btn-reset-room').onclick = () => {
    if (!currentState || currentState.phase === 'lobby') return;
    if (roomSocket) roomSocket.send('host:reset', {});
  };

  document.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.key === 'Escape') {
      qrModal.classList.remove('open');
      urlModal.classList.remove('open');
      return;
    }
    if (e.key === 'q' || e.key === 'Q') {
      qrModal.classList.toggle('open');
      return;
    }
    if (e.key === 'f' || e.key === 'F') {
      document.getElementById('btn-fullscreen').click();
      return;
    }
    if (e.key === 'm' || e.key === 'M') {
      soundBtn.click();
      return;
    }
    if (
      (e.key === ' ' || e.key === 'Enter') &&
      currentState &&
      !qrModal.classList.contains('open') &&
      !urlModal.classList.contains('open')
    ) {
      if (e.target.tagName === 'BUTTON') return;
      e.preventDefault();
      if (currentState.phase === 'lobby' && currentState.playerCount > 0) {
        window.SoundFX.playStart();
        if (roomSocket) roomSocket.send('host:start', {});
      } else if (currentState.phase === 'question') {
        if (roomSocket) roomSocket.send('host:reveal', {});
      } else if (currentState.phase === 'reveal' || currentState.phase === 'leaderboard') {
        if (roomSocket) roomSocket.send('host:next', {});
      }
    }
  });

  function connectHostSocket(code, token, allowFallbackCreate) {
    if (roomSocket) roomSocket.close();
    roomSocket = new window.RoomSocket({ room: code, role: 'host', token });

    roomSocket.on('host:state', handleState);

    roomSocket.on('host:playerJoined', ({ name, avatar } = {}) => {
      window.SoundFX.playJoin();
      spawnSticker(avatar ? avatar.id : 'fullstack', 'A REJOINT', name, avatar ? avatar.tone : 'cobalt');
    });

    roomSocket.on('host:reaction', ({ reaction, name } = {}) => {
      if (!reaction) return;
      spawnSticker(reaction.id, reaction.label.toUpperCase(), name, reaction.tone);
    });

    roomSocket.on('_connect_error', () => {
      if (allowFallbackCreate) {
        createNewRoom();
      }
    });
  }

  async function createNewRoom() {
    try {
      const resp = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'sprint5', timeLimit: 25 })
      });
      const res = await resp.json();
      if (res && res.ok) {
        roomCode = res.code;
        hostToken = res.hostToken;
        sessionStorage.setItem('mab_host_code', roomCode);
        sessionStorage.setItem('mab_host_token', hostToken);
        handleState(res.state);
        connectHostSocket(roomCode, hostToken, false);
      }
    } catch (err) {
      console.error('Failed to create room:', err);
    }
  }

  function initHostSession() {
    if (roomCode && hostToken) {
      connectHostSocket(roomCode, hostToken, true);
    } else {
      createNewRoom();
    }
  }

  fetch('/api/meta')
    .then((r) => r.json())
    .then((meta) => {
      serverMeta = meta;
      initHostSession();
    })
    .catch(() => {
      initHostSession();
    });
})();
