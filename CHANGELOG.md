# Journal des versions

## À venir

### Corrections

- Sans réglage, Forge cherche les dépôts dans le dossier où il est cloné (au lieu de `~/Documents/Perso`), et l'affiche au lancement.
- Si le port est déjà pris, un message l'explique au lieu d'ouvrir la page de l'ancien Forge.
- L'équipe d'agents s'affiche même si le dossier des dépôts (`FORGE_RACINE`) n'existe pas ; la page dit alors quel dossier manque.
- Windows : les dépôts rangés dans un sous-dossier ont un identifiant avec des « / », comme ailleurs.

## 0.4.0

### Nouveautés

- **La forge** : nouvel onglet en pixel art. Chaque agent a son poste (le codeur à l'enclume, le relecteur au pupitre, l'agent git près de la porte…) et s'anime selon ce qu'il fait vraiment : parchemin quand on lui confie une tâche, bulles avec ses actions, « git push ? » quand il attend ton accord, notes du plan sur le tableau, feu qui s'attise quand l'atelier travaille. Clic sur un personnage : sa fiche (rôle, coût, dernière action).
- **Historique git** : graphe des branches façon client git (une voie par branche, courbes aux fusions, branches locales, distantes et étiquettes), détail d'un commit au clic, filtre « local seulement ».
- **Agent design** dans l'équipe commune : identité visuelle, clair/sombre, mobile, accessibilité, vérification à l'écran.

### Corrections

- Compte à rebours de l'usage : plus de « 2 h 60 ».

## 0.3.0

### Nouveautés

- Nouvelle disposition en trois colonnes : dépôts et usage Claude à gauche, atelier au centre, panneau du dépôt à droite (inspirée de la maquette de Gemini, avec l'identité de Forge).
- **Plan seul** : l'agent principal propose un plan sans rien exécuter ; un bouton « Lancer ce plan » le démarre, et ses tâches sont suivies.
- **Plafond de coût** par demande : l'échange s'arrête si le coût estimé le dépasse. L'estimation s'affiche en direct et se cale sur les coûts réels.
- **Changements** : diff en direct des fichiers modifiés, mis à jour quand un agent écrit.
- **Retours en arrière** : avant chaque demande, une photo git du dossier ; « Revenir avant » remet tout le dossier en l'état, sans toucher aux commits ni aux branches.
- **Simulateur de garde-fous** : tester une commande et voir si elle passe, est refusée ou demande ton accord.
- **Agents propres à un dépôt**, en plus de l'équipe commune ; édition directe du fichier `.md` d'un agent.
- **Cloner ou créer un dépôt** depuis l'app.
- **Fil gardé** : la conversation de chaque dépôt survit au rechargement et au redémarrage ; le travail continue quand tu changes de dépôt.
- Palette de commandes ⌘K, thème automatique / clair / sombre, lecture du CLAUDE.md du dépôt, indicateurs (coût, délégations, tâches, durée).

### Corrections

- Branche affichée correctement dans un dépôt sans commit.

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
