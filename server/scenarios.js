'use strict';

const AVATARS = [
  { id: 'fullstack', code: 'FS', label: 'Full-Stack', tone: 'cobalt' },
  { id: 'devops', code: 'SEC', label: 'DevSecOps', tone: 'emerald' },
  { id: 'data', code: 'IA', label: 'Data / IA', tone: 'plum' },
  { id: 'cloud', code: 'SRE', label: 'Cloud / SRE', tone: 'teal' },
  { id: 'frontend', code: 'UI', label: 'Front-End', tone: 'vermilion' },
  { id: 'backend', code: 'BE', label: 'Back-End', tone: 'ink' },
  { id: 'mobile', code: 'MOB', label: 'Mobile', tone: 'ochre' },
  { id: 'qa', code: 'QA', label: 'QA / Test', tone: 'terracotta' }
];

const REACTIONS = [
  { id: 'cafe', label: 'Pause café', tone: 'ochre' },
  { id: 'pret', label: 'Prêt !', tone: 'cobalt' },
  { id: 'zen', label: 'Mode zen', tone: 'emerald' },
  { id: 'debug', label: 'Debug', tone: 'ink' },
  { id: 'ship', label: 'Ship it', tone: 'teal' },
  { id: 'sueur', label: 'Sous pression', tone: 'vermilion' }
];

