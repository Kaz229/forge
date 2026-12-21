# Forge

Atelier local pour travailler sur ses projets git : on choisit un dépôt, on parle à un agent principal (Claude Agent SDK), qui confie le travail à des agents spécialisés selon la demande.

## Lancer

```bash
uv run forge
```

La page s'ouvre sur http://127.0.0.1:8680. Forge utilise la connexion de Claude Code ; si elle a expiré : `claude auth login`.

Réglages : `FORGE_RACINE` (dossier où chercher les dépôts, `~/Documents/Perso` par défaut), `FORGE_AGENTS` (dossier des agents, `agents/` par défaut).

## Agents

Depuis l'app : cliquer sur un agent pour le modifier, ou sur « + agent ». Chaque agent est un fichier `agents/<nom>.md` :

```markdown
---
description: Quand l'agent principal doit faire appel à lui.
outils: Read, Grep, Glob
modele: inherit
---
Consignes de l'agent.
```

## Garde-fous

- Seul l'agent `git` touche au distant (push, PR, clonage) ; push et PR demandent ton accord dans l'app.
- Jamais de push sur main ou master, ni de push forcé ; jamais de commit sur main ou master.

## Tester

```bash
uv run pytest
```
