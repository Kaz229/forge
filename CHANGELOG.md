# Journal des versions

## 0.2.0

### Nouveautés

- Créer, modifier et supprimer les agents depuis l'app ; l'équipe change à chaud, la conversation est gardée.
- Agent `git` : branches, commits, push, PR, conflits, clonage. Push, PR et commandes qui effacent du travail demandent ton accord dans l'app.
- L'agent principal découpe une demande en plusieurs parties en un plan de tâches, suivi en direct, et lance en parallèle les tâches indépendantes.
- Coût par agent (réparti à partir du coût exact de chaque tour) et usage Claude restant (session de 5 h et semaine), gardé entre deux lancements.

### Corrections

- Forge attend la fin des agents lancés en arrière-plan avant de rendre la main.

## 0.1.0

### Nouveautés

- Création du projet.
- Liste des dépôts git du dossier Perso (branche, modifications, dernier commit).
- Discussion avec l'agent principal (Claude Agent SDK) sur le dépôt choisi, en direct.
- Équipe de départ : explorateur, codeur, relecteur, testeur, déclarés dans `agents/*.md`.
- Garde-fous : jamais de push, de `reset --hard` ni d'écriture git sur main/master.
- Indicateurs par dépôt : coût, délégations, durée du dernier échange.
