# Forge

App web locale : choisir un dépôt git, discuter avec un agent principal (Claude Agent SDK) qui délègue à des agents spécialisés (coder, relire, tester…).

## Architecture (prévue)

- `src/forge/` : serveur Python (uv), API + page web.
- Agent principal = orchestrateur ; agents spécialisés déclarés à part, ajoutables sans toucher au cœur.
- Tout tourne en local ; port `8680`.

## Commandes

- Lancer : `uv run forge`
- Tester : `uv run pytest`

## Règles propres

- Les agents ne poussent jamais et ne travaillent jamais sur `main` d'un dépôt : toujours une branche.
