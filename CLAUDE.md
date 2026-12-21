# Forge

App web locale : choisir un dépôt git, discuter avec un agent principal (Claude Agent SDK) qui délègue à des agents spécialisés (coder, relire, tester…).

## Architecture

- `depots.py` : repère les dépôts git sous `FORGE_RACINE`.
- `equipe.py` : charge les agents spécialisés depuis `agents/*.md` (ajout sans toucher au code).
- `atelier.py` : une session `ClaudeSDKClient` par dépôt (reprise avec `resume` quand l'équipe change) ; outil maison `planifier` ; `Traducteur` change les messages du SDK en événements (texte, outil, plan, tache, delegation, retour, accord, refus, usage, fin, repos) et répartit le coût par agent.
- `garde.py` : décision sur chaque commande Bash (passe, refus, ou accord de l'utilisateur), appliquée par un hook `PreToolUse` qui connaît l'agent.
- `serveur.py` : FastAPI, `GET /api/etat`, `POST/PUT/DELETE /api/agents`, WebSocket `/ws?depot=…` ; page dans `web/`. Usage Claude gardé dans `data/usage.json`.
- Les agents tournent en arrière-plan : leur fin vient des messages de tâche du SDK, pas du résultat de l'outil Agent.
- Tout tourne en local sur `127.0.0.1:8680` (entrée `forge` dans `launch.json`).

## Commandes

- Lancer : `uv run forge`
- Tester : `uv run pytest`

## Règles propres

- Les agents ne poussent jamais et ne travaillent jamais sur `main` d'un dépôt : toujours une branche.
