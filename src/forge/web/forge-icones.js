// Icônes de Forge : dessinées sur une grille de 16, un seul trait (1,5), couleur du texte.
// Dans le HTML : <span data-icone="branche"></span> ; dans le JS : icone("branche").
"use strict";

const TRACES = {
  menu: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11",
  fermer: "M4 4l8 8M12 4l-8 8",
  branche: "M4.5 5.5v5M4.5 10.5c0-3 7-1.5 7-5M6 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM6 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM13 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z",
  actualiser: "M13 8a5 5 0 1 1-1.5-3.5L13 6M13 2.8V6H9.8",
  plus: "M8 3v10M3 8h10",
  points: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  auto: "M8 2.5a5.5 5.5 0 1 0 0 11zM8 2.5a5.5 5.5 0 0 1 0 11M10.5 4v8",
  clair: "M10.8 8a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0zM8 1.5v1.2M8 13.3v1.2M1.5 8h1.2M13.3 8h1.2M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9",
  sombre: "M13.3 9.6A5.6 5.6 0 0 1 6.4 2.7a5.6 5.6 0 1 0 6.9 6.9z",
  envoyer: "M8 13V3M3.8 7.2 8 3l4.2 4.2",
  recevoir: "M8 3v10M3.8 8.8 8 13l4.2-4.2",
  coche: "M3 8.5l3.2 3.2L13 4.8",
  chercher: "M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM10 10l3.5 3.5",
  chevron: "M6 3.5 10.5 8 6 12.5",
  etiquette: "M2.5 2.5h5l6 6-5 5-6-6zM5.2 5.2h.01",
  retour: "M3 6.5h6.5a3.5 3.5 0 0 1 0 7H6M5.8 3.5 2.8 6.5l3 3",
  arreter: "M4.5 4.5h7v7h-7z",
  panneau: "M2.5 3h11v10h-11zM9.5 3v10",
  regles: "M4 2.5h6l2.5 2.5v8.5H4zM6.2 7h4M6.2 9.8h4",
  corbeille: "M3 4.5h10M6.2 4.5V3h3.6v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5",
  reglages: "M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6M11.5 5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM7.5 11a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z",
  parametres: "M6.7 1.9h2.6l.4 1.7 1.2.7 1.7-.5 1.3 2.2-1.3 1.3v1.4l1.3 1.3-1.3 2.2-1.7-.5-1.2.7-.4 1.7H6.7l-.4-1.7-1.2-.7-1.7.5L2.1 10l1.3-1.3V7.3L2.1 6l1.3-2.2 1.7.5 1.2-.7zM9.9 8a1.9 1.9 0 1 1-3.8 0 1.9 1.9 0 0 1 3.8 0z",
  copier: "M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3",
  attention: "M8 2.5 14 13H2zM8 6.5v3M8 11.3h.01",
};

function icone(nom, classe = "") {
  return `<svg class="icone ${classe}" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="${TRACES[nom] || ""}"/></svg>`;
}
for (const el of document.querySelectorAll("[data-icone]")) el.outerHTML = icone(el.dataset.icone);