const SCENARIOS = [
  {
    id: 'surcharge',
    ticket: 'SPR-101',
    classic: true,
    day: 'Jour 1',
    dayShort: 'LUN',
    timeTag: 'Lundi · 09 h 30',
    channel: '#sprint-planning',
    notif: '3 tickets marqués P0 assignés simultanément',
    theme: 'Surcharge de travail',
    level: 'Équipe & Entreprise',
    situation:
      'Tu commences la semaine et tu reçois <b>trois tâches urgentes</b> de trois responsables différents, chacune présentée comme « prioritaire » pour aujourd’hui.',
    takeaway:
      'Clarifier les priorités et rendre la charge visible protège autant la qualité que la santé.',
    decisions: [
      {
        letter: 'A',
        type: 'partielle',
        texte: 'Tout accepter, classer les tâches par ordre d’arrivée et avancer au mieux.',
        consequence:
          'L’organisation aide, mais sans arbitrage collectif, la surcharge demeure et les délais irréalistes s’accumulent.',
        effects: { sante: -10, stress: 15, livraison: 10 }
      },
      {
        letter: 'B',
        type: 'mauvaise',
        texte: 'Tout faire en heures supplémentaires, sans rien dire, pour ne décevoir personne.',
        consequence:
          'Le silence masque le problème : épuisement progressif et aucune correction de l’organisation du travail.',
        effects: { sante: -25, stress: 30, livraison: 5 }
      },
      {
        letter: 'C',
        type: 'bonne',
        texte:
          'Réunir les responsables, clarifier les priorités, annoncer ta capacité réelle et reporter ce qui peut l’être.',
        consequence:
          'Les priorités deviennent explicites, la charge redevient tenable et la confiance s’installe.',
        effects: { sante: 10, stress: -10, livraison: 20 }
      }
    ]
  },
  {
    id: 'interruptions',
    ticket: 'SPR-204',
    classic: false,
    day: 'Jour 2',
    dayShort: 'MAR',
    timeTag: 'Mardi · 14 h 15',
    channel: '#dev-alertes',
    notif: '14 pings non lus · 2 réunions ajoutées',
    theme: 'Interruptions fréquentes',
    level: 'Individu & Équipe',
    situation:
      'Tu dois résoudre un bug complexe, mais les <b>messages s’enchaînent</b>, deux réunions non préparées s’ajoutent et un collègue te sollicite toutes les 10 minutes.',
    takeaway:
      'Protéger des plages de concentration et cadrer les réunions préserve ton énergie mentale.',
    decisions: [
      {
        letter: 'A',
        type: 'bonne',
        texte:
          'Activer un créneau « Ne pas déranger », demander un ordre du jour pour les réunions et proposer un point groupé à ton collègue.',
        consequence:
          'La concentration est préservée, les réunions redeviennent utiles et l’entraide reste fluide sans saturer ton attention.',
        effects: { sante: 10, stress: -10, livraison: 20 }
      },
      {
        letter: 'B',
        type: 'mauvaise',
        texte:
          'Répondre à la seconde à chaque message, assister à tout et coder entre deux appels jusqu’à 21 h.',
        consequence:
          'La fragmentation mentale multiplie les erreurs : la fatigue grimpe en flèche et le bug reste non résolu.',
        effects: { sante: -25, stress: 25, livraison: -5 }
      },
      {
        letter: 'C',
        type: 'partielle',
        texte: 'Mettre ton casque et couper tout contact toute la journée sans prévenir l’équipe.',
        consequence:
          'Tu protèges ton code à court terme, mais le manque de communication bloque tes collègues et crée des tensions.',
        effects: { sante: -5, stress: 10, livraison: 10 }
      }
    ]
  },
  {
    id: 'deconnexion',
    ticket: 'SPR-309',
    classic: true,
    day: 'Jour 3',
    dayShort: 'MER',
    timeTag: 'Mercredi · 21 h 40',
    channel: '@manager · Hors horaires',
    notif: 'Message pro entrant · 21 h 40',
    theme: 'Déconnexion impossible',
    level: 'Individu & Équipe',
    situation:
      'Tu reçois des <b>messages professionnels tous les soirs et le week-end</b>, en dehors de toute astreinte officielle.',
    takeaway:
      'Sans droit à la déconnexion ni cadre d’astreinte clair, le cerveau ne récupère jamais.',
    decisions: [
      {
        letter: 'A',
        type: 'mauvaise',
        texte: 'Répondre immédiatement, à toute heure, pour montrer ton implication sur le projet.',
        consequence:
          'L’esprit reste en alerte constante : la disponibilité permanente est un facteur majeur d’épuisement professionnel.',
        effects: { sante: -25, stress: 30, livraison: 0 }
      },
      {
        letter: 'B',
        type: 'bonne',
        texte:
          'Couper les notifications hors horaires, définir un cadre d’astreinte clair et en parler en équipe.',
        consequence:
          'La frontière entre travail et vie personnelle est restaurée, et les vraies urgences disposent d’un canal défini.',
        effects: { sante: 15, stress: -15, livraison: 15 }
      },
      {
        letter: 'C',
        type: 'partielle',
        texte: 'Lire les messages le soir pour « te rassurer », mais ne répondre que le lendemain matin.',
        consequence:
          'Un progrès, mais l’esprit reste mobilisé par le travail : la déconnexion n’est que partielle.',
        effects: { sante: -10, stress: 15, livraison: 5 }
      }
    ]
  },
  {
    id: 'signaux',
    ticket: 'SPR-412',
    classic: true,
    day: 'Jour 4',
    dayShort: 'JEU',
    timeTag: 'Jeudi · 11 h 00',
    channel: 'Bilan personnel · Semaine 3',
    notif: 'Fatigue persistante · Erreurs en hausse',
    theme: 'Fatigue et perte de motivation',
    level: 'Individu & Entreprise',
    situation:
      'Depuis plusieurs semaines, <b>tu dors mal</b>, tu commets des erreurs inhabituelles dans ton code et tu n’as plus envie de travailler.',
    takeaway:
      'Repérer l’accumulation des signaux et demander de l’aide tôt évite la spirale du burn-out.',
    decisions: [
      {
        letter: 'A',
        type: 'bonne',
        texte:
          'En parler au manager et au médecin du travail, alléger temporairement la charge et organiser du repos.',
        consequence:
          'Une prise en charge précoce évite l’aggravation et permet un retour durable à l’équilibre.',
        effects: { sante: 20, stress: -20, livraison: 15 }
      },
      {
        letter: 'B',
        type: 'mauvaise',
        texte: 'Ignorer les signaux et augmenter tes heures pour « rattraper » le retard.',
        consequence:
          'C’est la spirale du burn-out : plus d’heures, plus d’erreurs, cynisme croissant et perte d’efficacité.',
        effects: { sante: -30, stress: 30, livraison: -10 }
      },
      {
        letter: 'C',
        type: 'partielle',
        texte: 'Prendre un week-end de repos avec beaucoup de café la semaine suivante, sans en parler.',
        consequence:
          'Le repos ponctuel soulage brièvement, mais sans traiter la cause, les symptômes reviennent vite.',
        effects: { sante: -15, stress: 20, livraison: 0 }
      }
    ]
  },
  {
    id: 'delai-urgent',
    ticket: 'INC-500',
    classic: true,
    day: 'Jour 5',
    dayShort: 'VEN',
    timeTag: 'Vendredi · 17 h 40',
    channel: '#incident-prod',
    notif: 'LIVRAISON DEMAIN · Anomalies bloquantes',
    theme: 'Délai urgent & mise en production',
    level: 'Individu, Équipe & Entreprise',
    situation:
      'Le projet doit être livré <b>demain matin</b> et plusieurs anomalies critiques bloquent encore. Le client attend une démonstration.',
    takeaway:
      'Alerter tôt, prioriser et répartir la charge transforme une crise isolée en réussite collective.',
    decisions: [
      {
        letter: 'A',
        type: 'mauvaise',
        texte: 'Travailler toute la nuit, seul et sans pause, jusqu’à ce que tout soit corrigé.',
        consequence:
          'La fatigue dégrade la concentration : plus d’erreurs, un risque réel pour la santé et une qualité qui s’effondre au moment critique.',
        effects: { sante: -30, stress: 30, livraison: -10 }
      },
      {
        letter: 'B',
        type: 'partielle',
        texte: 'Terminer seul en sautant le repas, puis dormir quelques heures avant la livraison.',
        consequence:
          'Mieux qu’une nuit blanche, mais la charge reste portée par une seule personne et le signal d’alerte n’est pas remonté.',
        effects: { sante: -15, stress: 15, livraison: 10 }
      },
      {
        letter: 'C',
        type: 'bonne',
        texte:
          'Alerter le manager, prioriser les anomalies critiques, répartir le travail et négocier le périmètre de la livraison.',
        consequence:
          'L’équipe livre l’essentiel de façon fiable, en protégeant le sommeil et la qualité : le problème devient collectif.',
        effects: { sante: 15, stress: -15, livraison: 25 }
      }
    ]
  }
];

