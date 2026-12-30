(function () {
  'use strict';

  const I = window.GameIcons;
  let roomSocket = null;
  const rootEl = document.getElementById('play-root');

  const params = new URLSearchParams(window.location.search);
  const urlCode = (params.get('code') || '').trim().toUpperCase().slice(0, 4);

  let avatars = [
    { id: 'fullstack', code: 'FS', label: 'Full-Stack', tone: 'cobalt' },
    { id: 'devops', code: 'SEC', label: 'DevSecOps', tone: 'emerald' },
    { id: 'data', code: 'IA', label: 'Data / IA', tone: 'plum' },
    { id: 'cloud', code: 'SRE', label: 'Cloud / SRE', tone: 'teal' },
    { id: 'frontend', code: 'UI', label: 'Front-End', tone: 'vermilion' },
    { id: 'backend', code: 'BE', label: 'Back-End', tone: 'ink' },
    { id: 'mobile', code: 'MOB', label: 'Mobile', tone: 'ochre' },
    { id: 'qa', code: 'QA', label: 'QA / Test', tone: 'terracotta' }
  ];

  let reactions = [
    { id: 'cafe', label: 'Pause café', tone: 'ochre' },
    { id: 'pret', label: 'Prêt !', tone: 'cobalt' },
    { id: 'zen', label: 'Mode zen', tone: 'emerald' },
    { id: 'debug', label: 'Debug', tone: 'ink' },
    { id: 'ship', label: 'Ship it', tone: 'teal' },
    { id: 'sueur', label: 'Sous pression', tone: 'vermilion' }
  ];

  let selectedAvatarId = localStorage.getItem('mab_avatar') || 'fullstack';
  let savedName = localStorage.getItem('mab_name') || '';
  let roomCode = urlCode || localStorage.getItem('mab_room_code') || '';
  let playerToken =
    urlCode && urlCode !== localStorage.getItem('mab_room_code')
      ? null
      : localStorage.getItem('mab_player_token') || null;

  let currentState = null;
  let serverClockOffset = 0;
  let timerRAF = null;
  let joinError = '';

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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

  function stopTimer() {
    if (timerRAF) {
      cancelAnimationFrame(timerRAF);
      timerRAF = null;
    }
  }

  function renderJoinForm() {
    stopTimer();
    rootEl.innerHTML = `
      <header style="padding:0.4rem 0 0.2rem;border-bottom:2px solid var(--ink);display:flex;align-items:baseline;justify-content:space-between">
        <div>
          <span class="kicker">Badge ingénieur</span>
          <h1 style="font-size:1.75rem;margin-top:0.15rem">
            Mission <span class="serif-italic accent-vermilion" style="font-size:1.15em">Anti-Burn-out</span>
          </h1>
        </div>
        <span class="brand-stamp">LIVE</span>
      </header>

      <form class="sheet" id="join-form" style="padding:1.25rem;display:flex;flex-direction:column;gap:0.95rem">
        ${joinError ? `<div class="error-banner">${escapeHtml(joinError)}</div>` : ''}

        <div>
          <label class="kicker" for="input-code" style="display:block;margin-bottom:0.35rem">
            Code de la salle (4 caractères)
          </label>
          <input
            type="text"
            id="input-code"
            class="input-field input-code"
            maxlength="4"
            value="${escapeHtml(roomCode)}"
            placeholder="K7M4"
            autocomplete="off"
            required
          >
        </div>

        <div>
          <label class="kicker" for="input-name" style="display:block;margin-bottom:0.35rem">
            Ton prénom ou pseudo
          </label>
          <input
            type="text"
            id="input-name"
            class="input-field"
            maxlength="18"
            value="${escapeHtml(savedName)}"
            placeholder="Ex : Yahya, Sara, Alex…"
            autocomplete="nickname"
            required
          >
        </div>

        <div>
          <span class="kicker" style="display:block;margin-bottom:0.45rem">Choisis ta spécialité IT</span>
          <div class="role-grid">
            ${avatars
              .map(
                (a) => `
              <button type="button" class="role-opt ${a.id === selectedAvatarId ? 'selected' : ''}" data-avatar="${escapeHtml(
                  a.id
                )}">
                ${I.roleBadge(a)}
                <span class="lbl">${escapeHtml(a.label)}</span>
              </button>`
              )
              .join('')}
          </div>
        </div>

        <button type="submit" class="btn lg full" id="btn-join-submit">
          Entrer dans le sprint →
        </button>
      </form>

      <p class="kicker" style="text-align:center;line-height:1.45">
        Reconnexion automatique en cas de veille ou de rafraîchissement
      </p>
    `;

    rootEl.querySelectorAll('[data-avatar]').forEach((btn) => {
      btn.onclick = () => {
        selectedAvatarId = btn.dataset.avatar;
        localStorage.setItem('mab_avatar', selectedAvatarId);
        rootEl.querySelectorAll('[data-avatar]').forEach((b) =>
          b.classList.toggle('selected', b.dataset.avatar === selectedAvatarId)
        );
      };
    });

    const codeInp = document.getElementById('input-code');
    const nameInp = document.getElementById('input-name');
    if (urlCode && !savedName) nameInp.focus();

    document.getElementById('join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = (codeInp.value || '').trim().toUpperCase();
      const name = (nameInp.value || '').trim();
      joinError = '';
      if (!code || code.length < 2) {
        joinError = 'Entre le code de la salle affiché sur l’écran principal.';
        renderJoinForm();
        return;
      }
      if (!name || name.length < 2) {
        joinError = 'Choisis un pseudo d’au moins 2 caractères.';
        renderJoinForm();
        return;
      }
      const btn = document.getElementById('btn-join-submit');
      btn.disabled = true;
      btn.textContent = 'Connexion…';

      const reuseToken = code === localStorage.getItem('mab_room_code') ? playerToken : null;
      connectAndJoin({ code, name, avatarId: selectedAvatarId, reuseToken, silent: false });
    });
  }

  function connectAndJoin({ code, name, avatarId, reuseToken, silent }) {
    if (roomSocket) roomSocket.close();
    let joined = false;

    roomSocket = new window.RoomSocket({ room: code, role: 'player' });

    roomSocket.on('_open', () => {
      const tokenToSend = joined ? playerToken : reuseToken;
      roomSocket.send(
        'player:join',
        { code, name: savedName || name, avatarId, playerToken: tokenToSend },
        (res) => {
          if (!res || !res.ok) {
            if (!joined) {
              if (roomSocket) roomSocket.close();
              roomSocket = null;
              if (silent) {
                playerToken = null;
                localStorage.removeItem('mab_player_token');
                renderJoinForm();
              } else {
                joinError = (res && res.error) || 'Impossible de rejoindre la salle.';
                renderJoinForm();
              }
            }
            return;
          }
          joined = true;
          roomCode = code;
          playerToken = res.playerToken;
          savedName = res.state.player.name;
          localStorage.setItem('mab_room_code', roomCode);
          localStorage.setItem('mab_player_token', playerToken);
          localStorage.setItem('mab_name', savedName);
          handlePlayerState(res.state);
        }
      );
    });

    roomSocket.on('_connect_error', () => {
      if (roomSocket) roomSocket.close();
      roomSocket = null;
      if (silent) {
        playerToken = null;
        localStorage.removeItem('mab_player_token');
        renderJoinForm();
      } else {
        joinError = 'Code de salle introuvable. Vérifie les 4 caractères affichés à l’écran.';
        renderJoinForm();
      }
    });

    roomSocket.on('player:state', handlePlayerState);

    roomSocket.on('player:kicked', ({ reason } = {}) => {
      if (roomSocket) roomSocket.close();
      roomSocket = null;
      playerToken = null;
      localStorage.removeItem('mab_player_token');
      joinError = reason || 'Tu as été retiré de la salle.';
      currentState = null;
      renderJoinForm();
    });
  }

  function hudHtml(state) {
    const p = state.player;
    const isBurnout = p.sante <= 15;
    return `
      <header class="sheet play-hud ${isBurnout ? 'burnout-hud' : ''}">
        <div class="play-hud-top">
          <div class="play-id">
            ${I.roleBadge(p.avatar, 'sm')}
            <span class="name">${escapeHtml(p.name)}</span>
            <span class="tag ${escapeHtml(p.status.color)}" style="font-size:0.66rem;padding:0.16em 0.5em">
              ${escapeHtml(p.status.short)}
            </span>
          </div>
          <div class="play-score-box">
            <span>${p.score} PTS</span>
            <span class="text-muted">#${p.rank}/${state.playerCount}</span>
          </div>
        </div>
        <div class="hud-meters">
          <div class="meter-block">
            <div class="meter-head"><span class="lbl">SANTÉ</span><span class="val">${p.sante}%</span></div>
            ${I.segmentedMeter(p.sante, santeClass(p.sante), 8)}
          </div>
          <div class="meter-block">
            <div class="meter-head"><span class="lbl">STRESS</span><span class="val">${p.stress}%</span></div>
            ${I.segmentedMeter(p.stress, stressClass(p.stress), 8)}
          </div>
          <div class="meter-block">
            <div class="meter-head"><span class="lbl">SPRINT</span><span class="val">${p.livraison}%</span></div>
            ${I.segmentedMeter(p.livraison, 'livraison', 8)}
          </div>
        </div>
      </header>
    `;
  }

  function stickerDeckHtml(promptText) {
    return `
      <div style="text-align:center;margin-top:auto;padding-top:0.35rem">
        <p class="kicker" style="margin-bottom:0.45rem">${escapeHtml(promptText)}</p>
        <div class="sticker-deck">
          ${reactions
            .map(
              (r) =>
                `<button type="button" class="sticker-btn tone-${escapeHtml(r.tone)}" data-react="${escapeHtml(r.id)}">
                  ${I.icon(r.id)} <span>${escapeHtml(r.label)}</span>
                </button>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function bindReactions() {
    rootEl.querySelectorAll('[data-react]').forEach((btn) => {
      btn.onclick = () => {
        window.SoundFX.playTap();
        if (roomSocket) roomSocket.send('player:react', { playerToken, reactionId: btn.dataset.react });
      };
    });
  }

  function renderPlayerLobby(state) {
    stopTimer();
    const p = state.player;
    rootEl.innerHTML = `
      ${hudHtml(state)}
      <section class="sheet play-body" style="padding:1.35rem;align-items:center;text-align:center;justify-content:center">
        <span class="tag vert">SALLE ${escapeHtml(state.code)} · CONNECTÉ</span>
        <div style="margin-top:0.35rem">${I.roleBadge(p.avatar, 'xl')}</div>
        <h2>Prêt, <span class="serif-italic accent-vermilion" style="font-size:1.18em">${escapeHtml(p.name)}</span></h2>
        <p class="text-muted" style="line-height:1.48;font-size:0.96rem">
          Regarde l’écran principal. À chaque journée du sprint, tu devras trancher face à une situation concrète d’ingénieur IT.
        </p>
        <div style="width:100%;padding:0.8rem 0.95rem;border-radius:9px;background:var(--paper);border:1.5px dashed var(--ink);text-align:left;font-size:0.86rem;line-height:1.42">
          <strong>Règle d’or :</strong> livre durablement en protégeant ta santé. Sacrifier sa santé ne rapporte jamais de points.
        </div>
        ${stickerDeckHtml('Envoie un sticker sur le grand écran')}
      </section>
    `;
    bindReactions();
  }

  function renderPlayerQuestion(state) {
    const sc = state.scenario;
    const ans = state.roundAnswer;
    const hasVoted = Boolean(ans && ans.choiceIndex >= 0);

    rootEl.innerHTML = `
      ${hudHtml(state)}
      <section class="play-body">
        <div class="sheet incident-slip" style="margin-bottom:0">
          <div class="incident-bar" style="padding:0.5rem 0.9rem;font-size:0.74rem">
            <span><span class="incident-ticket-id">${escapeHtml(sc.ticket || 'SPR')}</span> ${escapeHtml(sc.day)}/${state.totalRounds}</span>
            <span id="play-timer-text" class="mono">${state.questionEndsAt ? state.timeLimit + 's' : '∞'}</span>
          </div>
          <div style="padding:0.9rem 1rem">
            <div class="kicker" style="color:var(--vermilion);margin-bottom:0.35rem">${escapeHtml(sc.notif)}</div>
            <p style="font-size:1rem;line-height:1.4;font-weight:600">${sc.situation}</p>
          </div>
          <div class="timer-rail">
            <div class="timer-rail-fill" id="play-timer-bar" style="width:100%"></div>
          </div>
        </div>

        ${
          hasVoted
            ? `<div class="sheet" style="padding:1.35rem;text-align:center;display:flex;flex-direction:column;gap:0.7rem;align-items:center;flex:1;justify-content:center">
                <span class="stamp-seal vert">OPTION ${escapeHtml(sc.decisions[ans.choiceIndex].letter)} VERROUILLÉE</span>
                <h3>Décision enregistrée</h3>
                <p class="text-muted" style="font-size:0.92rem">
                  Regarde l’écran principal pour la révélation des conséquences…
                </p>
                ${stickerDeckHtml('Réagis en attendant')}
              </div>`
            : `<div class="choice-stack">
                ${sc.decisions
                  .map(
                    (d, idx) => `
                  <button type="button" class="choice-btn" data-choice="${idx}">
                    <span class="index-tab">${escapeHtml(d.letter)}</span>
                    <span>${escapeHtml(d.texte)}</span>
                  </button>`
                  )
                  .join('')}
              </div>`
        }
      </section>
    `;

    if (hasVoted) {
      bindReactions();
    } else {
      rootEl.querySelectorAll('[data-choice]').forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.choice);
          window.SoundFX.playTap();
          rootEl.querySelectorAll('[data-choice]').forEach((b) => (b.disabled = true));
          btn.classList.add('selected');
          if (roomSocket) {
            roomSocket.send('player:answer', { playerToken, choiceIndex: idx }, (res) => {
              if (res && res.state) {
                handlePlayerState(res.state);
              }
            });
          }
        };
      });
    }

    startPlayerTimer(state);
  }

  function startPlayerTimer(state) {
    stopTimer();
    if (!state.questionEndsAt || !state.timeLimit) return;
    const totalMs = state.timeLimit * 1000;
    const textEl = document.getElementById('play-timer-text');
    const barEl = document.getElementById('play-timer-bar');

    function frame() {
      if (!currentState || currentState.phase !== 'question' || !currentState.questionEndsAt) return;
      const nowServer = Date.now() + serverClockOffset;
      const remMs = Math.max(0, currentState.questionEndsAt - nowServer);
      const remSec = Math.ceil(remMs / 1000);
      const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));

      if (textEl) textEl.textContent = `${remSec}s`;
      if (barEl) {
        barEl.style.width = `${pct}%`;
        barEl.classList.toggle('warn', remSec <= 10 && remSec > 5);
        barEl.classList.toggle('urgent', remSec <= 5);
      }
      if (remMs > 0) timerRAF = requestAnimationFrame(frame);
    }

    timerRAF = requestAnimationFrame(frame);
  }

  function renderPlayerReveal(state) {
    stopTimer();
    const sc = state.scenario;
    const ans = state.roundAnswer || { type: 'timeout', points: 0, effects: { sante: -5, stress: 10, livraison: 0 } };
    const p = state.player;

    const verdicts = {
      bonne: { stamp: 'APPROUVÉ', title: 'Excellente décision', cls: 'bonne', seal: 'vert' },
      partielle: { stamp: 'COMPROMIS', title: 'Décision partielle', cls: 'partielle', seal: 'ambre' },
      mauvaise: { stamp: 'PIÈGE BURN-OUT', title: 'Risque d’épuisement', cls: 'mauvaise', seal: 'rouge' },
      timeout: { stamp: 'HORS DÉLAI', title: 'Temps écoulé', cls: 'timeout', seal: 'rouge' }
    };
    const v = verdicts[ans.type] || verdicts.timeout;

    const chosenDecision = ans.choiceIndex >= 0 ? sc.decisions[ans.choiceIndex] : null;
    const goodDecision = sc.decisions.find((d) => d.type === 'bonne');

    const s = formatDelta(ans.effects ? ans.effects.sante : 0, false);
    const st = formatDelta(ans.effects ? ans.effects.stress : 0, true);
    const l = formatDelta(ans.effects ? ans.effects.livraison : 0, false);

    const bd = ans.breakdown || {};
    const bonusChips = [];
    if (bd.base) bonusChips.push(`BASE +${bd.base}`);
    if (bd.speed) bonusChips.push(`RAPIDITÉ +${bd.speed}`);
    if (bd.streak) bonusChips.push(`SÉRIE +${bd.streak}`);
    if (bd.health) bonusChips.push(`ÉQUILIBRE +${bd.health}`);

    rootEl.innerHTML = `
      ${hudHtml(state)}
      <section class="play-body">
        ${
          p.sante <= 15
            ? `<div class="burnout-banner">
                ${I.icon('alert', 'ico-lg')}
                <span>ALERTE BURN-OUT (${p.sante}%) — Protège ta santé au prochain jour pour récupérer !</span>
              </div>`
            : ''
        }

        <div class="sheet verdict-sheet ${v.cls}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem">
            <span class="stamp-seal ${v.seal}">${v.stamp}</span>
            <span class="mono" style="font-size:1.3rem;font-weight:700;color:${
              ans.points > 0 ? 'var(--emerald)' : 'var(--vermilion)'
            }">+${ans.points || 0} PTS</span>
          </div>

          <h2 style="font-size:1.32rem">${v.title}</h2>

          ${
            bonusChips.length
              ? `<div class="delta-row">${bonusChips
                  .map((c) => `<span class="delta-chip good">${escapeHtml(c)}</span>`)
                  .join('')}</div>`
              : `<p class="text-muted" style="font-size:0.88rem">Sacrifier sa santé ne rapporte jamais de points.</p>`
          }

          <div class="delta-row">
            <span class="delta-chip ${s.cls}">SANTÉ ${s.text}</span>
            <span class="delta-chip ${st.cls}">STRESS ${st.text}</span>
            <span class="delta-chip ${l.cls}">SPRINT ${l.text}</span>
          </div>

          ${
            chosenDecision
              ? `<p class="consequence-note">
                  <strong style="color:var(--ink)">Ton choix (${escapeHtml(chosenDecision.letter)}) :</strong> ${escapeHtml(
                  chosenDecision.consequence
                )}
                </p>`
              : ''
          }

          ${
            ans.type !== 'bonne' && goodDecision
              ? `<p style="font-size:0.9rem;line-height:1.42;color:var(--emerald);font-weight:600">
                  Meilleure option (${escapeHtml(goodDecision.letter)}) : ${escapeHtml(goodDecision.texte)}
                </p>`
              : ''
          }
        </div>

        <div class="editorial-note" style="padding:0.95rem 1.1rem">
          <span class="kicker">À retenir</span>
          <p style="font-size:1.22rem">« ${escapeHtml(sc.takeaway)} »</p>
        </div>

        ${stickerDeckHtml('Envoie une réaction')}
      </section>
    `;
    bindReactions();
  }

  function renderPlayerLeaderboard(state) {
    stopTimer();
    const p = state.player;
    let deltaTag = '';
    if (p.prevRank !== null && p.prevRank !== undefined) {
      const diff = p.prevRank - p.rank;
      if (diff > 0) deltaTag = `<span class="tag vert">+${diff} place${diff > 1 ? 's' : ''}</span>`;
      else if (diff < 0) deltaTag = `<span class="tag rouge">${diff} place${Math.abs(diff) > 1 ? 's' : ''}</span>`;
    }

    rootEl.innerHTML = `
      ${hudHtml(state)}
      <section class="sheet play-body" style="padding:1.3rem;text-align:center;align-items:center;justify-content:center">
        <span class="kicker">Classement en direct</span>
        <div class="mono" style="font-size:2.9rem;font-weight:700;line-height:1">
          #${p.rank} <span style="font-size:1.1rem;color:var(--ink-muted)">/ ${state.playerCount}</span>
        </div>
        ${deltaTag}
        <p class="text-muted" style="font-size:0.92rem">
          <strong>${p.score} pts</strong> · ${p.goodCount} bonne${p.goodCount > 1 ? 's' : ''} décision${
      p.goodCount > 1 ? 's' : ''
    }
        </p>

        <div style="width:100%;display:flex;flex-direction:column;gap:0.45rem;margin-top:0.2rem">
          ${(state.top3 || [])
            .map(
              (t) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:0.55rem 0.8rem;border-radius:8px;background:${
              t.isSelf ? 'var(--ochre-bg)' : 'var(--paper)'
            };border:1.8px solid ${t.isSelf ? 'var(--ink)' : 'var(--rule)'};font-weight:700;font-size:0.92rem">
              <span style="display:flex;align-items:center;gap:0.45rem">
                <span class="mono">0${t.rank}</span>
                ${I.roleBadge(t.avatar, 'sm')}
                <span>${escapeHtml(t.name)}</span>
              </span>
              <span class="mono">${t.score} PTS</span>
            </div>`
            )
            .join('')}
        </div>

        <p class="kicker" style="margin-top:0.3rem">Prépare-toi pour le jour suivant…</p>
        ${stickerDeckHtml('Réagis au classement')}
      </section>
    `;
    bindReactions();
  }

  function renderPlayerPodium(state) {
    stopTimer();
    const p = state.player;
    const prof = state.finalProfile || {
      stamp: 'FIN DU SPRINT',
      icon: 'trophy',
      title: 'Bilan du Sprint',
      color: 'vert',
      summary: '',
      tips: []
    };

    rootEl.innerHTML = `
      ${hudHtml(state)}
      <section class="play-body">
        <article class="sheet scorecard">
          <div class="scorecard-top">
            <span>RAPPORT DE FIN DE SPRINT</span>
            <span>RANG #${p.rank} / ${state.playerCount}</span>
          </div>
          <div class="scorecard-body">
            <span class="stamp-seal ${escapeHtml(prof.color)}">${escapeHtml(prof.stamp)}</span>
            <h2 style="font-size:1.5rem;margin-top:0.2rem">${escapeHtml(prof.title)}</h2>
            <div class="mono" style="font-size:1.65rem;font-weight:700;color:var(--cobalt)">${p.score} POINTS</div>
            <p class="text-muted" style="font-size:0.92rem;line-height:1.45">${escapeHtml(prof.summary)}</p>
            <div style="display:flex;gap:0.4rem;flex-wrap:wrap;justify-content:center">
              <span class="tag vert">${p.goodCount} bonne${p.goodCount > 1 ? 's' : ''}</span>
              <span class="tag ambre">${p.partialCount} partielle${p.partialCount > 1 ? 's' : ''}</span>
              <span class="tag rouge">${p.badCount} piège${p.badCount > 1 ? 's' : ''}</span>
            </div>
            <div class="scorecard-tear"></div>
            <div style="width:100%;text-align:left">
              <span class="kicker" style="display:block;margin-bottom:0.5rem">Tes 3 repères personnalisés</span>
              <ul class="rules-list">
                ${(prof.tips || [])
                  .map(
                    (tip, idx) =>
                      `<li><span class="rule-num">0${idx + 1}</span><div>${escapeHtml(tip)}</div></li>`
                  )
                  .join('')}
              </ul>
            </div>
          </div>
        </article>

        ${stickerDeckHtml('Salue le podium')}
      </section>
    `;
    bindReactions();
  }

  function handlePlayerState(state) {
    if (!state) return;
    serverClockOffset = state.serverNow - Date.now();
    currentState = state;

    if (state.phase === 'lobby') renderPlayerLobby(state);
    else if (state.phase === 'question') renderPlayerQuestion(state);
    else if (state.phase === 'reveal') renderPlayerReveal(state);
    else if (state.phase === 'leaderboard') renderPlayerLeaderboard(state);
    else if (state.phase === 'podium') renderPlayerPodium(state);
  }

  fetch('/api/meta')
    .then((r) => r.json())
    .then((meta) => {
      if (meta.avatars) avatars = meta.avatars;
      if (meta.reactions) reactions = meta.reactions;
    })
    .catch(() => {})
    .finally(() => {
      if (roomCode && playerToken) {
        connectAndJoin({
          code: roomCode,
          name: savedName || 'Joueur',
          avatarId: selectedAvatarId,
          reuseToken: playerToken,
          silent: true
        });
      } else {
        renderJoinForm();
      }
    });
})();
