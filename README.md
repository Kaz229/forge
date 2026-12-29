# Forge

Atelier local pour travailler sur ses projets git : on choisit un dépôt, on parle à un agent principal (Claude Agent SDK), qui confie le travail à des agents spécialisés selon la demande.

## Lancer

```bash
uv run forge
```

La page s'ouvre sur http://127.0.0.1:8680. Forge utilise la connexion de Claude Code ; si elle a expiré : `claude auth login`.

Tout se règle dans **Paramètres** (en bas à gauche, ou ⌘,). Au lancement, on peut aussi imposer : `FORGE_RACINE` (dossier où chercher les dépôts, `~/Documents/Perso` par défaut), `FORGE_AGENTS` (dossier des agents, `agents/` par défaut).

## Agents

Tous les agents suivent les règles de design de `agents/regles/design.md` ; le `DESIGN.md` d'un dépôt passe avant (les deux se modifient dans l'onglet Équipe).

Depuis l'app : cliquer sur un agent pour le modifier, ou sur « + agent ». Un agent est commun à tous les dépôts (`agents/<nom>.md`) ou propre à un dépôt (`agents/projets/<dépôt>/<nom>.md`) :

```markdown
---
description: Quand l'agent principal doit faire appel à lui.
outils: Read, Grep, Glob
modele: inherit
---
Consignes de l'agent.
```

## Dans l'app

- **Plan seul** : l'agent principal propose un plan, tu le lances d'un clic.
- **Plafond** : coupe une demande si son coût estimé dépasse le montant choisi.
- **Modèle** et **Effort** : Sonnet et « normal » par défaut ; Opus ou « élevé » pour une grosse demande, Haiku ou « bas » pour une question. Le modèle de chaque autre agent se règle dans sa fiche.
- **Changements** (panneau de droite) : le diff des fichiers modifiés, en direct.
- **Retours** : remet le dossier dans son état d'avant une demande (photo git prise avant chaque demande).
- **Garde-fous** : tester une commande contre les règles.
- **La forge** : l'équipe en pixel art, animée par ce que font vraiment les agents.
- **Historique git** : le graphe des branches et le détail de chaque commit.
- **⌘K** : aller à un dépôt, un agent ou une action.

- **Plus d'actions** (trois points, en haut) : règles du projet (`CLAUDE.md`), thème, nouvelle conversation (avec confirmation).

Les fils de discussion, les sessions Claude et l'usage sont gardés dans `data/` (ignoré par git).

## Polices

Les polices sont embarquées dans `src/forge/web/fonts/` : aucune requête vers un service tiers.
[Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (titres et texte) et [IBM Plex Mono](https://github.com/IBM/plex) (code et chiffres), sous licence [SIL Open Font License 1.1](src/forge/web/fonts/OFL.txt), sous-ensemble latin.

## Garde-fous

- Seul l'agent `git` touche au distant (push, PR, clonage) ; push et PR demandent ton accord dans l'app.
- Jamais de push sur main ou master, ni de push forcé ; jamais de commit sur main ou master.

## Tester

```bash
uv run pytest
```
