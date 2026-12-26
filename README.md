# Ludo 3D

Jeu de Ludo 3D multijoueur, en français, avec plateau en bois verni, pions en résine, dé animé, sons synthétisés et progression persistante. Trois modes : **en ligne** (salons privés à 2–4 joueurs), **local** (2–4 joueurs sur un appareil) et **contre l'ordinateur** (1 humain + 1 à 3 bots, facile / moyen / difficile). Chaque partie ou salon se joue en **Ludo classique** ou en **Règles africaines** (deux dés, capture partout, recul, couloirs adverses), au choix à la création.

Aucun bouton factice, aucune donnée simulée : le serveur tire le dé, valide chaque coup, calcule les récompenses et limite les requêtes.

- **Jouer en ligne** : <https://ludo-3d-theta.vercel.app>
- **Dépôt GitHub** : <https://github.com/ezeckiel004/ludo-3d>

---

## Sommaire

- [Fonctionnalités](#fonctionnalités)
- [Règles du jeu](#règles-du-jeu)
- [Stack technique](#stack-technique)
- [Architecture](#architecture)
- [Installation locale](#installation-locale)
- [Variables d'environnement](#variables-denvironnement)
- [Base de données Neon](#base-de-données-neon)
- [Scripts](#scripts)
- [Tests](#tests)
- [Déploiement Vercel](#déploiement-vercel)
- [Progression et récompenses](#progression-et-récompenses)
- [Direction artistique et crédits](#direction-artistique-et-crédits)
- [Limites connues](#limites-connues)

---

## Fonctionnalités

- **Salons en ligne** : code à 6 caractères (sans O, 0, I ni 1), lien partageable `/salon/CODE`, salle d'attente en direct, lancement par l'hôte dès 2 joueurs, revanche.
- **Temps réel par interrogation** : le client envoie sa dernière `version` de partie environ toutes les secondes ; le serveur répond `204` si rien n'a changé. L'interrogation s'arrête quand l'onglet est caché ou la partie terminée. Cette couche est isolée dans `src/components/online/RoomClient.tsx` et `src/lib/server/game-service.ts` pour passer à des WebSockets plus tard.
- **Serveur autoritaire** : dé tiré uniquement côté serveur (`crypto.randomInt`), actions atomiques en transaction PostgreSQL avec verrouillage de salon et contrôle de `version`, d'appartenance et de tour.
- **Chronomètre de 30 s par tour** vérifié côté serveur à partir d'horodatages : coup automatique à l'expiration. Après 3 tours manqués, un bot remplace le joueur jusqu'à son retour (reprise manuelle ou retour après plus de 8 s d'absence).
- **Invité en un clic** (cookie `httpOnly` `ludo_guest`, jeton haché en base) et **compte facultatif** avec Better Auth (e-mail + mot de passe) pour retrouver sa progression sur plusieurs appareils. La progression de l'invité est fusionnée dans le compte à la première connexion.
- **Progression** : XP, niveaux, pièces virtuelles, cosmétiques (pions, dés, plateaux), récompense quotidienne avec série, six succès, classement des parties en ligne.
- **Deux règles au choix** : Ludo classique ou Règles africaines (règles 1 à 13 ci-dessous, option de salon « barrage »). Écran **Règles** complet sur `/regles`.
- **Caméra selon la couleur** : la base du joueur est toujours en bas de l'écran, la caméra tourne autour du plateau sans changer les positions logiques. En duel, cadrage depuis la couleur principale (rouge ou vert). Vue conservée au rechargement, bouton **Recentrer**, **vue de dessus** orientée vers le joueur, rotation douce vers le joueur actif en local (désactivable dans les options).
- **3D et animations** : dé qui roule et s'arrête sur la face serveur (deux dés en mode africain, avec addition ou répartition des valeurs), pions qui sautent avec écrasement/étirement, captures avec particules et secousse de caméra, gerbe à l'arrivée, feux d'artifice, podium 3D, confettis, coffre, barre d'XP animée.
- **Mobile d'abord** dès 360 px, qualité 3D automatique (résolution, ombres, effets), respect de « réduire les animations », sons et musique synthétisés en Web Audio, vibrations, PWA installable.
- **Aucun argent réel, aucun pari** : les pièces s'obtiennent uniquement en jouant ou avec la récompense quotidienne.

## Règles du jeu

- 4 couleurs (rubis ◆, émeraude ▲, soleil ●, saphir ■), 4 pions chacune. Piste commune de 52 cases ; départs aux index 0, 13, 26 et 39.
- Un pion part de sa base, parcourt les positions 0 à 50 sur la piste, puis 51 à 55 dans le couloir final de sa couleur ; 56 = arrivée.
- **Un 6 est nécessaire pour sortir un pion de la base.** Un 6 donne un nouveau lancer.
- **Trois 6 d'affilée** : le troisième 6 est annulé et le tour passe immédiatement.
- **Capture** : tomber exactement sur un pion adverse (hors case sûre) le renvoie à sa base et donne un lancer bonus.
- **8 cases sûres** : les 4 départs et les index 8, 21, 34, 47 (étoiles). Aucune capture possible sur ces cases.
- **Paire protectrice** : deux pions de même couleur sur la même case sont protégés des captures, mais ne bloquent pas le passage.
- **Arrivée** : il faut le nombre exact pour atteindre la case 56. Un pion arrivé donne un lancer bonus.
- **Aucun coup possible** : le tour passe automatiquement. **Un seul coup possible** : il est joué automatiquement après une courte pause (700 ms, vérifiée côté serveur).
- Le premier joueur à rentrer ses 4 pions est **vainqueur** ; la partie continue pour déterminer les 2e et 3e places (le dernier joueur non classé est 4e). Un joueur ayant terminé ne relance jamais.
- **En ligne** : 30 s par tour puis coup automatique ; après 3 tours manqués, un bot remplace le joueur jusqu'à son retour. Une partie à 2–4 joueurs se termine dès que le podium est complet.

Le moteur est pur et sans dépendance à l'affichage : `src/game/engine.ts`, `src/game/board.ts`, `src/game/bots.ts`. Il est couvert par les tests unitaires dans `tests/unit/engine.test.ts`, `board.test.ts`, `bots.test.ts` et `african.test.ts`.

### Règles africaines

Choisies à la création du salon ou de la partie (en ligne, local, bots). Le détail complet est sur `/regles` et la légende des coups dans la barre « Coups possibles » (flèche = recul pour capturer, cadenas = pion bloqué dans un couloir adverse).

1. De 2 à 4 joueurs, 4 pions par couleur. À 2 joueurs, chaque joueur contrôle deux couleurs opposées en diagonale (8 pions) : rouge + jaune contre vert + bleu.
2. Deux dés, tirés par le serveur.
3. Un 6 sur un dé sort un pion sur sa case de départ ; l'autre dé reste à jouer. Si le pion sorti est le seul pion en jeu, il avance automatiquement de la valeur de l'autre dé (6 + 4 = sortie puis 4 cases). Si d'autres pions sont en jeu, on choisit le pion qui joue l'autre dé. L'ordre des dés ne compte pas : 4 + 6 donne la même chose que 6 + 4. Avec un double 6, on peut sortir deux pions, ou sortir un pion et l'avancer de 6.
4. Les deux valeurs se répartissent sur deux pions différents (un dé par pion) ou s'additionnent sur un seul. Un même pion ne fait qu'une action par lancer : un pion qui capture avec un dé ne peut pas avancer avec l'autre dé ; un autre pion doit jouer ce dé, sinon on avance avec la somme. Exception : le pion qui vient de sortir de base peut jouer le dé restant (règle 3).
5. Un double 6 permet de rejouer ; la règle classique des trois 6 ne s'applique pas.
6. Un pion capturé est retenu dans la base de l'adversaire qui l'a capturé. Pour le récupérer, il faut faire un 6 sur un dé : il sort alors sur sa propre case de départ.
7. La capture est possible partout, y compris sur les cases sûres : les étoiles ne sont pas affichées dans ce mode.
8. Capture par derrière : un pion peut reculer d'une valeur d'un dé (ou de la somme), uniquement pour capturer, depuis n'importe quelle case de la piste, y compris en franchissant sa case de départ (le pion s'arrête alors sur la case de capture, derrière son départ ; la piste étant circulaire, cette case est en fin de parcours et le pion entre donc dans son couloir final dès que ses dés le permettent).
9. Couloir final adverse : un pion peut y entrer uniquement pour capturer, avec le compte exact depuis la piste. Il y reste bloqué jusqu'à ce que son propriétaire obtienne un double 6 en un seul lancer ; ce double 6 le fait ressortir à l'entrée du couloir et redonne un lancer. Un pion bloqué peut être capturé par le propriétaire du couloir.
10. Dans son propre couloir final, un pion ne recule jamais et doit atteindre l'arrivée avec le nombre exact.
11. Une capture ordinaire, par l'avant ou par l'arrière, ne mène pas à l'arrivée : le pion s'arrête sur la case de capture et continue son parcours normalement. Capture rapide : un pion peut reculer de la valeur d'un dé, ou de la somme des deux, même derrière sa case de départ, pour capturer un adversaire placé exactement à cette distance ; le pion adverse est retenu dans la base du captureur et le pion qui a capturé reste sur la case de capture, derrière son départ, puis continue son parcours depuis cette case jusqu'à l'arrivée (case de fin de parcours : il entre dans son couloir dès que ses dés le permettent). La capture est facultative : on peut avancer à la place, et les deux choix sont affichés dans « Coups possibles ».
12. Option de salon : deux pions de même couleur sur la même case forment un barrage que les adversaires ne peuvent ni traverser, ni arrêter, ni capturer.
13. Le premier joueur (ou la première équipe) à rentrer tous ses pions gagne. À 3–4 joueurs, la partie continue pour attribuer les places suivantes, comme en classique.

Les bots appliquent ces règles (sorties, addition/répartition des dés, captures, reculs, couloirs adverses et barrage).

## Stack technique

- **Next.js 16.5.3** (App Router) + **React 19** + **TypeScript strict**
- **React Three Fiber 9**, **drei 10**, **postprocessing 3** et **Three.js** (rendu 3D)
- **Tailwind CSS 4** et **Framer Motion** (interface)
- **Zustand** (état client)
- **Neon Postgres** (connexion groupée `-pooler` pour l'application, connexion directe pour les migrations) avec **Drizzle ORM**
- **Better Auth** (comptes facultatifs e-mail/mot de passe, sessions en cookies `httpOnly`)
- **Zod** (validation des entrées), **Vitest** (tests unitaires), **Playwright** (parcours de bout en bout)
- **PWA** : manifeste `src/app/manifest.ts`, service worker `public/sw.js`, icônes générées par `scripts/generate-icons.mjs`

## Architecture

```text
.
├── drizzle/                      # Migrations SQL générées par Drizzle Kit
├── public/                       # Icônes PWA, service worker
├── scripts/
│   ├── generate-icons.mjs        # Génération des icônes PNG
│   └── seed.ts                   # Semis des catalogues (succès, cosmétiques)
├── src/
│   ├── app/
│   │   ├── page.tsx              # Accueil (héros 3D, modes, progression, règles)
│   │   ├── jeu/local/page.tsx    # Partie locale
│   │   ├── jeu/bots/page.tsx     # Partie contre l'ordinateur
│   │   ├── salon/[code]/page.tsx # Salon en ligne (salle d'attente + partie)
│   │   ├── manifest.ts           # Manifeste PWA
│   │   └── api/                  # Routes serveur (voir ci-dessous)
│   ├── components/
│   │   ├── home/                 # Accueil et modales (invité, compte, boutique, succès…)
│   │   ├── game/                 # HUD GameView, podium, animations
│   │   ├── online/RoomClient.tsx # Client du salon en ligne (interrogation ~1 s)
│   │   ├── three/                # Plateau, pions, dé, podium, scène d'accueil (primitives Three.js)
│   │   └── PwaRegister.tsx
│   ├── db/
│   │   ├── schema.ts             # Tables, clés étrangères, index et contraintes uniques
│   │   ├── client.ts             # Pool Neon WebSocket + Drizzle
│   │   ├── seed.ts               # Catalogues
│   │   └── bootstrap.ts          # Semis idempotent au premier appel API
│   ├── game/                     # Moteur pur : moteur, plateau, bots, constantes, types
│   ├── hooks/                    # Animateur de partie, animations réduites
│   ├── lib/
│   │   ├── auth.ts               # Better Auth + adaptateur Drizzle
│   │   ├── catalog.ts            # XP, niveaux, cosmétiques, succès, types partagés
│   │   ├── schemas.ts            # Schémas Zod des routes
│   │   ├── sound.ts              # Sons et musique Web Audio
│   │   ├── quality.ts            # Qualité 3D automatique
│   │   └── server/
│   │       ├── identity.ts       # Invité (cookie), session Better Auth, fusion
│   │       ├── progression.ts    # XP, niveaux, pièces, succès, quotidien, boutique
│   │       ├── game-service.ts   # Salons, actions atomiques, bots, chrono, sync
│   │       ├── rate-limit.ts     # Limitation par utilisateur (table rate_limits)
│   │       └── errors.ts         # Erreurs HTTP en français
│   └── store/                    # Zustand (profil, réglages)
├── tests/unit/                   # Tests Vitest
├── .env.example
├── drizzle.config.ts
└── package.json
```

### Routes API

| Méthode | Route | Rôle |
| --- | --- | --- |
| `GET` | `/api/health` | Vérifie l'accès à la base |
| `POST` | `/api/guest` | Crée un invité (pseudo) + cookie `httpOnly` |
| `GET` | `/api/profile` | Profil complet (ou `needsGuest: true`) |
| `GET`/`POST` | `/api/auth/[...all]` | Better Auth (inscription, connexion, déconnexion, session) |
| `POST` | `/api/auth/claim-guest` | Fusionne l'invité dans le compte connecté |
| `POST` | `/api/daily` | Réclame la récompense quotidienne |
| `POST` | `/api/shop/buy` | Achète un cosmétique en pièces virtuelles |
| `POST` | `/api/shop/equip` | Équipe un cosmétique possédé |
| `GET` | `/api/leaderboard` | Top 50 des joueurs ayant terminé au moins une partie en ligne |
| `POST` | `/api/rooms` | Crée un salon (2, 3 ou 4 joueurs) |
| `POST` | `/api/rooms/[code]/join` | Rejoint un salon (ou actualise sa présence) |
| `GET` | `/api/rooms/[code]?since=&gameId=` | Synchronisation : `200 {room, snapshot}` ou `204` |
| `POST` | `/api/rooms/[code]/start` | L'hôte lance la partie (≥ 2 joueurs) |
| `POST` | `/api/rooms/[code]/action` | Intention `roll` ou `move` avec `expectedVersion` |
| `POST` | `/api/rooms/[code]/resume` | Reprend la main quand un bot joue à sa place |
| `POST` | `/api/rooms/[code]/emoji` | Envoie un emoji rapide |
| `POST` | `/api/rooms/[code]/rematch` | L'hôte lance une revanche |
| `POST` | `/api/rooms/[code]/leave` | Quitte le salon (libère la place ou confie le joueur au bot) |

Toutes les entrées sont validées avec Zod. Les erreurs sont renvoyées en français avec un code (`VERSION_CONFLICT`, `NOT_YOUR_TURN`, `ROOM_FULL`, `RATE_LIMITED`…). Les limites par utilisateur sont stockées dans `rate_limits` (par exemple 180 synchronisations/min, 120 actions/min, 12 créations de salon/min).

### Tables

`users`, `sessions`, `accounts`, `verifications` (Better Auth), `player_stats`, `rooms`, `room_players`, `games` (état JSON + `version` + `rewards`), `moves`, `xp_events`, `achievements`, `user_achievements`, `cosmetics`, `user_cosmetics`, `daily_rewards`, `rate_limits`. Contraintes uniques notables : code de salon, `(room_id, user_id)`, `(room_id, slot)`, `(game_id, version)` pour les coups, `(user_id, game_id, kind, ref)` pour les événements XP, `(user_id, claim_date)` pour le quotidien.

## Installation locale

Prérequis : Node.js 20+ (testé avec Node 24), npm, un projet Neon (gratuit).

```bash
git clone https://github.com/ezeckiel004/ludo-3d.git ludo-3d
cd ludo-3d
npm install
cp .env.example .env.local
# Renseigne les variables (voir ci-dessous)
npm run db:migrate
npm run db:seed
npm run dev
```

Ouvre http://localhost:3000. Les modes local et contre l'ordinateur fonctionnent sans base de données ; le mode en ligne, les comptes et la progression nécessitent Neon.

## Variables d'environnement

| Variable | Obligatoire | Description |
| --- | --- | --- |
| `DATABASE_URL` | oui (en ligne) | Chaîne Neon **groupée** (`-pooler`), utilisée par l'application |
| `DATABASE_URL_UNPOOLED` | oui (migrations) | Chaîne Neon **directe**, utilisée par Drizzle Kit |
| `BETTER_AUTH_SECRET` | oui (comptes) | Secret de 32+ octets : `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | oui | URL publique de l'application (ex. `https://ludo-3d-theta.vercel.app`) |
| `NEXT_PUBLIC_APP_URL` | recommandé | Même URL, pour les liens de partage |

Ne versionne jamais `.env.local` ni aucun secret. Sur Vercel, ajoute ces variables dans **Project Settings → Environment Variables** (Production et Preview). `BETTER_AUTH_URL` et `NEXT_PUBLIC_APP_URL` doivent correspondre à l'URL publique finale.

## Base de données Neon

1. Crée un projet sur [console.neon.tech](https://console.neon.tech) (région proche de tes joueurs).
2. Dans **Connect**, copie la chaîne **Pooled connection** → `DATABASE_URL`, puis la chaîne **Direct connection** → `DATABASE_URL_UNPOOLED`.
3. Applique le schéma :

```bash
npm run db:generate   # génère drizzle/0000_*.sql si le schéma change
npm run db:migrate    # applique les migrations sur DATABASE_URL_UNPOOLED
npm run db:seed       # insère succès et cosmétiques (idempotent)
```

L'application sème aussi les catalogues automatiquement au premier appel API (`ensureSeeded`). Les migrations ne doivent être lancées qu'avec la connexion directe.

## Scripts

| Commande | Description |
| --- | --- |
| `npm run dev` | Serveur de développement |
| `npm run build` | Build de production |
| `npm run start` | Serveur de production |
| `npm run typecheck` | Vérification TypeScript (`tsc --noEmit`) |
| `npm test` | Tests unitaires Vitest |
| `npm run test:e2e` | Tests Playwright |
| `npm run db:generate` | Génère une migration Drizzle |
| `npm run db:migrate` | Applique les migrations |
| `npm run db:seed` | Sème les catalogues |

## Tests

```bash
npm test
```

Les tests unitaires couvrent les règles du Ludo classique (déplacements, sorties, six, triple six, captures, cases sûres, paires protectrices, couloirs, arrivée exacte, classement, bots), les Règles africaines (un test par règle 1 à 13 avec cas limites, options de salon, libération par double 6, barrage, équipes, simulation complète avec bots) et la progression (niveaux, pièces, quotidien, succès, cosmétiques, codes de salon).

Pour les tests de bout en bout, installe le navigateur puis lance :

```bash
npx playwright install chromium
npm run test:e2e
```

## Déploiement Vercel

1. Pousse le dépôt sur GitHub (`ludo-3d`).
2. Sur Vercel, **Add New → Project**, importe le dépôt (framework Next.js détecté automatiquement).
3. Ajoute les variables `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` et `NEXT_PUBLIC_APP_URL` (cette dernière avec l'URL de production).
4. Déploie. Vérifie `/api/health` : `{ "ok": true }`.
5. Si le domaine change, mets à jour `BETTER_AUTH_URL` et `NEXT_PUBLIC_APP_URL` puis redéploie.

Le plan gratuit Vercel + Neon suffit pour des parties entre amis. Le polling (~1 requête/s par joueur actif) est volontairement sobre et passe à l'arrêt dès que l'onglet est caché.

## Progression et récompenses

Tout est calculé et attribué **par le serveur**, une seule fois, à la fin d'une partie en ligne terminée (`awardGameRewards`) :

| Événement | XP |
| --- | --- |
| Partie en ligne terminée | +50 |
| Victoire (1re place) | +150 |
| 2e place | +75 |
| Capture | +10 par pion capturé |
| Pion arrivé | +15 par pion |

- **Niveau** : pour passer du niveau N au niveau N+1 il faut `100 × N` XP. Le niveau 3 commence à 300 XP, le niveau 4 à 600 XP, etc.
- **Pièces de niveau** : `100 + 25 × (N − 1)` pièces à chaque niveau atteint (dès le niveau 2). 150 pièces de bienvenue.
- **Déblocages** : Nacre au niveau 2, Dé rubis au niveau 3, Nuit étoilée au niveau 4, Or royal au niveau 5, Dé en or au niveau 6.
- **Boutique** : Cristal de glace (650), Dé menthe (450), Néon nocturne (750), Dé cosmique (900), Ivoire & or (850) — uniquement en pièces virtuelles.
- **Récompense quotidienne** (dates UTC) : 40 pièces au jour 1, +15 par jour de série, plafond à 100 pièces au 7e jour. La série repart à 1 après un jour manqué.
- **Succès** : Première victoire (+100 pièces), Chasseur 10 captures (+120), Intouchable gagner sans perdre un pion (+150), Habitué du salon 5 parties en ligne (+100), Collectionneur 3 cosmétiques en plus du lot de départ (+80), Fidèle au poste série de 3 jours (+100).
- **Classement** : joueurs ayant terminé au moins une partie en ligne, triés par XP puis victoires. Les parties locales et contre l'ordinateur n'attribuent ni XP, ni pièces, ni victoire, ni capture et n'apparaissent pas au classement.

## Direction artistique et crédits

- Fond bleu nuit `#0F1530` vers prune `#2A1746`, or `#F5C451`, ivoire `#FFF6E5`.
- Couleurs joueurs : rubis `#E5383B` ◆, émeraude `#2DBE60` ▲, soleil `#FFC22E` ●, saphir `#2F7DF6` ■.
- Plateau, pions, dé, podium, diorama d'accueil, icônes PWA, sons et musique sont **générés en code** (primitives Three.js, formes SVG/CSS, synthèse Web Audio). Aucun modèle ni média tiers n'est utilisé.
- Bibliothèques open source : Next.js, React, Three.js, React Three Fiber, Drei, postprocessing (MIT), Tailwind CSS (MIT), Framer Motion (MIT), Zustand (MIT), Drizzle ORM (Apache-2.0), Better Auth (MIT), Zod (MIT), Lucide (ISC).

## Limites connues

- **Temps réel par interrogation** : ~1 s de latence perçue entre l'action d'un joueur et l'affichage chez les autres (choix assumé ; la couche est isolée pour passer aux WebSockets).
- **Salon en attente** : si l'hôte quitte, le salon est supprimé ; un joueur non-hôte qui quitte libère sa place. Il n'y a pas encore de bouton « expulser ».
- **Reconnexion** : un joueur qui ferme puis rouvre le lien pendant une partie en cours retrouve sa place ; après 8 s d'absence hors onglet caché, le bot lui rend automatiquement la main, sinon il peut toucher « Reprendre ma place ».
- **Compte Better Auth** : pas de réinitialisation de mot de passe par e-mail ni de vérification d'adresse (non configurées).
- **Invité** : la progression d'un invité est liée au navigateur (cookie). Vider les cookies la perd ; créer un compte permet de la conserver.
- **Classement** : les invités ayant terminé des parties en ligne y figurent avec leur pseudo ; les comptes ne sont pas mis en avant autrement.
- **Accessibilité** : les symboles de couleur sont présents sur les pions et l'interface ; le plateau 3D reste un jeu visuel.
- **Règles africaines, interprétations** : à 3–4 joueurs, le premier qui rentre tous ses pions gagne mais la partie continue pour les places suivantes ; la libération d'un pion bloqué par double 6 ne s'applique qu'aux pions de la couleur dont c'est le tour ; le barrage bloque les adversaires (passage, arrêt et capture) mais pas les pions de la même équipe ; un pion dans le couloir adverse ne peut être capturé que par le propriétaire du couloir ; un même pion ne joue jamais les deux dés séparés (capture puis avancée) : un autre pion doit jouer le dé restant, sinon la somme des deux dés s'applique ; exception : le pion qui vient de sortir de base avec un 6 joue le dé restant (règle 3), y compris pour une capture rapide ; les deux dés doivent toujours être joués : un coup qui n'utilise qu'un seul dé n'est proposé que si le dé restant peut ensuite être joué par un autre pion, sinon seul le total des deux dés est proposé (sauf si aucun coup n'utilise les deux dés) ; la capture par derrière est possible depuis n'importe quelle case de la piste, avec un dé ou la somme des deux, y compris au-delà de sa case de départ ; le pion reste ensuite sur la case de capture derrière son départ ; cette case étant en fin de parcours (piste circulaire), il entre dans son couloir final dès que ses dés le permettent, sauf un recul d'une seule case (case juste avant le départ) qui le renvoie sur sa case de départ pour un tour complet ; un pion capturé est retenu dans la base du captureur (champ `capturedBy`) ; un 6 sur un seul dé le récupère et le remet dans sa propre base (pas sur la piste), puis un autre 6 est nécessaire pour le sortir sur sa case de départ.
- **Bots en mode africain** : ils jouent légalement mais avec une heuristique simple (pas de recherche profonde), surtout en difficile.
- **Caméra** : le cadrage automatique est calculé pour un plateau entier visible ; en vue de dessus sur les petits écrans, le coin supérieur du plateau peut passer sous la barre des joueurs.
