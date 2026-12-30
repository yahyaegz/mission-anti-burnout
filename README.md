# Mission Anti-Burn-out — Sprint Survival

Jeu multijoueur interactif en temps réel conçu pour la présentation **« Prévenir le stress et le burn-out chez les ingénieurs IT »**.

Chaque participant joue individuellement sur son téléphone (QR code ou code à 4 caractères) et pilote **3 jauges en direct** :
- 💚 **Santé mentale** (départ 75 %)
- 🔥 **Niveau de stress** (départ 30 %)
- 🚀 **Avancement du Sprint** (départ 15 %)

> **Règle d’or** : Sacrifier sa santé ne rapporte jamais de points.

---

## Lien en ligne (Cloudflare Workers + Durable Objects)

Le jeu est hébergé gratuitement et de façon permanente sur Cloudflare Workers :
- **Accueil** : https://mission-anti-burnout.yahyaegz.workers.dev
- **Écran Animateur (grand écran)** : https://mission-anti-burnout.yahyaegz.workers.dev/host
- **Écran Joueur (téléphone)** : https://mission-anti-burnout.yahyaegz.workers.dev/play

Pour redéployer après une modification locale :
```powershell
cf auth login
cf deploy
```

---

## Autres modes de lancement

### Option 1 : Mode local / Partage de connexion Wi-Fi (sans Internet)
1. Double-cliquez sur **`Lancer-le-jeu.bat`** (ou lancez `npm start`).
2. L’écran principal s’ouvre sur `http://localhost:3000/host`.
3. Le QR code utilise automatiquement votre IP locale (ex. `http://192.168.x.x:3000/play?code=XXXX`).
4. Si votre PC et les téléphones sont sur le même Wi-Fi / partage de connexion, les joueurs scannent et jouent immédiatement.

---

## Déroulement pendant la présentation
1. Ouvrez `/host` en plein écran (`F`) sur le vidéoprojecteur.
2. Les participants scannent le QR code (ou saisissent le code à 4 caractères sur `/play`).
3. **Sans chrono** : prenez le temps de lire chaque scénario et les 3 options à voix haute ; le compteur `X/Y` passe au vert dès que tout le monde a voté, puis cliquez sur **Révéler les conséquences →** (ou appuyez sur `Espace` / `Entrée`).

## Raccourcis clavier (Écran Animateur)
- `Espace` ou `Entrée` : passer à l’étape suivante (Lancer → Révéler → Classement → Jour suivant)
- `Q` : agrandir le QR code en plein écran
- `F` : plein écran
- `M` : couper / activer les effets sonores
- `Échap` : fermer une fenêtre modale
