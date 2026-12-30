# Mission Anti-Burn-out — Sprint Survival

Jeu multijoueur interactif en temps réel conçu pour la présentation **« Prévenir le stress et le burn-out chez les ingénieurs IT »**.

Chaque participant joue individuellement sur son téléphone (QR code ou code à 4 caractères) et pilote **3 jauges en direct** :
- 💚 **Santé mentale** (départ 75 %)
- 🔥 **Niveau de stress** (départ 30 %)
- 🚀 **Avancement du Sprint** (départ 15 %)

> **Règle d’or** : Sacrifier sa santé ne rapporte jamais de points.

---

## Comment mettre le jeu EN LIGNE pour votre public

### Option 1 (Recommandée pour le jour J) : Déployer gratuitement en 1 clic sur Render.com
Vous obtenez une URL HTTPS permanente (ex. `https://mission-anti-burnout.onrender.com`) qui fonctionne sur **tous les téléphones (4G/5G et Wi-Fi universitaire)** sans garder votre PC allumé.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/yahyaegz/mission-anti-burnout)

1. Cliquez sur le bouton **Deploy to Render** ci-dessus (ou ouvrez `https://render.com/deploy?repo=https://github.com/yahyaegz/mission-anti-burnout`).
2. Connectez-vous à Render (gratuit avec GitHub) et cliquez sur **Apply** : Render détecte automatiquement `render.yaml` (`npm install` / `npm start`).
3. Patientez ~2 minutes puis ouvrez `https://<votre-app>.onrender.com/host`.
4. Le jour de la présentation, ouvrez `/host` 1 minute à l’avance pour réveiller le serveur gratuit. Le QR code pointera automatiquement vers votre URL publique !

*(Fonctionne aussi en 1 clic sur **Railway.app** ou **Fly.io** grâce au `Dockerfile` inclus.)*

---

### Option 2 : Lien public instantané depuis votre PC (sans compte)
Lancez d’abord le jeu localement (`Lancer-le-jeu.bat` ou `npm start`), puis dans un second terminal ouvrez un tunnel HTTPS gratuit vers le port `3000` :

```powershell
# Avec SSH (déjà intégré dans Windows, aucun compte requis) :
ssh -R 80:localhost:3000 nokey@localhost.run
```

Copiez l’URL `https://xxxx.lhr.life` affichée, puis sur l’écran Animateur cliquez sur **🔗 URL QR** → collez l’URL → **Appliquer**. Le QR code se met à jour instantanément !

---

### Option 3 : Mode local / Partage de connexion Wi-Fi (sans Internet)
1. Double-cliquez sur **`Lancer-le-jeu.bat`** (ou lancez `npm start`).
2. L’écran principal s’ouvre sur `http://localhost:3000/host`.
3. Le QR code utilise automatiquement votre IP locale (ex. `http://192.168.x.x:3000/play?code=XXXX`).
4. Si votre PC et les téléphones sont sur le même Wi-Fi / partage de connexion, les joueurs scannent et jouent immédiatement.

---

## Répéter seul avant la présentation
Dans le lobby de l’écran Animateur (`/host`), cliquez sur **🤖 Ajouter 6 bots de démo** (et éventuellement **📱 Ouvrir un joueur test ↗** dans un second onglet) pour tester l’ensemble du sprint, des jauges collectives et du podium !

## Raccourcis clavier (Écran Animateur)
- `Espace` ou `Entrée` : passer à l’étape suivante (Lancer → Révéler → Classement → Jour suivant)
- `Q` : agrandir le QR code en plein écran
- `F` : plein écran
- `M` : couper / activer les effets sonores
- `Échap` : fermer une fenêtre modale