const PROTECTIVE_DECISIONS = [
  {
    num: '01',
    title: 'Alerter tôt',
    desc: 'Prioriser et partager la charge plutôt que tout absorber en silence.'
  },
  {
    num: '02',
    title: 'Clarifier les priorités',
    desc: 'Demander un arbitrage clair quand les demandes se contredisent.'
  },
  {
    num: '03',
    title: 'Poser un cadre de déconnexion',
    desc: 'Couper les notifications hors horaires et définir de vraies astreintes.'
  },
  {
    num: '04',
    title: 'Demander de l’aide',
    desc: 'Agir dès les premiers signes de fatigue : équipe, manager, médecin du travail.'
  }
];

const CLOSING_QUOTE =
  'La réussite d’un projet ne doit jamais se faire au détriment de la santé de ses développeurs.';

const DEMO_BOT_PROFILES = [
  { name: 'Camille', avatarId: 'fullstack', style: 'balanced' },
  { name: 'Yassine', avatarId: 'devops', style: 'balanced' },
  { name: 'Léa', avatarId: 'data', style: 'mixed' },
  { name: 'Mehdi', avatarId: 'cloud', style: 'mixed' },
  { name: 'Inès', avatarId: 'frontend', style: 'cautious' },
  { name: 'Thomas', avatarId: 'backend', style: 'overworker' }
];

function getScenariosForMode(mode) {
  if (mode === 'classic4') {
    const classicOrder = ['delai-urgent', 'surcharge', 'deconnexion', 'signaux'];
    return classicOrder.map((id, idx) => {
      const base = SCENARIOS.find((s) => s.id === id);
      return { ...base, day: `Scénario ${idx + 1}`, dayShort: `S0${idx + 1}` };
    });
  }
  return SCENARIOS.map((s, idx) => ({ ...s, day: `Jour ${idx + 1}` }));
}

function getHealthStatus(sante, stress) {
  if (sante <= 15) {
    return { id: 'burnout', label: 'Alerte Burn-out', short: 'Burn-out', color: 'rouge' };
  }
  if (sante <= 40 || stress >= 75) {
    return { id: 'surchauffe', label: 'En surchauffe', short: 'Surchauffe', color: 'rouge' };
  }
  if (sante <= 65 || stress >= 50) {
    return { id: 'tension', label: 'Sous tension', short: 'Tension', color: 'ambre' };
  }
  return { id: 'equilibre', label: 'Équilibré', short: 'Équilibré', color: 'vert' };
}

function getFinalProfile(player) {
  if (player.sante >= 75 && player.stress <= 35) {
    return {
      stamp: 'CERTIFIÉ ÉQUILIBRÉ',
      icon: 'trophy',
      title: 'Architecte de l’Équilibre',
      color: 'vert',
      summary:
        'Tu as livré le sprint en protégeant ta santé, tes limites et ton équipe. Un modèle de prévention durable.',
      tips: [
        'Partage ces réflexes collectifs dans tes futurs projets et stages.',
        'Reste attentif aux signaux faibles chez tes collègues.',
        'La prévention se construit toujours à trois niveaux : individu, équipe, entreprise.'
      ]
    };
  }
  if (player.sante >= 45) {
    return {
      stamp: 'VIGILANCE REQUISE',
      icon: 'scale',
      title: 'Équilibriste sous pression',
      color: 'ambre',
      summary:
        'Tu as tenu jusqu’à la fin du sprint, mais certains compromis ont fait monter la pression. Attention à l’accumulation.',
      tips: [
        'Évite les solutions tampon (café, lire ses messages le soir) qui ne traitent pas la cause.',
        'Demande un arbitrage clair dès qu’une surcharge apparaît.',
        'Préserve de vraies coupures : sans récupération, le stress devient chronique.'
      ]
    };
  }
  return {
    stamp: 'ALERTE BURN-OUT',
    icon: 'alert',
    title: 'Zone rouge — Risque d’épuisement',
    color: 'rouge',
    summary:
      'Tu as sacrifié ton énergie pour absorber la pression seul. La fatigue dégrade la qualité et met la santé en danger.',
    tips: [
      'Sacrifier son sommeil ou travailler en silence n’est jamais une stratégie durable.',
      'Alerte tôt : équipe, manager et médecin du travail sont là pour éviter l’épuisement.',
      'Un bon ingénieur travaille efficacement sans sacrifier sa santé.'
    ]
  };
}

module.exports = {
  AVATARS,
  REACTIONS,
  SCENARIOS,
  PROTECTIVE_DECISIONS,
  CLOSING_QUOTE,
  DEMO_BOT_PROFILES,
  getScenariosForMode,
  getHealthStatus,
  getFinalProfile
};
