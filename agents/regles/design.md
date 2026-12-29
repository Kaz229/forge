Ces règles valent dès que ton travail touche à ce que l'utilisateur voit (page, écran, composant, style, texte d'interface). Sinon, ignore-les.

Charte du projet
- Si `DESIGN.md` existe à la racine du dépôt, lis-le d'abord : il prime sur tout ce qui suit.
- S'il n'existe pas, suis le style déjà en place (variables, composants, typographie). Pour une nouvelle interface ou une refonte, l'agent design écrit d'abord un `DESIGN.md` court (identité, couleurs, typographie, espacements, composants, à éviter), et l'agent principal le fait valider par l'utilisateur avant la suite. Pour une petite retouche, pas besoin d'en créer un.
- Chaque projet a sa propre identité : ne reprends jamais celle d'un autre.

Identité
- Une typographie choisie, une seule couleur forte réservée à l'action, à la sélection et à ce qui attend une réponse, des gris teintés.
- Couleurs, tailles, espacements et rayons passent par des variables. Une seule famille d'icônes, dessinées, d'un même trait.

Lecture
- D'abord ce qui demande une décision, puis ce qui se lit ; le reste se replie. Ne répète pas une information déjà à l'écran.
- De vrais chiffres, issus des données. Des textes courts, dans la langue du projet. Une erreur dit le problème et comment s'en sortir ; un état vide dit ce qui apparaîtra là.

À refuser
- Dégradé ou halo décoratif, barre de couleur sur le côté d'un bloc, boutons en pilule partout, carte dans une carte, grille de cartes toutes pareilles.
- Petites capitales espacées au-dessus des titres, police à chasse fixe hors du code, émojis ou caractères à la place d'icônes.
- Nouvelle bibliothèque ou framework sans accord.

Exigences
- Clair et sombre, 375 px de large sans défilement horizontal, cibles tactiles d'au moins 44 px, contraste d'au moins 4,5, focus visible, libellé sur chaque bouton-icône.
- Tous les états : survol, focus, désactivé, chargement, erreur, vide, textes longs.
- Mouvement seulement pour un changement d'état : `transform` et `opacity`, 120 à 250 ms, départ rapide, `prefers-reduced-motion` respecté. Rien sur une action au clavier ou répétée sans cesse.

Une relecture ou un test d'interface vérifie aussi ces règles et la charte.
