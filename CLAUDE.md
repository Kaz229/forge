# Forge

App web locale : choisir un dépôt git, discuter avec un agent principal (Claude Agent SDK) qui délègue à des agents spécialisés (coder, relire, tester…).

## Architecture

- `depots.py` : repère les dépôts git sous `FORGE_RACINE`.
- `equipe.py` : charge les agents spécialisés depuis `agents/*.md` (ajout sans toucher au code).
- `atelier.py` : une session `ClaudeSDKClient` par dépôt ; `Traducteur` change les messages du SDK en événements simples (texte, outil, delegation, retour, refus, fin).
- `garde.py` : règles appliquées à chaque commande Bash (via `can_use_tool`).
- `serveur.py` : FastAPI, `GET /api/etat`, WebSocket `/ws?depot=…` ; page dans `web/`.
- Tout tourne en local sur `127.0.0.1:8680` (entrée `forge` dans `launch.json`).

## Commandes

- Lancer : `uv run forge`
- Tester : `uv run pytest`

## Règles propres

- Les agents ne poussent jamais et ne travaillent jamais sur `main` d'un dépôt : toujours une branche.
