// Historique git en graphe, façon client git : une voie par branche, des courbes aux fusions.
"use strict";

const Graphe = (() => {
  // Au toucher, les lignes font 40 px (zone cliquable) ; la hauteur sert aussi au dessin des voies.
  const PAS = 14, LIGNE = matchMedia("(max-width: 760px), (pointer: coarse)").matches ? 40 : 30, MILIEU = LIGNE / 2, MARGE = 9;
  const COULEURS = ["var(--braise)", "#d9b44a", "#5f9bd1", "#c96a8a", "#6fb77a", "#a68cd9", "#4fb3aa", "#c99a6a"];
  const couleur = (i) => COULEURS[i % COULEURS.length];
  const x = (i) => MARGE + i * PAS;
  const echapper = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function trait(x1, y1, x2, y2, c) {
    if (x1 === x2) return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}"/>`;
    const ym = (y1 + y2) / 2;
    return `<path d="M${x1} ${y1} C${x1} ${ym} ${x2} ${ym} ${x2} ${y2}" stroke="${c}"/>`;
  }

  function svg(c, largeur, tete) {
    let s = "";
    for (const [i, j] of c.haut) s += trait(x(i), 0, x(j), MILIEU, couleur(i === j ? i : i));
    for (const [i, j] of c.bas) s += trait(x(i), MILIEU, x(j), LIGNE, couleur(j));
    const cx = x(c.voie);
    const fusion = c.parents.length > 1;
    s += tete
      ? `<circle cx="${cx}" cy="${MILIEU}" r="5.5" fill="var(--fond)" stroke="var(--braise)" stroke-width="2.5"/><circle cx="${cx}" cy="${MILIEU}" r="2" fill="var(--braise)"/>`
      : `<circle cx="${cx}" cy="${MILIEU}" r="${fusion ? 3 : 4}" fill="${fusion ? "var(--fond)" : couleur(c.voie)}" stroke="${couleur(c.voie)}" stroke-width="2"/>`;
    return `<svg class="voies" width="${largeur}" height="${LIGNE}" viewBox="0 0 ${largeur} ${LIGNE}" aria-hidden="true">${s}</svg>`;
  }

  function etiquette(ref) {
    const genres = { tete: "✓ ", locale: "", distante: "", etiquette: "◆ ", detachee: "" };
    return `<span class="ref ref-${ref.genre}" title="${ref.genre === "distante" ? "branche distante" : ref.genre === "etiquette" ? "étiquette" : "branche locale"}">${genres[ref.genre] || ""}${echapper(ref.nom)}</span>`;
  }

  function sujet(texte) {
    const m = texte.match(/^(\[[^\]]+\]|[a-z]+(?:\([^)]*\))?!?:)\s*(.*)$/);
    return m ? `<b>${echapper(m[1])}</b> ${echapper(m[2])}` : echapper(texte);
  }

  function rendre(liste, donnees, { ilYa, ouvrir }) {
    const largeur = MARGE * 2 + PAS * Math.max(1, ...donnees.commits.map((c) => Math.max(c.voie, ...c.haut.flat(), ...c.bas.flat()) + 1)) - PAS;
    liste.innerHTML = "";
    liste.style.setProperty("--largeur-voies", `${Math.min(largeur, 220)}px`);
    liste.style.setProperty("--hauteur-ligne", `${LIGNE}px`);
    for (const c of donnees.commits) {
      const tete = c.refs.some((r) => r.genre === "tete" || r.genre === "detachee");
      const li = document.createElement("li");
      li.className = "commit" + (tete ? " tete" : "") + (c.parents.length > 1 ? " fusion" : "");
      li.innerHTML = `<button type="button" class="ligne-commit" aria-expanded="false">
          <span class="cadre-voies">${svg(c, largeur, tete)}</span>
          <span class="texte-commit">${c.refs.map(etiquette).join("")}<span class="sujet">${sujet(c.sujet)}</span></span>
          <span class="meta-commit mono" title="${echapper(c.auteur)} · ${new Date(c.date * 1000).toLocaleString("fr-FR")}">${echapper(c.court)} · ${ilYa(c.date).replace("il y a ", "")}</span>
        </button>`;
      li.querySelector("button").addEventListener("click", () => ouvrir(li, c));
      liste.appendChild(li);
    }
    if (!donnees.commits.length) liste.innerHTML = '<li class="vide">Aucun commit pour l\'instant.</li>';
  }

  function detail(li, c, d) {
    li.querySelector(".detail-commit")?.remove();
    const el = document.createElement("div");
    el.className = "detail-commit";
    const colonnes = [...new Set(c.bas.map(([, j]) => j))];
    const voies = `<svg class="voies-continues" width="${MARGE * 2 + PAS * 12}" height="100%" aria-hidden="true">${colonnes.map((j) => `<line x1="${x(j)}" y1="0" x2="${x(j)}" y2="100%" stroke="${couleur(j)}"/>`).join("")}</svg>`;
    el.innerHTML = voies + `<pre class="message-commit">${echapper(d.message)}</pre>
      <p class="mono discret petit">${echapper(c.hash)} · ${echapper(c.auteur)} · ${new Date(c.date * 1000).toLocaleString("fr-FR")}</p>
      <ul class="fichiers-commit">${d.fichiers.slice(0, 25).map((f) => `<li><span class="chemin">${echapper(f.chemin)}</span><span class="plus">+${f.ajouts}</span><span class="moins">−${f.suppressions}</span></li>`).join("")}${d.fichiers.length > 25 ? `<li class="discret">… et ${d.fichiers.length - 25} autres fichiers</li>` : ""}</ul>`;
    li.appendChild(el);
  }

  return { rendre, detail };
})();

window.Graphe = Graphe;
