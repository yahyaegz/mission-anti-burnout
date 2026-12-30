/* Handcrafted architectural SVG icon & telemetry primitives — zero emojis */
(function () {
  'use strict';

  const ROLE_ICONS = {
    fullstack:
      '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/><path d="M9.5 8.5 7.5 10l2 1.5M14.5 8.5l2 1.5-2 1.5"/>',
    devops:
      '<path d="M12 3 5 6v5.5c0 4.6 3 8.1 7 9.5 4-1.4 7-4.9 7-9.5V6l-7-3Z"/><path d="m9.5 12 1.7 1.7 3.5-3.7"/>',
    data:
      '<circle cx="6" cy="12" r="2.2"/><circle cx="18" cy="7" r="2.2"/><circle cx="18" cy="17" r="2.2"/><circle cx="12" cy="12" r="2"/><path d="M8.1 11.4 10.1 11.8M13.8 11 16.1 8.4M13.8 13l2.3 2.6"/>',
    cloud:
      '<path d="M7 18h10.5a3.5 3.5 0 0 0 .6-6.9A5 5 0 0 0 8.5 9.2 3.8 3.8 0 0 0 7 18Z"/><path d="M9 14h6"/>',
    frontend:
      '<path d="M4 19 19 4"/><path d="m14 4 6 6"/><rect x="4" y="4" width="6" height="6" rx="1"/><circle cx="17" cy="17" r="3"/>',
    backend:
      '<rect x="4" y="4" width="16" height="5" rx="1"/><rect x="4" y="10.5" width="16" height="5" rx="1"/><path d="M7 6.5h.01M7 13h.01M10 19h4M12 15.5V19"/>',
    mobile:
      '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M10.5 5.5h3M11.5 18.5h1"/>',
    qa:
      '<path d="M9 3h6M10 3v5.5L5.2 17a2.5 2.5 0 0 0 2.2 3.7h9.2a2.5 2.5 0 0 0 2.2-3.7L14 8.5V3"/><path d="M7.5 14.5h9"/>'
  };

  const UI_ICONS = {
    sante: '<path d="M3 12h4l2.2-5 3.6 10 2.2-5H21"/>',
    stress: '<path d="M13 2 4.5 13.5H11L9.5 22 19.5 10H13l0-8Z"/>',
    livraison: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"/><path d="M12 12 4 7.5M12 12l8-4.5M12 12v9"/>',
    trophy: '<path d="M8 21h8M12 17v4M6 4h12v4a6 6 0 0 1-12 0V4Z"/><path d="M6 6H3v2a3 3 0 0 0 3 3M18 6h3v2a3 3 0 0 1-3 3"/>',
    zen: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4v2M12 18v2M4 12h2M18 12h2"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
    scale: '<path d="M12 4v16M5 20h14M6 8h12M6 8l-2.5 5h5L6 8Zm12 0-2.5 5h5L18 8Z"/>',
    alert: '<path d="M12 3 2.5 19.5h19L12 3Z"/><path d="M12 9.5v4.5M12 16.8h.01"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v4.5l3 2"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM18 18h3v3h-3z"/>',
    soundOn: '<path d="M4 9.5v5h4l5 4V5.5l-5 4H4Z"/><path d="M16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',
    soundOff: '<path d="M4 9.5v5h4l5 4V5.5l-5 4H4Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
    fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    reset: '<path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.7"/><path d="M4 4v4.7h4.7"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l2.1-2.1a4.5 4.5 0 0 0-6.4-6.4L10.8 6.8"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0L5.5 12.1a4.5 4.5 0 1 0 6.4 6.4l1.2-1.2"/>',
    bot: '<rect x="5" y="7" width="14" height="11" rx="2"/><path d="M12 3v4M9 12h.01M15 12h.01M9 15.5h6"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.8-3 2.8-4.5 5.5-4.5s4.7 1.5 5.5 4.5"/><circle cx="16.5" cy="8.5" r="2.2"/><path d="M16.8 14.5c1.8.4 3.1 1.6 3.7 4.5"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/>',
    cafe: '<path d="M4 9h11v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V9Z"/><path d="M15 10h2.5a2 2 0 0 1 0 4H15M7 5c0-1 .8-1.5.8-2.5M11 5c0-1 .8-1.5.8-2.5"/>',
    pret: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    debug: '<circle cx="12" cy="13" r="4.5"/><path d="M12 5v3.5M4 13h3.5M16.5 13H20M6 8l2.5 2M18 8l-2.5 2M6 18l2.5-2M18 18l-2.5-2"/>',
    ship: '<path d="M4 16 12 4l8 12-8 4-8-4Z"/><path d="M12 4v16"/>',
    sueur: '<path d="M12 3.5C9.5 7.5 7 10.2 7 13.5a5 5 0 0 0 10 0c0-3.3-2.5-6-5-10Z"/>'
  };

  function svg(paths, cls) {
    return `<svg class="ico ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  }

  function icon(name, cls) {
    return svg(UI_ICONS[name] || ROLE_ICONS[name] || '', cls);
  }

  function roleBadge(avatar, size) {
    const a = avatar || { id: 'fullstack', code: 'FS', tone: 'cobalt' };
    const sz = size ? ` badge-${size}` : '';
    const inner = ROLE_ICONS[a.id] || ROLE_ICONS.fullstack;
    return `<span class="role-medallion tone-${a.tone || 'cobalt'}${sz}" aria-hidden="true">${svg(inner)}</span>`;
  }

  /* Segmented Braun-inspired 10-block hardware meter */
  function segmentedMeter(percent, toneClass, segments) {
    const total = segments || 10;
    const filled = Math.round((Math.max(0, Math.min(100, percent)) / 100) * total);
    let cells = '';
    for (let i = 0; i < total; i++) {
      cells += `<i class="seg-cell ${i < filled ? 'on ' + toneClass : ''}"></i>`;
    }
    return `<div class="seg-meter" style="--segs:${total}">${cells}</div>`;
  }

  /* Dynamic ECG / Stress tension oscilloscope waveform */
  function stressWave(stress) {
    const s = Math.max(5, Math.min(100, Number(stress) || 25));
    const amp = s >= 75 ? 11 : s >= 45 ? 7 : 3.5;
    const tone = s >= 75 ? 'rouge' : s >= 45 ? 'ambre' : 'vert';
    const d =
      s >= 75
        ? `M0 14 L14 14 L19 ${14 - amp} L24 ${14 + amp} L29 ${14 - amp * 0.9} L34 ${14 + amp * 0.7} L40 14 L56 14 L61 ${14 - amp} L66 ${14 + amp} L71 ${14 - amp * 0.8} L77 14 L100 14`
        : `M0 14 L22 14 L28 ${14 - amp} L34 ${14 + amp * 0.6} L40 14 L68 14 L74 ${14 - amp * 0.85} L80 ${14 + amp * 0.5} L86 14 L100 14`;
    return `<svg class="ecg-wave ecg-${tone}" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
  }

  window.GameIcons = {
    icon,
    roleBadge,
    segmentedMeter,
    stressWave
  };
})();
