# Audio Synthèse (version Cloudflare)

Application qui enregistre ou reçoit un fichier audio, le transcrit et en fait une synthèse avec Gemini :
modèles de synthèse, classement par événement, historique sur l'appareil avec sauvegarde, export Word et PDF,
installation sur l'écran d'accueil.

**Cette version n'a pas de serveur** : tout se passe dans le navigateur de chaque personne, qui utilise sa
**propre clé Gemini** (gratuite sur Google AI Studio). La clé reste sur l'appareil et n'est envoyée qu'à Google.
Le site est « statique » : il peut être hébergé gratuitement (Cloudflare Pages) sans rien maintenir.

## Réglages Cloudflare Pages
- Branche de production : `main`
- Répertoire racine : `/` (laisser vide)
- Commande de compilation :
  `npx --yes pnpm@10 install --no-frozen-lockfile && npx --yes pnpm@10 --filter @workspace/audio-synthese run build`
- Répertoire de sortie : `artifacts/audio-synthese/dist/public`
- Variable d'environnement (facultative) : `NODE_VERSION` = `22`

## Dossiers
- `artifacts/audio-synthese/` : le site (React + Vite). Tout le code utile est dans `src/`.
- `artifacts/api-server/`, `lib/` : ancien serveur (Replit), conservé mais inutilisé ici.
- `pnpm-lock.yaml` : versions exactes des composants (ne pas supprimer).

## Changer de modèle Gemini
Sur l'écran de la clé : « Réglages avancés », champ « Modèle Gemini utilisé ».
La valeur par défaut se trouve dans `artifacts/audio-synthese/src/lib/gemini.ts` (`DEFAULT_MODEL`).

## Lancer en local
```
pnpm install
pnpm --filter @workspace/audio-synthese run dev
```
