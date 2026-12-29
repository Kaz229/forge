# Journal des versions

## 0.9.0

### Nouveautés

- **Règles de design communes** : l'agent principal et tous les agents suivent les mêmes, dans tous les dépôts (identité, lecture, clair et sombre, mobile, accessibilité, mouvement, ce qu'il faut refuser). Elles se modifient dans l'onglet Équipe.
- **Charte par dépôt** : le fichier `DESIGN.md` du projet passe avant les règles communes. On l'écrit dans l'app, ou on la demande à l'agent design.

## 0.8.0

### Nouveautés

- **Paramètres** (en bas à gauche, ou ⌘,), enregistrés au fur et à mesure :
  - **Général** : thème, vue à l'ouverture, dossier des dépôts, notifications quand un agent attend ton accord ou quand l'équipe a fini.
  - **Demandes** : modèle, effort, plafond et plan seul proposés à l'ouverture.
  - **Garde-fous** : demander, laisser passer ou refuser les push de branche et les PR ; demander ou refuser les commandes qui effacent ; durée d'attente d'un accord.
  - **Claude** : état de la connexion, commande pour se reconnecter, seuil d'alerte d'usage.
  - **Données** : taille des fils gardés, effacement d'un fil ou de tous.
- Chaque dossier de dépôts garde ses propres fils, même si deux dépôts portent le même nom.

### Corrections

- Garde-fous : une commande qui en enchaîne plusieurs est jugée sur la plus stricte des règles ; `git push origin +branche` (push forcé), `--all` et `--mirror` sont refusés.
- Un site ouvert dans le même navigateur ne peut plus parler aux agents de Forge.

## 0.7.0

### Nouveautés

- **Interface refaite** : colonne de fer, papier ou charbon, braise réservée à ce qui compte. Règles écrites dans `DESIGN.md`.
- **On voit qui parle** : chaque agent a sa tête en pixel art, la même dans le fil, le plan, l'équipe et la forge. Quand il termine : « codeur a fini en 2 min ».
- **Fil plus court** : les appels d'outils tiennent sur une ligne dépliable, les longs rapports des agents sont repliés, le coût détaillé s'ouvre à la fin de chaque échange.
- **Accords** : la demande s'affiche au-dessus de la saisie dans toutes les vues ; on répond aussi depuis la forge.
- **Changements** : code coloré selon le langage, numéros de ligne.
- **Équipe** dans le panneau de droite : modèle, tâches, coût, et ce que chaque agent fait en ce moment.
- Réponses des agents mises en forme en markdown.
- Pull et push depuis l'historique git, avec le nombre de commits d'avance et de retard.
- Polices embarquées : la page ne charge plus rien depuis internet.

### Corrections

- **Coûts** : chaque échange comptait le coût de toute la conversation, donc les totaux étaient gonflés et le plafond pouvait se déclencher à tort. Le coût affiché est maintenant celui de l'échange, y compris dans l'historique déjà enregistré.
- Lire plus haut dans le fil n'est plus interrompu par les nouveaux messages.

## 0.4.1

### Nouveautés

- **Moins d'usage Claude** : un échange minimal passe d'environ 32 000 à 13 500 jetons de contexte par tour, et un petit agent coûte quelques centimes au lieu de 0,10 à 0,20 $.
  - Un modèle par agent : l'explorateur, le relecteur, le testeur et l'agent git sur Haiku ; le codeur et le design sur Sonnet.
  - L'agent principal tourne sur Sonnet par défaut. Deux sélecteurs à côté du plafond : **Modèle** (Sonnet, Opus, Haiku) et **Effort** (bas, normal, élevé), retenus par la page.
  - Il répond seul aux demandes courtes, sans plan ni agent : chaque agent lancé repart d'un contexte vide.
  - Seuls les outils utiles aux agents sont chargés, et les connecteurs personnels (Slack, Gmail, Notion…) ne le sont plus : ils alourdissaient chaque tour et n'ont rien à faire dans un atelier de code.

### Corrections

- Les agents ne peuvent plus appeler les connecteurs personnels de l'utilisateur.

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
