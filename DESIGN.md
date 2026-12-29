# Design de Forge

Un outil de travail : on lit ce que font les agents, on décide, on relance. Le décor se tait, l'état se voit.

## Identité : fer, braise et papier

- **Fer** : la colonne de gauche est sombre et brune dans les deux thèmes. Le reste est du papier (clair) ou du charbon (sombre).
- **Braise** : la seule couleur forte. Trois usages, pas un de plus : l'action principale, la sélection, ce qui est vivant ou attend une réponse.
- **Têtes en pixel art** : la signature. `Scene.portrait(nom)` donne la tête d'un agent ; elle dit qui parle, partout (fil, plan, équipe, accords, bilan). Afficher en multiples de 14 px (28, 42, 56).
- **Caractères** : Bricolage Grotesque pour toute l'interface. IBM Plex Mono pour le code, les chemins, les commandes et les branches, rien d'autre.

## Règles

- Variables CSS en tête de `forge.css` : tailles `--t-*`, espaces `--e*` (4, 8, 12, 16, 24, 32), rayons `--r*` (4, 6, 10). Pas de valeur en dur.
- Texte posé sur braise : `--bouton` et `--sur-braise`. Texte couleur braise : `--braise-texte`. Contraste d'au moins 4,5.
- Libellés en minuscules normales. Pas de petites capitales espacées, pas de `·` ni de tiret long comme séparateur.
- Icônes : `icone("nom")` (`forge-icones.js`), un seul trait de 1,5 sur une grille de 16. Pas de caractère ni d'émoji à la place d'une icône.
- Pas de halo, pas de dégradé, pas de barre de couleur sur le côté d'un bloc, pas de boutons en pilule, pas de carte dans une carte.
- Ne pas répéter une information déjà à l'écran. Un état vide dit ce qui apparaîtra là, en une phrase.
- Mobile : aucune zone cliquable sous 44 px, aucun défilement horizontal de la page.

## Le fil, par ordre d'importance

1. Une demande d'accord : fixe au-dessus de la saisie, dans toutes les vues.
2. La réponse de l'agent principal, en taille normale.
3. Les relais (« principal confie à codeur », « codeur a fini en 2 min »).
4. Les rapports des autres agents, plus discrets et repliés s'ils sont longs.
5. Les appels d'outils : une seule ligne vivante, dépliable.

## Mouvement

- Animer seulement un changement d'état. Rien sur ce qu'on fait cent fois par jour (palette, onglets).
- `transform` et `opacity`, courbe `--sortie`, 120 à 250 ms. Pression sur un bouton : `scale(0.97)`.
- `prefers-reduced-motion` : plus de déplacement ni de clignotement.
