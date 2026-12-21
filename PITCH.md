# Forge

**Un atelier d'agents IA pour tous tes projets git, sur ta machine.**

Tu choisis un dépôt et tu dis ce qu'il faut faire. Un agent principal comprend la demande, la découpe en tâches et la confie à une équipe d'agents spécialisés, qui travaillent en parallèle. Tu suis tout en direct et tu gardes la main sur ce qui compte.

---

## Le problème

Travailler avec une IA sur du code, c'est souvent une seule conversation qui fait tout : explorer, coder, relire, tester, gérer git. Elle s'éparpille, on ne sait pas ce qu'elle fait, ce qu'elle coûte, ni si elle va pousser sur `main` sans prévenir. Et quand on a vingt projets, on jongle entre les fenêtres.

## La réponse

Forge réunit tous tes dépôts dans une seule page et y installe une équipe :

- **un chef**, l'agent principal, qui reçoit ta demande et répartit le travail ;
- **des spécialistes**, chacun avec un rôle, des outils et des consignes précis ;
- **des garde-fous** qui s'appliquent à chaque commande, quoi que l'IA décide.

---

## Ce que Forge fait

### Tous tes projets au même endroit
Forge repère les dépôts git de ton dossier de projets et les affiche avec leur branche, leurs fichiers modifiés et la date de leur dernier commit. Un clic pour ouvrir un projet ; chaque projet garde sa propre conversation.

### Un chef qui découpe et délègue
Pour une demande simple, l'agent principal la confie directement au bon agent. Pour une demande en plusieurs parties, il affiche d'abord un **plan de tâches**, chacune attribuée à un agent, puis il lance **en même temps** les tâches indépendantes. Le plan se met à jour en direct : en cours, faite, échouée.

### Une équipe prête à l'emploi

| Agent | Rôle |
|---|---|
| **explorateur** | Lit et cartographie le code. Ne modifie rien. |
| **codeur** | Écrit ou corrige le code pour une tâche précise. |
| **relecteur** | Relit un changement et cherche les bugs. Ne modifie rien. |
| **testeur** | Lance les tests et écrit ceux qui manquent. |
| **git** | Branches, commits, push, pull requests, conflits, clonage. |

### Une équipe que tu façonnes
Tu crées, modifies et supprimes des agents depuis l'app : nom, quand l'appeler, outils permis, modèle (Opus, Sonnet, Haiku) et consignes. L'équipe change sans perdre la conversation en cours. Chaque agent est un simple fichier Markdown, lisible et versionné.

### Tu gardes la main
- Seul l'agent **git** touche à GitHub.
- Un **push**, une **PR** ou une commande qui **efface du travail** affichent d'abord un bloc « Autoriser / Refuser ».
- **Jamais** de push sur `main` ou `master`, jamais de push forcé, jamais de commit sur `main`.
- Les autres agents qui tentent ces commandes sont refusés, et le refus s'affiche dans le fil.

### Tout est visible et chiffré
- Chaque action s'affiche en direct : quel agent lit quel fichier, lance quelle commande, rend quel résultat.
- **Coût par agent** sur chaque puce de l'équipe et à la fin de chaque échange (par exemple principal 0,26 $, explorateur 0,06 $, git 0,05 $).
- **Usage Claude restant** : jauges de la session (5 h) et de la semaine, avec l'heure de remise à zéro, pour savoir où tu en es de ton abonnement.

---

## Pourquoi c'est différent

- **Local.** Le serveur tourne sur ta machine ; ton code ne passe que par Claude, avec ta propre connexion.
- **Ton abonnement.** Forge utilise ta connexion Claude Code, sans clé d'API à gérer.
- **Le moteur de Claude Code.** Les agents ont ses vrais outils (lire, éditer, chercher, lancer des commandes) et respectent le `CLAUDE.md` de chaque projet.
- **Une identité propre.** Interface « fer et braise », claire ou sombre, utilisable sur mobile.

---

## Sous le capot

Python (uv), FastAPI, le Claude Agent SDK, et une page web en HTML, CSS et JavaScript, sans framework.

- `depots.py` repère les dépôts.
- `equipe.py` charge et enregistre les agents (`agents/*.md`).
- `atelier.py` lance une session Claude par projet, fournit l'outil de plan et traduit les messages du SDK en événements.
- `garde.py` décide pour chaque commande : elle passe, elle est refusée ou elle attend ton accord.
- `serveur.py` sert l'API et la discussion en direct.

Plus de 70 tests. Version 0.3.0.

```bash
uv run forge   # ouvre http://127.0.0.1:8680
```

---

### Depuis la 0.3
- **Plan seul** puis « Lancer ce plan », **plafond de coût** par demande.
- **Diff en direct**, **retours en arrière** (photo git avant chaque demande), **simulateur de garde-fous**.
- **Agents propres à un projet**, **cloner ou créer un dépôt**, fil de discussion gardé, palette ⌘K.

## La suite

- Une copie séparée du dépôt (worktree) par tâche, pour que les agents ne se marchent pas dessus.
- Une boîte « À valider » commune à tous les dépôts et un historique des coûts par jour.
- Forge sur le téléphone via Kazis.
