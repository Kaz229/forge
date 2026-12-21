# Forge

Atelier local pour travailler sur ses projets git : on choisit un dépôt, on parle à un agent principal (Claude Agent SDK), qui confie le travail à des agents spécialisés selon la demande.

## Lancer

```bash
uv run forge
```

La page s'ouvre sur http://127.0.0.1:8680. Forge utilise la connexion de Claude Code ; si elle a expiré : `claude auth login`.

Réglages : `FORGE_RACINE` (dossier où chercher les dépôts, `~/Documents/Perso` par défaut), `FORGE_AGENTS` (dossier des agents, `agents/` par défaut).

## Ajouter un agent

Créer `agents/<nom>.md` :

```markdown
---
description: Quand l'agent principal doit faire appel à lui.
outils: Read, Grep, Glob
modele: inherit
---
Consignes de l'agent.
```

## Tester

```bash
uv run pytest
```
