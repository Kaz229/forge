# Forge

App web locale : choisir un dépôt git, discuter avec un agent principal (Claude Agent SDK) qui délègue à des agents spécialisés (coder, relire, tester…).

## Architecture

- `depots.py` : repère les dépôts git sous `FORGE_RACINE`, lit leurs changements (diff) et leur CLAUDE.md, clone ou crée un dépôt.
- `equipe.py` : agents communs (`agents/*.md`) et propres à un dépôt (`agents/projets/<dépôt>/*.md`).
- Règles de design : `agents/regles/design.md`, ajoutées à la suite des consignes de chaque agent et du principal (`equipe.bloc_regles`). Les garder courtes : chaque agent lancé les paie. La charte d'un dépôt est son `DESIGN.md`, lu par les agents eux-mêmes. API : `/api/design`.
- `points.py` : photo git du dossier avant chaque demande (index jetable, ref `refs/forge/points/<id>`) et retour à cette photo. Le rembobinage du SDK ne couvre pas les sous-agents : ne pas y revenir.
- `historique.py` : journal des événements par dépôt et sessions Claude, dans `data/` (`FORGE_DONNEES`).
- `atelier.py` : une session `ClaudeSDKClient` par dépôt (reprise avec `resume` quand l'équipe change) ; outil maison `planifier` ; `Traducteur` change les messages du SDK en événements (texte, outil, plan, tache, delegation, retour, accord, refus, usage, fin, repos) et répartit le coût par agent.
- `garde.py` : décision sur chaque commande Bash (passe, refus, ou accord de l'utilisateur), appliquée par un hook `PreToolUse` qui connaît l'agent.
- `serveur.py` : FastAPI ; une `Salle` par dépôt (atelier + journal + pages connectées), le travail continue sans page. API : `/api/etat`, `/api/agents`, `/api/changements`, `/api/claude-md`, `/api/garde`, `/api/depots`, WebSocket `/ws?depot=…` (envoie d'abord `historique`). Page dans `web/` (trois colonnes).
- Usage Claude : le contexte fixe d'un tour pèse ~13 500 jetons. Ne pas le grossir : `tools=OUTILS_SESSION` (sans `ToolSearch`, ne jamais l'utiliser seul avec des connecteurs : ~290 000 jetons) et `strict_mcp_config=True` (aucun connecteur personnel). Modèle par agent dans `agents/*.md` (`modele:`), modèle et effort de l'agent principal choisis dans la page.
- Mode plan seul : préfixe de consigne + hook `PreToolUse` qui refuse écriture et délégation. Plafond : coût estimé (jetons × prix, calé sur les coûts réels) comparé au plafond, puis `interrupt`. Attention : `ResultMessage.total_cost_usd` est le cumul de la conversation, même après `resume` ; `Atelier.cout_du_tour` en tire le coût du tour.
- `depots.historique_git` / `calculer_voies` : log `--topo-order` et colonnes du graphe (traits `haut` et `bas` par ligne) ; rendu SVG dans `web/forge-git.js`.
- `web/forge-scene.js` : la forge en pixel art, dessinée dans le code sur une toile 384 × 216 (aucune image) ; postes connus dans `POSTES`, les autres agents prennent un banc libre. Elle reçoit les mêmes événements que le fil (`Scene.evenement`).
- `reglages.py` : paramètres de la page, dans `data/reglages.json` (valeurs permises dans `CHOIX`, une valeur invalide retombe sur son défaut). Les règles absolues des garde-fous n'en sont pas. Page : `web/forge-parametres.js` (un champ `data-reglage="clé"` suffit pour en ajouter un).
- Interface : règles dans `DESIGN.md`. `web/forge-icones.js` (icônes SVG), `web/forge-couleur.js` (coloration du code, une ligne à la fois, HTML toujours échappé), `Scene.portrait(nom)` (tête d'un agent). Chaque événement porte `heure`, posée par `Salle.diffuser` : la page en tire les durées.
- Les agents tournent en arrière-plan : leur fin vient des messages de tâche du SDK, pas du résultat de l'outil Agent.
- Tout tourne en local sur `127.0.0.1:8680` (entrée `forge` dans `launch.json`).

## Commandes

- Lancer : `uv run forge`
- Tester : `uv run pytest`

## Règles propres

- Les agents ne poussent jamais et ne travaillent jamais sur `main` d'un dépôt : toujours une branche.
