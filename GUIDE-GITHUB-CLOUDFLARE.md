# Mettre l'application à l'abri : GitHub + Cloudflare

## 0. Avant tout (aujourd'hui, depuis votre téléphone)
1. Ouvrez l'application, puis « Analyses récentes » → **Sauvegarder** : gardez le fichier .json (Drive, e-mail…).
2. Pour chaque enregistrement encore « en attente » : bouton **télécharger** (flèche) pour garder l'audio.
3. Gardez le zip du projet complet fourni dans le chat (il contient tout le code).
Pourquoi : l'historique et les enregistrements sont stockés sur l'appareil, par adresse de site.
La nouvelle adresse (Cloudflare) démarrera vide : vous y restaurerez la sauvegarde.

## 1. GitHub (la « boîte » où le code est rangé)
1. Créez un compte sur github.com, puis **New repository** : nom `audio-synthese`, **Private**, ne cochez rien d'autre.
2. Envoyez les fichiers — au choix :
   - **Avec un ordinateur (le plus simple)** : décompressez le zip, ouvrez le dépôt sur GitHub, **Add file → Upload files**,
     glissez le CONTENU du dossier `audio-synthese` (pas le dossier lui-même). GitHub accepte 100 fichiers par envoi :
     faites 3 envois (par exemple : d'abord `artifacts`, puis `lib` et `scripts`, puis les fichiers restants), en
     cliquant **Commit changes** à chaque fois.
   - **Sans ordinateur** : voir « Depuis Replit » plus bas.
3. Les fichiers cachés (dont le nom commence par un point) ne sont pas toujours envoyés. Ce n'est pas grave :
   les réglages utiles sont aussi dans `pnpm-workspace.yaml`. Si GitHub ne montre pas `.node-version`, créez-le :
   **Add file → Create new file**, nom `.node-version`, contenu `22`.

### Depuis Replit (sans ordinateur)
Tant que votre projet Replit existe : onglet **Git** (ou Tools → Git) → **Connect to GitHub** → choisissez le dépôt → **Commit & push**.
Cela envoie la version actuelle (avec serveur). Pour la version Cloudflare, remplacez d'abord les fichiers listés dans
`FICHIERS-A-REMPLACER.txt` (zip Cloudflare), puis poussez.

## 2. Cloudflare Pages (l'hébergement gratuit)
1. Créez un compte sur cloudflare.com → **Workers & Pages → Create → Pages → Connect to Git** → autorisez GitHub et choisissez `audio-synthese`.
2. Réglages :
   - Production branch : `main`
   - Framework preset : None
   - Build command :
     `npx --yes pnpm@10 install --no-frozen-lockfile && npx --yes pnpm@10 --filter @workspace/audio-synthese run build`
   - Build output directory : `artifacts/audio-synthese/dist/public`
   - Variable : `NODE_VERSION` = `22`
3. **Save and Deploy**. Au bout de quelques minutes vous obtenez une adresse en `.pages.dev`.
4. Si la compilation échoue : copiez les dernières lignes du « Build log » dans le chat, je corrige.

## 3. Ensuite
- Ouvrez l'adresse `.pages.dev` : l'application demande votre clé Gemini (aistudio.google.com/apikey).
- « Analyses récentes » → **Restaurer** : choisissez votre fichier .json.
- Réinstallez l'application sur l'écran d'accueil depuis cette adresse (menu ⋮ → Installer l'application).
- Pour partager : donnez l'adresse `.pages.dev`. Chaque personne saisit sa propre clé Gemini.
- Chaque modification poussée sur GitHub met le site à jour automatiquement.
