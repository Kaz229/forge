// Forge : page unique. Dépôts à gauche, atelier au centre, changements / retours / garde-fous à droite.
"use strict";

const $ = (s, racine = document) => racine.querySelector(s);
const $$ = (s, racine = document) => [...racine.querySelectorAll(s)];

const etat = {
  depots: [], equipe: [], outils: [], modeles: [], racine: "",
  usage: new Map(),          // fenêtre → dernière info d'usage Claude
  courant: null,             // id du dépôt ouvert
  ws: null, travail: false, rejeu: false,
  compteurs: null, actifs: new Map(), points: [],
  plan: null,                // dernier plan affiché (élément)
  ongletDroit: "changements",
  vueCentre: "fil",
  synchro: { donnees: null, chargement: false, action: null, message: null, demande: 0 },
  signatureEquipe: "",
  charge: false, erreurServeur: false, nbActifs: 0,
};
const OUTILS_ECRITURE = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const PROTEGEES = ["main", "master"];

// ——— Utilitaires ———
const echapper = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dollars = (n) => `${fmt.format(n || 0)} $`;
const plusTard = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function ilYa(secondes) {
  if (!secondes) return "aucun commit";
  const d = Date.now() / 1000 - secondes;
  if (d < 3600) return `il y a ${Math.max(1, Math.round(d / 60))} min`;
  if (d < 86400) return `il y a ${Math.round(d / 3600)} h`;
  if (d < 86400 * 30) return `il y a ${Math.round(d / 86400)} j`;
  return new Date(secondes * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

function dansCombien(secondes) {
  if (!secondes) return "";
  const d = secondes - Date.now() / 1000;
  if (d <= 0) return "remise à zéro en cours";
  if (d < 3600) return `repart dans ${Math.ceil(d / 60)} min`;
  if (d < 86400) return `repart dans ${Math.floor(d / 3600)} h ${String(Math.floor((d % 3600) / 60)).padStart(2, "0")}`;
  return "repart " + new Date(secondes * 1000).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" });
}

function toast(texte, erreur = false) {
  const el = document.createElement("div");
  el.className = "toast" + (erreur ? " erreur" : "");
  el.textContent = texte;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), erreur ? 6000 : 3500);
}

async function api(methode, url, corps) {
  const r = await fetch(url, {
    method: methode,
    headers: corps ? { "Content-Type": "application/json" } : {},
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const donnees = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(donnees.detail || `Erreur ${r.status}`);
  return donnees;
}

// ——— Thème ———
const THEMES = { auto: "automatique", clair: "clair", sombre: "sombre" };
function appliquerTheme(theme) {
  if (!THEMES[theme]) theme = "auto";
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("forge-theme", theme);
  $("#theme-libelle").textContent = `Thème : ${THEMES[theme]}`;
  $("#theme").title = "Cliquer pour changer de thème";
  $("#theme-icone").textContent = theme === "auto" ? "◐" : theme === "clair" ? "☀" : "☾";
}
function themeSuivant() {
  const ordre = Object.keys(THEMES);
  appliquerTheme(ordre[(ordre.indexOf(document.documentElement.dataset.theme) + 1) % ordre.length]);
}

// ——— Tiroirs et panneau droit ———
const ecranMoyen = () => matchMedia("(max-width: 1180px)").matches;
let declencheurTiroir = null;
function ouvrirTiroir(cote) {
  declencheurTiroir = document.activeElement;
  document.body.classList.add(`tiroir-${cote}`);
  $("#voile").hidden = false;
  // Tant qu'un tiroir est ouvert, le reste de la page n'est ni cliquable ni atteignable au clavier.
  $("#centre").inert = true;
  $(cote === "gauche" ? "#droite" : "#gauche").inert = true;
  majBoutonChangements();
  requestAnimationFrame(() => $(`#${cote} .fermer-tiroir`)?.focus());
}
function fermerTiroirs() {
  const etaitOuvert = document.body.classList.contains("tiroir-gauche") || document.body.classList.contains("tiroir-droite");
  document.body.classList.remove("tiroir-gauche", "tiroir-droite");
  $("#voile").hidden = true;
  for (const id of ["#centre", "#gauche", "#droite"]) $(id).inert = false;
  majBoutonChangements();
  if (etaitOuvert && declencheurTiroir?.isConnected) declencheurTiroir.focus();
  declencheurTiroir = null;
}

// ——— Menu « … » (clavier : flèches, Début, Fin, Échap, Tab) ———
const menuBouton = $("#menu-bouton"), menuBarre = $("#menu-barre");
const elementsMenu = () => $$('[role="menuitem"]:not(:disabled)', menuBarre);
function ouvrirMenu(dernier = false) {
  menuBarre.hidden = false;
  menuBouton.setAttribute("aria-expanded", "true");
  const l = elementsMenu();
  (dernier ? l[l.length - 1] : l[0])?.focus();
}
function fermerMenu(rendreFocus = false) {
  if (menuBarre.hidden) return;
  menuBarre.hidden = true;
  menuBouton.setAttribute("aria-expanded", "false");
  if (rendreFocus) menuBouton.focus();
}
menuBouton.addEventListener("click", () => (menuBarre.hidden ? ouvrirMenu() : fermerMenu()));
menuBouton.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); ouvrirMenu(); }
  if (e.key === "ArrowUp") { e.preventDefault(); ouvrirMenu(true); }
});
menuBarre.addEventListener("keydown", (e) => {
  const l = elementsMenu(), i = l.indexOf(document.activeElement);
  const aller = (n) => { e.preventDefault(); l[(n + l.length) % l.length]?.focus(); };
  if (e.key === "ArrowDown") aller(i + 1);
  else if (e.key === "ArrowUp") aller(i - 1);
  else if (e.key === "Home") aller(0);
  else if (e.key === "End") aller(l.length - 1);
  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fermerMenu(true); }
  else if (e.key === "Tab") fermerMenu();
});
menuBarre.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && !b.hasAttribute("data-garder")) fermerMenu(); });
document.addEventListener("click", (e) => { if (!e.target.closest(".menu-barre")) fermerMenu(); });
function montrerDroite(onglet) {
  if (onglet) choisirOnglet(onglet);
  if (ecranMoyen()) ouvrirTiroir("droite");
  else {
    document.body.classList.remove("sans-droite");
    localStorage.setItem("forge-droite", "1");
  }
  majBoutonChangements();
}
function basculerDroite() {
  if (ecranMoyen()) return document.body.classList.contains("tiroir-droite") ? fermerTiroirs() : montrerDroite();
  const cache = document.body.classList.toggle("sans-droite");
  localStorage.setItem("forge-droite", cache ? "0" : "1");
  majBoutonChangements();
}
function majBoutonChangements() {
  const visible = ecranMoyen() ? document.body.classList.contains("tiroir-droite") : !document.body.classList.contains("sans-droite");
  $("#voir-changements").classList.toggle("actif", visible);
}
function choisirOnglet(nom) {
  etat.ongletDroit = nom;
  $$("#droite .onglet").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.onglet === nom)));
  $$("#droite .panneau").forEach((p) => { p.hidden = p.id !== `p-${nom}`; });
  if (nom === "garde") simuler();
}

// ——— Dépôts ———
const SEUIL_RECENT = 30 * 86400; // un dépôt est « récent » s'il a un commit de moins de 30 jours ou des fichiers modifiés
const pluriel = (n, mot) => `${mot}${n > 1 ? "s" : ""}`;
function nbAgentsAuTravail() { return [...etat.actifs.values()].filter((n) => n > 0).length; }

function ligneDepot(d) {
  const li = document.createElement("li");
  const modifs = d.modifs ? `<span class="modifs mono">${d.modifs} modif${d.modifs > 1 ? "s" : ""}</span>` : "";
  // L'API ne donne que « travaille ou non » : le nombre d'agents n'est connu que pour le dépôt ouvert.
  const n = d.id === etat.courant ? nbAgentsAuTravail() : 0;
  const travail = d.travaille ? `<span class="au-travail">${n ? `${n} ${pluriel(n, "agent")} au travail` : "au travail"}</span> · ` : "";
  li.innerHTML = `<button type="button" aria-current="${d.id === etat.courant}" title="${echapper(d.id)}\n${echapper(d.chemin || "")}">
      <span class="depot-nom">${d.travaille ? '<span class="forge-active" aria-hidden="true"></span>' : ""}<span class="nom">${echapper(d.id)}</span></span>${modifs}
      <span class="depot-meta mono">${travail}${echapper(d.branche)} · ${ilYa(d.date_commit)}</span>
    </button>`;
  li.querySelector("button").addEventListener("click", () => choisir(d.id));
  return li;
}

function afficherDepots() {
  const liste = $("#liste-depots");
  if (!etat.charge) return; // le squelette du HTML reste en place
  liste.setAttribute("aria-busy", "false");
  const filtre = $("#filtre").value.trim().toLowerCase();
  liste.innerHTML = "";
  $("#nb-depots").textContent = etat.erreurServeur ? "" : etat.depots.length;
  if (etat.erreurServeur) {
    liste.innerHTML = '<li class="vide">Le serveur ne répond pas.<br>Relance Forge puis recharge la page.</li>';
    return;
  }
  const visibles = etat.depots.filter((d) => !filtre || d.id.toLowerCase().includes(filtre));
  const maintenant = Date.now() / 1000;
  const groupes = [
    { cle: "en-cours", titre: "En cours", depots: visibles.filter((d) => d.travaille) },
    { cle: "recents", titre: "Récents", depots: visibles.filter((d) => !d.travaille && (d.modifs || (d.date_commit && maintenant - d.date_commit < SEUIL_RECENT))) },
    { cle: "autres", titre: "Autres", depots: visibles.filter((d) => !d.travaille && !(d.modifs || (d.date_commit && maintenant - d.date_commit < SEUIL_RECENT))) },
  ];
  for (const g of groupes) {
    if (!g.depots.length) continue;
    const section = document.createElement("li");
    section.className = `groupe-depots ${g.cle}`;
    section.innerHTML = `<div class="titre-groupe"><span>${g.titre}</span><span>${g.depots.length}</span></div><ul></ul>`;
    g.depots.forEach((d) => $("ul", section).appendChild(ligneDepot(d)));
    liste.appendChild(section);
  }
  if (!visibles.length) liste.innerHTML = `<li class="vide">Aucun dépôt ${filtre ? "ne correspond" : "trouvé"}.</li>`;
}

function majEnteteDepot() {
  const d = etat.depots.find((x) => x.id === etat.courant);
  if (!d) return;
  $("#nom-depot .texte-nom").textContent = d.nom;
  $("#nom-depot").title = `${d.nom}\n${d.chemin}`;
  const branche = $("#branche-depot");
  branche.hidden = false;
  branche.textContent = `⎇ ${d.branche}`;
  branche.classList.toggle("protegee", PROTEGEES.includes(d.branche));
  branche.title = PROTEGEES.includes(d.branche) ? `Branche protégée : les agents créeront une branche avant d'écrire (${d.branche})` : `Branche ${d.branche}`;
}

// ——— Usage Claude ———
const FENETRES = { five_hour: "Session (5 h)", seven_day: "Semaine", seven_day_opus: "Semaine · Opus", seven_day_sonnet: "Semaine · Sonnet", overage: "Dépassement" };
function afficherUsage() {
  if (!etat.usage.size) return;
  const zone = $("#jauges");
  zone.innerHTML = "";
  const ordre = Object.keys(FENETRES);
  const fenetres = [...etat.usage.values()].sort((a, b) => ordre.indexOf(a.fenetre) - ordre.indexOf(b.fenetre));
  for (const u of fenetres) {
    const pct = u.utilisation == null ? null : Math.round(u.utilisation * 100);
    const alerte = u.statut === "rejected" || (pct ?? 0) >= 80;
    const el = document.createElement("div");
    el.className = "jauge" + (alerte ? " alerte" : "");
    el.innerHTML = `
      <div class="jauge-tete"><span>${echapper(FENETRES[u.fenetre] || u.fenetre)}</span>
        <b>${pct == null ? (u.statut === "rejected" ? "épuisé" : "ok") : `${pct} %`}</b></div>
      ${pct == null ? "" : `<div class="jauge-barre"><span style="width:${Math.min(100, pct)}%"></span></div>`}
      <div class="jauge-pied">${pct == null ? "" : `reste ${Math.max(0, 100 - pct)} % · `}${dansCombien(u.reinitialisation)}</div>`;
    zone.appendChild(el);
  }
}

// ——— Équipe ———
function afficherEquipe() {
  const zone = $("#equipe");
  zone.innerHTML = "";
  const cpt = etat.compteurs?.parAgent || {};
  const puce = (nom, description, membre) => {
    const el = document.createElement(membre ? "button" : "span");
    if (membre) el.type = "button";
    el.className = "membre" + ((etat.actifs.get(nom) || 0) > 0 ? " actif" : "");
    el.title = membre ? `${description}\n(cliquer pour modifier)` : description;
    const c = cpt[nom];
    const infos = c ? `<span class="cout">${c.deleg ? `×${c.deleg} · ` : ""}${dollars(c.cout)}</span>` : "";
    const projet = membre?.portee === "projet" ? '<span class="etiquette-projet">projet</span>' : "";
    el.innerHTML = `<span class="voyant"></span>${echapper(nom)}${projet}${infos}`;
    if (membre) el.addEventListener("click", () => ouvrirEditeur(membre));
    zone.appendChild(el);
  };
  puce("principal", "Reçoit ta demande, la découpe et la répartit.", null);
  for (const m of etat.equipe) puce(m.nom, m.description, m);
  const ajout = document.createElement("button");
  ajout.type = "button";
  ajout.className = "membre ajout";
  ajout.textContent = "+ agent";
  ajout.addEventListener("click", () => ouvrirEditeur(null));
  zone.appendChild(ajout);
  remplirSimulateur();
  const actifs = nbAgentsAuTravail();
  const total = etat.equipe.length + 1;
  const bascule = $("#equipe-bascule");
  $("#equipe-compte").textContent = total;
  bascule.classList.toggle("actif", actifs > 0);
  bascule.setAttribute("aria-label", `Équipe : ${total} ${pluriel(total, "agent")}${actifs ? `, ${actifs} au travail` : ""}`);
  majIndiceEquipe();
  if (actifs !== etat.nbActifs) { etat.nbActifs = actifs; afficherDepots(); }
  const signature = etat.equipe.map((m) => `${m.nom}:${m.portee}`).join(",");
  if (signature !== etat.signatureEquipe) { etat.signatureEquipe = signature; Scene.equipe(etat.equipe); }
}

// Un fondu à droite signale que la rangée défile.
function majIndiceEquipe() {
  const z = $("#equipe");
  z.classList.toggle("deborde", z.scrollWidth - z.clientWidth - z.scrollLeft > 4);
}
$("#equipe").addEventListener("scroll", majIndiceEquipe, { passive: true });
new ResizeObserver(majIndiceEquipe).observe($("#equipe"));
$("#equipe-bascule").addEventListener("click", () => {
  const replie = $("#equipe").classList.toggle("replie");
  $("#equipe-bascule").setAttribute("aria-expanded", String(!replie));
});

function marquer(agent, actif) {
  etat.actifs.set(agent, Math.max(0, (etat.actifs.get(agent) || 0) + (actif ? 1 : -1)));
}

// ——— Éditeur d'agent ———
let enEdition = null;
let vueEditeur = "formulaire";

function versMarkdown(d) {
  const lignes = ["---", `description: ${d.description.replace(/\s+/g, " ").trim()}`];
  if (d.outils.length) lignes.push(`outils: ${d.outils.join(", ")}`);
  if (d.modele && d.modele !== "inherit") lignes.push(`modele: ${d.modele}`);
  return [...lignes, "---", d.consignes.trim(), ""].join("\n");
}
function depuisMarkdown(texte) {
  const d = { description: "", outils: [], modele: "inherit", consignes: texte.trim() };
  const m = texte.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return d;
  for (const ligne of m[1].split("\n")) {
    const [cle, ...reste] = ligne.split(":");
    const valeur = reste.join(":").trim();
    if (cle.trim() === "description") d.description = valeur;
    if (cle.trim() === "outils") d.outils = valeur.split(",").map((o) => o.trim()).filter(Boolean);
    if (cle.trim() === "modele") d.modele = valeur || "inherit";
  }
  d.consignes = m[2].trim();
  return d;
}
function lireFormulaire() {
  const f = $("#form-agent");
  return {
    nom: f.nom.value.trim().toLowerCase(),
    portee: f.portee.value,
    description: f.description.value,
    consignes: f.consignes.value,
    modele: f.modele.value,
    outils: $$("#choix-outils input:checked").map((i) => i.value),
  };
}
function remplirFormulaire(d) {
  const f = $("#form-agent");
  f.description.value = d.description || "";
  f.consignes.value = d.consignes || "";
  f.modele.value = etat.modeles.includes(d.modele) ? d.modele : "inherit";
  $$("#choix-outils input").forEach((i) => { i.checked = (d.outils || []).includes(i.value); });
}
function vueAgent(vue) {
  if (vue === vueEditeur) return;
  if (vue === "markdown") $("#markdown-agent").value = versMarkdown(lireFormulaire());
  else remplirFormulaire(depuisMarkdown($("#markdown-agent").value));
  vueEditeur = vue;
  $$("#editeur .onglet").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.vue === vue)));
  $("#vue-formulaire").hidden = vue !== "formulaire";
  $("#vue-markdown").hidden = vue !== "markdown";
}

function ouvrirEditeur(membre) {
  enEdition = membre;
  vueEditeur = "formulaire";
  const f = $("#form-agent");
  f.reset();
  $("#titre-editeur").textContent = membre ? `Agent ${membre.nom}` : "Nouvel agent";
  f.nom.value = membre ? membre.nom : "";
  f.nom.readOnly = !!membre;
  f.portee.value = membre ? membre.portee : "commune";
  f.portee.disabled = !!membre;
  f.portee.querySelector('[value="projet"]').disabled = !etat.courant;
  f.portee.querySelector('[value="projet"]').textContent = etat.courant ? `Propre à ${etat.courant}` : "Propre à un dépôt (ouvre-en un)";
  f.modele.innerHTML = etat.modeles.map((m) => `<option value="${m}">${m === "inherit" ? "comme l'agent principal" : m}</option>`).join("");
  $("#choix-outils").innerHTML = etat.outils.map((o) => `<label><input type="checkbox" value="${o}">${o}</label>`).join("");
  remplirFormulaire(membre || { modele: "inherit", outils: [] });
  $("#nom-fichier").textContent = `${membre ? membre.nom : "agent"}.md`;
  $$("#editeur .onglet").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.vue === "formulaire")));
  $("#vue-formulaire").hidden = false;
  $("#vue-markdown").hidden = true;
  $("#supprimer-agent").hidden = !membre;
  $("#erreur-agent").hidden = true;
  $("#editeur").showModal();
}

async function enregistrerAgent(e) {
  e.preventDefault();
  const d = lireFormulaire();
  const corps = { ...d, depot: etat.courant };
  if (vueEditeur === "markdown") corps.markdown = $("#markdown-agent").value;
  try {
    const r = enEdition
      ? await api("PUT", `/api/agents/${encodeURIComponent(enEdition.nom)}`, { ...corps, portee: enEdition.portee })
      : await api("POST", "/api/agents", corps);
    etat.equipe = r.equipe;
    afficherEquipe();
    $("#editeur").close();
    toast(enEdition ? `Agent ${enEdition.nom} enregistré` : `Agent ${d.nom} ajouté à l'équipe`);
  } catch (err) {
    $("#erreur-agent").textContent = err.message;
    $("#erreur-agent").hidden = false;
  }
}

async function supprimerAgent() {
  if (!enEdition || !confirm(`Supprimer l'agent « ${enEdition.nom} » ? Son fichier sera effacé.`)) return;
  try {
    const parametres = new URLSearchParams({ portee: enEdition.portee });
    if (etat.courant) parametres.set("depot", etat.courant);
    const r = await api("DELETE", `/api/agents/${encodeURIComponent(enEdition.nom)}?${parametres}`);
    etat.equipe = r.equipe;
    afficherEquipe();
    $("#editeur").close();
    toast(`Agent ${enEdition.nom} supprimé`);
  } catch (err) {
    $("#erreur-agent").textContent = err.message;
    $("#erreur-agent").hidden = false;
  }
}

// ——— Compteurs ———
function compteursVides() { return { cout: 0, deleg: 0, duree: null, parAgent: {} }; }
function compteurAgent(nom) { return (etat.compteurs.parAgent[nom] ||= { deleg: 0, cout: 0, jetons: 0 }); }
function afficherCompteurs() {
  const c = etat.compteurs || compteursVides();
  const lis = etat.plan ? $$("li", etat.plan) : [];
  const valeurs = {
    cout: c.cout > 0 ? dollars(c.cout) : null,
    deleg: c.deleg > 0 ? String(c.deleg) : null,
    duree: c.duree == null ? null : `${Math.round(c.duree / 1000)} s`,
    taches: lis.length ? `${lis.filter((l) => l.dataset.etat === "fait").length}/${lis.length}` : null,
  };
  for (const [cle, v] of Object.entries(valeurs)) {
    $(`#ind-${cle}`).hidden = v == null;
    if (v != null) $(`#cpt-${cle}`).textContent = v;
  }
  $("#indicateurs").hidden = Object.values(valeurs).every((v) => v == null);
}

// ——— Fil ———
function ajouter(noeud) {
  $("#fil .accueil")?.remove();
  $("#fil").appendChild(noeud);
  if (!etat.rejeu) defiler();
  return noeud;
}
function defiler() { const f = $("#fil"); f.scrollTop = f.scrollHeight; }
function bulle(classe, qui, html) {
  const el = document.createElement("div");
  el.className = `bulle ${classe}`;
  el.innerHTML = (qui ? `<div class="qui">${echapper(qui)}</div>` : "") + html;
  return ajouter(el);
}
function ligne(classe, etiquette, detail) {
  const el = document.createElement("div");
  el.className = `ligne ${classe}`;
  el.innerHTML = `<span class="etiquette">${echapper(etiquette)}</span><span class="detail" title="${echapper(detail)}">${echapper(detail)}</span>`;
  return ajouter(el);
}

// Filet : si le moteur markdown lève une exception, le texte s'affiche échappé, en brut,
// plutôt que de casser `recevoir` (et tout le rejeu de l'historique).
function markdownSur(texte) {
  try { return Markdown.rendre(texte); } catch (e) {
    console.error("rendu markdown", e);
    return `<p>${echapper(texte).replace(/\n/g, "<br>")}</p>`;
  }
}
function markdownEnLigneSur(texte) {
  try { return Markdown.enLigne(texte); } catch (e) {
    console.error("rendu markdown", e);
    return echapper(texte);
  }
}

function afficherPlan(ev) {
  $$(".plan .lancer").forEach((b) => b.remove()); // un seul plan en attente à la fois
  const el = document.createElement("div");
  el.className = "carte plan";
  el.innerHTML = `<h4>${ev.propose ? "Plan proposé" : "Plan"} · ${ev.taches.length} tâche${ev.taches.length > 1 ? "s" : ""}</h4>
    <ol>${ev.taches.map((t) => `<li data-id="${t.id}" data-etat="${t.etat}"><span class="etat"></span>
      <span class="qui-tache">${echapper(t.agent)}</span><span class="quoi">${markdownEnLigneSur(t.tache)}</span></li>`).join("")}</ol>`;
  if (ev.propose) {
    const zone = document.createElement("div");
    zone.className = "lancer";
    zone.innerHTML = `<button type="button" class="bouton-braise">Lancer ce plan</button><span class="discret petit">ou écris ce qu'il faut changer</span>`;
    zone.querySelector("button").addEventListener("click", () => {
      if (envoyerTexte("Lance le plan.", false)) $("h4", el).textContent = `Plan lancé · ${ev.taches.length} tâche${ev.taches.length > 1 ? "s" : ""}`;
    });
    el.appendChild(zone);
  }
  etat.plan = el;
  ajouter(el);
}

function afficherAccord(ev) {
  const el = document.createElement("div");
  el.className = "carte accord-bloc";
  el.dataset.id = ev.id;
  el.innerHTML = `<p><strong>${echapper(ev.agent)}</strong> demande ton accord : ${echapper(ev.raison)}</p>
    <pre class="bloc-code">${echapper(ev.commande)}</pre>
    <div class="boutons"><button type="button" class="bouton-braise" data-ok="1">Autoriser</button>
    <button type="button" class="pilule" data-ok="0">Refuser</button></div>
    <span class="verdict-accord"></span>`;
  $$("button", el).forEach((b) => b.addEventListener("click", () => {
    etat.ws?.send(JSON.stringify({ type: "accord", id: ev.id, ok: b.dataset.ok === "1" }));
  }));
  ajouter(el);
  if (!etat.rejeu) {
    statut("en attente de ton accord", true);
    toast(`${ev.agent} attend ton accord`);
  }
}

function recevoir(ev) {
  const c = etat.compteurs;
  if (ev.type !== "historique") Scene.evenement(ev, etat.rejeu);
  switch (ev.type) {
    case "historique":
      rejouer(ev);
      return;
    case "demande":
      if (etat.plan && $(".lancer", etat.plan) && ev.texte.startsWith("Lance le plan")) {
        const n = $$("li", etat.plan).length;
        $("h4", etat.plan).textContent = `Plan lancé · ${n} tâche${n > 1 ? "s" : ""}`;
      }
      $$(".plan .lancer").forEach((b) => b.remove());
      bulle("moi", "", (ev.plan_seul ? '<span class="mode">plan seul</span>' : "") + echapper(ev.texte));
      if (!etat.rejeu) debutTravail();
      break;
    case "point":
      etat.points.push({ id: ev.id, texte: ev.texte });
      afficherPoints();
      break;
    case "texte":
      bulle(`agent ${ev.agent === "principal" ? "principal" : ""}`, ev.agent, `<div class="md">${markdownSur(ev.texte)}</div>`);
      break;
    case "outil":
      ligne("outil", ev.agent === "principal" ? ev.outil : `${ev.agent} › ${ev.outil}`, ev.detail);
      if (!etat.rejeu && OUTILS_ECRITURE.has(ev.outil)) rafraichirChangementsBientot();
      break;
    case "plan":
      afficherPlan(ev);
      break;
    case "tache": {
      const li = etat.plan && $(`li[data-id="${ev.id}"]`, etat.plan);
      if (li) li.dataset.etat = ev.etat;
      break;
    }
    case "delegation":
      c.deleg += 1;
      compteurAgent(ev.vers).deleg += 1;
      ligne("delegation", `→ ${ev.vers}`, ev.consigne);
      if (!etat.rejeu) marquer(ev.vers, true);
      break;
    case "retour":
      ligne("retour", `✓ ${ev.agent}`, ev.erreur ? "a échoué" : "a rendu son travail");
      if (!etat.rejeu) marquer(ev.agent, false);
      break;
    case "accord":
      afficherAccord(ev);
      break;
    case "accord_rendu": {
      const el = $(`.accord-bloc[data-id="${ev.id}"]`);
      if (el) {
        el.classList.add("rendu");
        $(".verdict-accord", el).textContent = ev.ok ? "✓ autorisé" : "✗ refusé";
      }
      if (!etat.rejeu && etat.travail) statut("l'atelier travaille…", true);
      break;
    }
    case "refus":
      ligne("refus", "refusé", `${ev.agent} : ${ev.raison} (${ev.commande})`);
      break;
    case "usage":
      etat.usage.set(ev.fenetre, ev);
      afficherUsage();
      return;
    case "estimation": {
      const est = $("#estimation");
      est.hidden = false;
      est.textContent = `≈ ${dollars(ev.usd)}${ev.plafond ? ` / ${dollars(ev.plafond)}` : ""}`;
      est.classList.toggle("proche", !!ev.plafond && ev.usd > ev.plafond * 0.8);
      return;
    }
    case "plafond":
      ligne("plafond", "plafond", `Coût estimé ${dollars(ev.usd)} au-delà du plafond de ${dollars(ev.plafond)} : échange arrêté.`);
      if (!etat.rejeu) toast("Plafond atteint : échange arrêté", true);
      break;
    case "fin": {
      c.cout += ev.cout_usd || 0;
      c.duree = ev.duree_ms;
      for (const [nom, part] of Object.entries(ev.par_agent || {})) {
        const a = compteurAgent(nom);
        a.cout += part.cout_usd;
        a.jetons += part.jetons;
      }
      const detail = Object.entries(ev.par_agent || {})
        .sort((x, y) => y[1].cout_usd - x[1].cout_usd)
        .map(([nom, part]) => `${nom} ${dollars(part.cout_usd)}`).join(" · ");
      ligne("fin", ev.erreur ? "interrompu" : "tour fini",
        `${Math.round(ev.duree_ms / 1000)} s · ${dollars(ev.cout_usd)}${detail ? ` (${detail})` : ""}`);
      if (!etat.rejeu && etat.vueCentre === "historique") chargerSynchro(false); // les agents ont pu commiter
      break;
    }
    case "repos":
      finTravail();
      rafraichirEtat().catch(() => {});
      rafraichirChangements();
      if (etat.vueCentre === "historique") chargerHistorique();
      return;
    case "erreur":
      ligne("erreur", "erreur", ev.message);
      if (!etat.rejeu) { toast(ev.message, true); finTravail(); }
      break;
    case "rembobine": {
      const n = (ev.fichiers || []).length;
      ligne("rembobine", "↺ retour", `${n} fichier${n > 1 ? "s" : ""} remis comme avant « ${ev.texte || "cette demande"} »${n ? ` : ${ev.fichiers.slice(0, 6).join(", ")}${n > 6 ? "…" : ""}` : ""}`);
      if (!etat.rejeu) { toast(n ? `${n} fichier${n > 1 ? "s" : ""} remis en l'état` : "Rien à changer : le dossier était déjà dans cet état"); rafraichirChangements(); }
      break;
    }
    case "nouvelle":
      viderFil();
      ligne("fin", "nouvelle", "Conversation vide : l'agent principal repart de zéro.");
      break;
  }
  if (!etat.rejeu) { afficherCompteurs(); afficherEquipe(); }
}

function afficherAccueil() {
  const d = etat.depots.find((x) => x.id === etat.courant);
  const zone = $("#fil");
  if (!d) {
    zone.innerHTML = `<div class="accueil"><span class="enclume" aria-hidden="true"></span>
      <p class="grand">Un dépôt, une demande.</p>
      <p class="discret">Choisis un dépôt : l'agent principal découpe ta demande et la confie à l'équipe. Les push et les PR attendent ton accord ; rien ne touche à <span class="mono">main</span>.</p>
      <div class="actions-accueil"><button type="button" class="bouton-braise" data-accueil="choisir">Choisir un dépôt</button>
      <button type="button" class="pilule" data-accueil="cloner">Cloner ou créer</button></div></div>`;
    return;
  }
  const idees = ["Résume l'architecture de ce dépôt.", "Lance les tests et dis-moi ce qui échoue."];
  if (d.modifs) idees.push("Relis les changements en cours.");
  zone.innerHTML = `<div class="accueil"><p class="grand">${echapper(d.nom)}</p>
    <div class="infos mono"><span class="puce">⎇ ${echapper(d.branche)}</span>
      ${d.modifs ? `<span class="puce">${d.modifs} ${pluriel(d.modifs, "fichier")} ${pluriel(d.modifs, "modifié")}</span>` : ""}
      <span class="puce">dernier commit : ${ilYa(d.date_commit).replace("aucun commit", "aucun")}</span></div>
    <p class="discret">Dis ce qu'il faut faire. Active « Plan seul » pour voir le plan avant de lancer quoi que ce soit.</p>
    <p class="etiquette-section">Pour commencer</p>
    <div class="suggestions">${idees.map((t) => `<button type="button" class="pilule" data-suggestion="${echapper(t)}">${echapper(t)}</button>`).join("")}</div></div>`;
}
$("#fil").addEventListener("click", (e) => {
  const b = e.target.closest("[data-accueil], [data-suggestion]");
  if (!b) return;
  if (b.dataset.suggestion) { const t = $("#texte"); t.value = b.dataset.suggestion; t.focus(); return; }
  if (b.dataset.accueil === "cloner") ouvrirDialogueDepot();
  else if (matchMedia("(max-width: 760px)").matches) ouvrirTiroir("gauche");
  else $("#filtre").focus();
});

function viderFil() {
  Scene.reinitialiser();
  $("#fil").innerHTML = "";
  etat.compteurs = compteursVides();
  etat.actifs.clear();
  etat.points = [];
  etat.plan = null;
  afficherPoints();
}

function rejouer(ev) {
  viderFil();
  etat.rejeu = true;
  for (const e of ev.evenements) recevoir(e);
  etat.rejeu = false;
  if (!ev.evenements.length) afficherAccueil();
  if (ev.travaille) {
    debutTravail();
    // On rallume les agents qui n'ont pas encore rendu leur travail depuis le dernier repos.
    let delegues = {}, rendus = {};
    for (const e of ev.evenements) {
      if (e.type === "delegation") delegues[e.vers] = (delegues[e.vers] || 0) + 1;
      if (e.type === "retour") rendus[e.agent] = (rendus[e.agent] || 0) + 1;
      if (e.type === "demande") { delegues = {}; rendus = {}; }
    }
    for (const nom in delegues) {
      const restants = delegues[nom] - (rendus[nom] || 0);
      if (restants > 0) etat.actifs.set(nom, restants);
    }
  }
  afficherCompteurs();
  afficherEquipe();
  Scene.actifs(etat.actifs);
  defiler();
}

// ——— Retours en arrière ———
function afficherPoints() {
  $("#cpt-points").textContent = etat.points.length;
  const liste = $("#liste-points");
  liste.innerHTML = "";
  if (!etat.points.length) {
    liste.innerHTML = `<li class="vide-soigne"><span class="pictogramme"><span class="enclume" aria-hidden="true"></span></span>
      <h3>Aucun point de retour</h3><p>Chaque demande prend une photo du dossier : tu pourras y revenir depuis ici.</p></li>`;
    return;
  }
  [...etat.points].reverse().forEach((p, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<div class="texte-point">${echapper(p.texte)}</div>
      <div class="pied-point"><span class="mono discret">demande ${etat.points.length - i}</span>
      <button type="button" class="pilule">↺ Revenir avant</button></div>`;
    $("button", li).addEventListener("click", () => rembobiner(p));
    liste.appendChild(li);
  });
}
function rembobiner(p) {
  if (etat.travail) return toast("Arrête l'atelier avant de revenir en arrière.", true);
  if (!confirm(`Remettre tout le dossier dans son état d'avant :\n« ${p.texte} » ?\n\nLes fichiers créés depuis seront supprimés, y compris tes propres modifications faites depuis. Les commits et les branches ne bougent pas.`)) return;
  etat.ws?.send(JSON.stringify({ type: "rembobiner", id: p.id, texte: p.texte }));
}

// ——— Changements ———
async function rafraichirChangements() {
  if (!etat.courant) return;
  const depot = etat.courant;
  let r;
  try {
    r = await api("GET", `/api/changements?depot=${encodeURIComponent(depot)}`);
  } catch (err) {
    $("#resume-changements").textContent = err.message;
    return;
  }
  if (depot !== etat.courant) return;
  $("#cpt-fichiers").textContent = r.fichiers.length;
  $("#cpt-fichiers").hidden = !r.fichiers.length;
  $("#voir-changements").setAttribute("aria-label", r.fichiers.length ? `Changements (${r.fichiers.length})` : "Changements");
  $("#resume-changements").innerHTML = r.fichiers.length
    ? `${r.fichiers.length} fichier${r.fichiers.length > 1 ? "s" : ""} · <span class="plus">+${r.ajouts}</span> <span class="moins">−${r.suppressions}</span> · ⎇ ${echapper(r.branche)}`
    : `Rien à committer · ⎇ ${echapper(r.branche)}`;
  const liste = $("#liste-changements");
  const ouverts = new Set($$("details[open]", liste).map((d) => d.dataset.chemin));
  const premiere = !liste.dataset.depot || liste.dataset.depot !== depot;
  liste.dataset.depot = depot;
  liste.innerHTML = r.fichiers.length ? "" : `<div class="vide-soigne propre"><span class="pictogramme"><span class="coche" aria-hidden="true"></span></span>
    <h3>Le dépôt est propre</h3><p>Rien à committer sur ⎇ ${echapper(r.branche)}. Les modifications des agents apparaîtront ici.</p></div>`;
  r.fichiers.forEach((f, i) => {
    const d = document.createElement("details");
    d.className = "fichier";
    d.dataset.chemin = f.chemin;
    d.open = premiere ? i < 2 && f.ajouts + f.suppressions < 150 : ouverts.has(f.chemin);
    const lignesPatch = f.patch ? f.patch.split("\n").map((l) => {
      const c = l.startsWith("@@") ? "h" : l.startsWith("+") ? "a" : l.startsWith("-") ? "r" : "";
      return `<span class="${c}">${echapper(l) || " "}</span>`;
    }).join("") : '<span class="coupe">Pas d\'aperçu (fichier binaire, vide ou trop gros).</span>';
    d.innerHTML = `<summary><span class="statut-fichier">${echapper(f.statut)}</span><span class="chemin" title="${echapper(f.chemin)}">${echapper(f.chemin)}</span>
      <span class="plus">+${f.ajouts}</span><span class="moins">−${f.suppressions}</span></summary>
      <pre class="patch">${lignesPatch}${f.coupe ? '<span class="coupe">… diff coupé</span>' : ""}</pre>`;
    liste.appendChild(d);
  });
}
const rafraichirChangementsBientot = plusTard(rafraichirChangements, 1200);

// ——— Garde-fous : simulateur ———
function remplirSimulateur() {
  const sel = $("#sim-agent");
  const avant = sel.value;
  const noms = ["principal", ...etat.equipe.map((m) => m.nom)];
  sel.innerHTML = noms.map((n) => `<option value="${echapper(n)}">${echapper(n)}</option>`).join("");
  sel.value = noms.includes(avant) ? avant : noms.includes("git") ? "git" : "principal";
}
const ISSUES = { passe: "PASSE", refus: "REFUSÉ", accord: "TON ACCORD" };
async function simuler() {
  const commande = $("#sim-commande").value.trim();
  const zone = $("#verdict");
  if (!commande) { zone.className = "verdict"; zone.textContent = "Tape une commande."; return; }
  try {
    const r = await api("POST", "/api/garde", { commande, agent: $("#sim-agent").value || "principal", depot: etat.courant });
    zone.className = `verdict ${r.issue}`;
    zone.innerHTML = `<b>${ISSUES[r.issue]}</b>${echapper(r.raison)}${r.branche ? `<div class="mono discret petit">sur ⎇ ${echapper(r.branche)}</div>` : ""}`;
  } catch (err) {
    zone.className = "verdict refus";
    zone.textContent = err.message;
  }
}
const simulerBientot = plusTard(simuler, 180);

// ——— CLAUDE.md ———
async function voirClaude() {
  if (!etat.courant) return;
  try {
    const r = await api("GET", `/api/claude-md?depot=${encodeURIComponent(etat.courant)}`);
    $("#titre-claude").textContent = `CLAUDE.md · ${etat.courant}`;
    $("#contenu-claude").textContent = r.contenu ?? "Ce dépôt n'a pas de CLAUDE.md. Les agents suivent seulement tes règles générales.";
    $("#dialogue-claude").showModal();
  } catch (err) {
    toast(err.message, true);
  }
}

// ——— Nouveau dépôt ———
function ouvrirDialogueDepot() {
  $("#form-depot").reset();
  $("#racine-depot").textContent = etat.racine;
  $("#erreur-depot").hidden = true;
  $("#dialogue-depot").showModal();
}
async function creerDepot(e) {
  e.preventDefault();
  const f = $("#form-depot");
  const bouton = $("#valider-depot");
  bouton.disabled = true;
  bouton.textContent = f.url.value.trim() ? "Clonage…" : "Création…";
  try {
    const r = await api("POST", "/api/depots", { nom: f.nom.value, url: f.url.value });
    $("#dialogue-depot").close();
    await rafraichirEtat();
    toast(`${r.id} ajouté`);
    choisir(r.id);
  } catch (err) {
    $("#erreur-depot").textContent = err.message;
    $("#erreur-depot").hidden = false;
  } finally {
    bouton.disabled = false;
    bouton.textContent = "Ajouter à Forge";
  }
}

// ——— Vues du centre : fil, forge, historique ———
function vueCentre(nom) {
  etat.vueCentre = nom;
  localStorage.setItem("forge-vue", nom);
  $$("#vues-onglets .onglet").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.vueCentre === nom)));
  $("#fil").hidden = nom !== "fil";
  $("#vue-forge").hidden = nom !== "forge";
  $("#vue-historique").hidden = nom !== "historique";
  Scene.visible(nom === "forge");
  if (nom === "forge") {
    $("#vif-forge").hidden = true;
    const vue = $("#vue-forge");
    vue.scrollLeft = (vue.scrollWidth - vue.clientWidth) / 2; // sur mobile : centré sur le foyer
  }
  if (nom === "historique") { chargerSynchro(true); chargerHistorique(); }
  if (nom === "fil") defiler();
}

const videGraphe = (titre, texte) => `<li class="vide-soigne"><span class="pictogramme"><span class="enclume" aria-hidden="true"></span></span><h3>${titre}</h3><p>${texte}</p></li>`;
const LARGEURS_SQUELETTE = [60, 45, 70, 35, 55, 65, 40];
async function chargerHistorique() {
  const graphe = $("#graphe");
  if (!etat.courant) {
    $("#resume-historique").textContent = "–";
    graphe.dataset.depot = "";
    graphe.innerHTML = videGraphe("Aucun dépôt choisi", "Choisis un dépôt dans la colonne de gauche pour voir ses commits et ses branches.");
    return;
  }
  const depot = etat.courant;
  const tout = !$("#historique-local").checked;
  if (graphe.dataset.depot !== depot || !graphe.children.length) { // première lecture : squelette plutôt qu'un vide
    graphe.dataset.depot = depot;
    graphe.innerHTML = LARGEURS_SQUELETTE.map((l) => `<li class="squelette-commit" aria-hidden="true"><span class="squelette rond"></span><span class="squelette fin l${l}"></span></li>`).join("");
    $("#resume-historique").textContent = "Lecture de l'historique…";
  }
  try {
    const d = await api("GET", `/api/historique?depot=${encodeURIComponent(depot)}&tout=${tout}`);
    if (depot !== etat.courant) return;
    if (!d.commits.length) {
      $("#resume-historique").textContent = `Aucun commit · ⎇ ${d.branche}`;
      graphe.innerHTML = videGraphe("Aucun commit pour l'instant", "Le premier commit d'un agent ou le tien apparaîtra ici, avec ses branches.");
      return;
    }
    const branches = new Set(d.commits.flatMap((c) => c.refs.filter((r) => r.genre !== "etiquette").map((r) => r.nom)));
    $("#resume-historique").textContent = `${d.commits.length}${d.complet ? "" : "+"} commits · ${branches.size} branche${branches.size > 1 ? "s" : ""} · ⎇ ${d.branche}`;
    Graphe.rendre($("#graphe"), d, { ilYa, ouvrir: ouvrirCommit });
  } catch (err) {
    if (depot !== etat.courant) return;
    $("#resume-historique").textContent = "Historique illisible";
    graphe.innerHTML = videGraphe("Impossible de lire l'historique", err.message);
  }
}

async function ouvrirCommit(li, c) {
  const bouton = $(".ligne-commit", li);
  if ($(".detail-commit", li)) { $(".detail-commit", li).remove(); bouton.setAttribute("aria-expanded", "false"); return; }
  try {
    const d = await api("GET", `/api/commit?depot=${encodeURIComponent(etat.courant)}&empreinte=${c.hash}`);
    Graphe.detail(li, c, d);
    bouton.setAttribute("aria-expanded", "true");
  } catch (err) {
    toast(err.message, true);
  }
}

// ——— Synchro GitHub (onglet Historique git) ———
function afficherSynchro() {
  const s = etat.synchro, d = s.donnees;
  const compteur = $("#synchro-compteur"), detail = $("#synchro-detail"), message = $("#synchro-message");
  const pull = $("#synchro-pull"), push = $("#synchro-push"), rafraichir = $("#synchro-rafraichir");
  const voyant = '<span class="voyant-synchro" aria-hidden="true"></span>';
  const enLigne = !!(d && d.distant && d.branche && d.amont);
  const aPousser = !!(d && d.distant && d.branche && (!d.amont || d.avance > 0));
  const aTirer = enLigne && d.retard > 0;

  if (!etat.courant) compteur.textContent = "Choisis un dépôt.";
  else if (!d) compteur.innerHTML = s.chargement ? `${voyant}<span class="discret">Interrogation de GitHub…</span>` : '<span class="discret">–</span>';
  else if (!d.distant) compteur.innerHTML = '<span class="discret">Pas de dépôt distant</span>';
  else if (!d.branche) compteur.innerHTML = '<span class="discret">HEAD détachée : rien à synchroniser</span>';
  else if (!d.amont) compteur.innerHTML = '<span class="sens a-faire">↑ Pas encore en ligne</span>';
  else if (!d.avance && !d.retard) compteur.innerHTML = '<span class="sens a-jour">✓ À jour</span>';
  else compteur.innerHTML = `<span class="sens${d.avance ? " a-faire" : " zero"}">↑ <b>${d.avance}</b> en avance</span><span class="sep" aria-hidden="true">·</span><span class="sens${d.retard ? " a-faire" : " zero"}">↓ <b>${d.retard}</b> en retard</span>`;

  const morceaux = [];
  if (d?.branche) morceaux.push(`⎇ ${echapper(d.branche)}${d.amont ? ` → ${echapper(d.amont)}` : ""}`);
  if (s.chargement && d) morceaux.push(`${voyant}fetch en cours…`);
  else if (d && d.distant && !d.fetch && d.erreur) morceaux.push(`<span title="${echapper(d.erreur)}">fetch échoué : compteurs locaux, peut-être en retard</span>`);
  detail.innerHTML = morceaux.join(" · ");

  if (s.message) {
    message.hidden = false;
    message.className = "synchro-message petit" + (s.message.ok ? " ok" : " erreur");
    message.textContent = s.message.texte;
  } else message.hidden = true;

  const occupe = s.chargement || !!s.action || etat.travail;
  const sansDistant = !d || !d.distant;
  pull.hidden = push.hidden = !!d && !d.distant;
  rafraichir.disabled = !etat.courant || s.chargement || !!s.action;
  pull.disabled = occupe || sansDistant || !aTirer;
  push.disabled = occupe || sansDistant || !aPousser;
  pull.classList.toggle("a-faire", aTirer);
  push.classList.toggle("a-faire", aPousser);
  pull.innerHTML = s.action === "pull" ? `${voyant}Pull…` : "↓ Pull";
  push.innerHTML = s.action === "push" ? `${voyant}Push…` : "↑ Push";
  pull.setAttribute("aria-busy", String(s.action === "pull"));
  push.setAttribute("aria-busy", String(s.action === "push"));
  const attente = etat.travail ? "Attends que l'atelier ait fini." : "";
  pull.title = attente || (aTirer ? `Récupérer ${d.retard} ${pluriel(d.retard, "commit")} de GitHub` : "Rien à récupérer");
  push.title = attente || (!aPousser ? "Rien à envoyer" : d.amont ? `Envoyer ${d.avance} ${pluriel(d.avance, "commit")} sur GitHub` : "Publier la branche sur GitHub");
  $("#synchro").classList.toggle("a-faire", aTirer || aPousser);
}

async function chargerSynchro(fetch = true) {
  if (!etat.courant) { afficherSynchro(); return; }
  const depot = etat.courant;
  const s = etat.synchro;
  const numero = ++s.demande;
  s.chargement = fetch;
  afficherSynchro();
  try {
    const d = await api("GET", `/api/synchro?depot=${encodeURIComponent(depot)}&fetch=${fetch ? 1 : 0}`);
    if (depot !== etat.courant || numero !== s.demande) return;
    s.donnees = d;
  } catch (err) {
    if (depot !== etat.courant || numero !== s.demande) return;
    s.message = { ok: false, texte: err.message };
  } finally {
    if (depot === etat.courant && numero === s.demande) { s.chargement = false; afficherSynchro(); }
  }
}

async function actionSynchro(sens) {
  const s = etat.synchro, d = s.donnees;
  if (!etat.courant || !d || s.action || etat.travail) return;
  // Le serveur pousse vers la branche distante suivie : c'est elle qu'il faut protéger.
  const visee = d.amont ? d.amont.slice(d.amont.indexOf("/") + 1) : d.branche;
  if (sens === "push" && PROTEGEES.includes(visee)
      && !confirm(`Envoyer ${d.avance} ${pluriel(d.avance, "commit")} directement sur ${visee} de GitHub, sans PR ?`)) return;
  const depot = etat.courant;
  s.action = sens;
  s.message = null;
  s.demande++; // une réponse de fetch en vol ne doit pas écraser l'état rendu par l'action
  s.chargement = false;
  afficherSynchro();
  try {
    const r = await api("POST", `/api/synchro/${sens}`, { depot });
    if (depot !== etat.courant) return;
    if (r.etat) s.donnees = r.etat;
    s.message = { ok: !!r.ok, texte: r.message || (r.ok ? `${sens === "pull" ? "Pull" : "Push"} fait.` : "Échec.") };
    if (r.ok) {
      chargerHistorique();
      if (sens === "pull") { rafraichirChangements(); rafraichirEtat().catch(() => {}); }
    }
  } catch (err) {
    if (depot !== etat.courant) return;
    s.message = { ok: false, texte: err.message };
  } finally {
    if (depot === etat.courant) { s.action = null; afficherSynchro(); }
  }
}

function rafraichirGit() {
  chargerSynchro(true).then(chargerHistorique);
}

// ——— Palette ⌘K ———
let paletteChoix = 0;
function elementsPalette() {
  const actions = [
    { genre: "action", nom: "Nouvelle conversation", detail: "efface le fil du dépôt", faire: () => $("#nouvelle").click(), si: () => etat.courant },
    { genre: "action", nom: "Nouvel agent", faire: () => ouvrirEditeur(null) },
    { genre: "action", nom: "Cloner ou créer un dépôt", faire: ouvrirDialogueDepot },
    { genre: "action", nom: "Voir les changements", faire: () => montrerDroite("changements"), si: () => etat.courant },
    { genre: "action", nom: "Revenir en arrière", faire: () => montrerDroite("retours"), si: () => etat.courant },
    { genre: "action", nom: "Tester une commande (garde-fous)", faire: () => montrerDroite("garde") },
    { genre: "action", nom: "Lire le CLAUDE.md", faire: voirClaude, si: () => etat.courant },
    { genre: "action", nom: "Basculer « Plan seul »", faire: () => $("#plan-seul").click() },
    { genre: "action", nom: "Changer de thème", faire: themeSuivant },
    { genre: "vue", nom: "Fil de discussion", faire: () => vueCentre("fil") },
    { genre: "vue", nom: "La forge", detail: "l'équipe au travail", faire: () => vueCentre("forge") },
    { genre: "vue", nom: "Historique git", detail: "graphe des branches", faire: () => vueCentre("historique"), si: () => etat.courant },
  ].filter((a) => !a.si || a.si());
  const depots = etat.depots.map((d) => ({ genre: "dépôt", nom: d.id, detail: `⎇ ${d.branche}`, faire: () => choisir(d.id) }));
  const agents = etat.equipe.map((m) => ({ genre: "agent", nom: m.nom, detail: m.description, faire: () => ouvrirEditeur(m) }));
  return [...depots, ...agents, ...actions];
}
function afficherPalette() {
  const q = $("#palette-saisie").value.trim().toLowerCase();
  const trouves = elementsPalette().filter((x) => !q || `${x.genre} ${x.nom} ${x.detail || ""}`.toLowerCase().includes(q)).slice(0, 40);
  paletteChoix = Math.min(paletteChoix, Math.max(0, trouves.length - 1));
  const liste = $("#palette-liste");
  liste.innerHTML = "";
  trouves.forEach((x, i) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(i === paletteChoix));
    li.innerHTML = `<span class="genre">${x.genre}</span><span>${echapper(x.nom)}</span><span class="detail">${echapper(x.detail || "")}</span>`;
    li.addEventListener("click", () => { $("#palette").close(); x.faire(); });
    liste.appendChild(li);
  });
  if (!trouves.length) liste.innerHTML = '<li class="vide">Rien ne correspond.</li>';
  liste._trouves = trouves;
  $('#palette-liste li[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
}
function ouvrirPalette() {
  $("#palette-saisie").value = "";
  paletteChoix = 0;
  afficherPalette();
  $("#palette").showModal();
  $("#palette-saisie").focus();
}

// ——— Connexion ———
function statut(texte, travail = false) {
  const s = $("#statut");
  s.textContent = texte;
  s.classList.toggle("travail", travail);
}
function debutTravail() {
  etat.travail = true;
  Scene.travail(true);
  $("#vif-forge").hidden = etat.vueCentre === "forge";
  $("#stop").hidden = false;
  $("#envoyer").disabled = true;
  statut("l'atelier travaille…", true);
  marquer("principal", true);
  afficherSynchro();
}
function finTravail() {
  etat.travail = false;
  Scene.travail(false);
  $("#vif-forge").hidden = true;
  etat.actifs.clear();
  const ouvert = etat.ws && etat.ws.readyState === WebSocket.OPEN;
  $("#stop").hidden = true;
  $("#envoyer").disabled = !ouvert;
  statut(ouvert ? "prêt" : "déconnecté");
  afficherEquipe();
  afficherSynchro();
}

async function choisir(id) {
  if (!etat.depots.some((d) => d.id === id)) return;
  if (etat.ws) { etat.ws.onclose = null; etat.ws.close(); }
  etat.courant = id;
  localStorage.setItem("forge-depot", id);
  fermerTiroirs();
  etat.travail = false;
  $("#stop").hidden = true;
  majEnteteDepot();
  afficherDepots();
  ["#voir-claude", "#voir-changements", "#nouvelle"].forEach((s) => { $(s).disabled = false; });
  $("#estimation").hidden = true;
  viderFil();
  afficherCompteurs();
  const r = await api("GET", `/api/etat?depot=${encodeURIComponent(id)}`).catch(() => null);
  if (r && etat.courant === id) { etat.equipe = r.equipe; afficherEquipe(); }
  rafraichirChangements();
  if (etat.ongletDroit === "garde") simuler();
  etat.synchro = { donnees: null, chargement: false, action: null, message: null, demande: 0 };
  if (etat.vueCentre === "historique") { chargerSynchro(true); chargerHistorique(); } else afficherSynchro();
  connecter(id);
}

function connecter(id) {
  statut("connexion…");
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?depot=${encodeURIComponent(id)}`);
  etat.ws = ws;
  ws.onopen = () => {
    $(".pastille").classList.remove("coupee");
    statut("prêt");
    $("#texte").disabled = false;
    $("#envoyer").disabled = etat.travail;
    if (!matchMedia("(max-width: 760px)").matches) $("#texte").focus();
  };
  ws.onmessage = (m) => recevoir(JSON.parse(m.data));
  ws.onclose = () => {
    if (etat.ws !== ws) return;
    $(".pastille").classList.add("coupee");
    statut("connexion perdue, nouvel essai…");
    $("#texte").disabled = true;
    $("#envoyer").disabled = true;
    setTimeout(() => { if (etat.ws === ws && etat.courant === id) connecter(id); }, 2000);
  };
}

function envoyerTexte(texte, planSeul) {
  if (!texte || !etat.ws || etat.ws.readyState !== WebSocket.OPEN || etat.travail) return false;
  const plafond = $("#plafond").value;
  etat.ws.send(JSON.stringify({
    type: "message", texte, plan_seul: planSeul, plafond: plafond ? Number(plafond) : null,
    modele: $("#modele").value, effort: $("#effort").value,
  }));
  $("#estimation").hidden = true;
  return true;
}
function envoyer(e) {
  e.preventDefault();
  if (envoyerTexte($("#texte").value.trim(), $("#plan-seul").checked)) $("#texte").value = "";
}

// ——— État général ———
async function rafraichirEtat() {
  const parametre = etat.courant ? `?depot=${encodeURIComponent(etat.courant)}` : "";
  const d = await api("GET", `/api/etat${parametre}`);
  Object.assign(etat, { depots: d.depots, equipe: d.equipe, outils: d.outils, modeles: d.modeles, racine: d.racine, charge: true, erreurServeur: false });
  for (const u of d.usage) etat.usage.set(u.fenetre, u);
  $("#version").textContent = `v${d.version}`;
  afficherDepots();
  afficherEquipe();
  afficherUsage();
  majEnteteDepot();
}

// ——— Branchements ———
$("#filtre").addEventListener("input", afficherDepots);
$("#saisie").addEventListener("submit", envoyer);
for (const id of ["modele", "effort"]) {
  const choix = $(`#${id}`);
  const garde = localStorage.getItem(`forge-${id}`);
  if (garde && [...choix.options].some((o) => o.value === garde)) choix.value = garde;
  choix.addEventListener("change", () => localStorage.setItem(`forge-${id}`, choix.value));
}
$("#texte").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) envoyer(e); });
$("#stop").addEventListener("click", () => etat.ws?.send(JSON.stringify({ type: "stop" })));
$("#nouvelle").addEventListener("click", () => $("#dialogue-nouvelle").showModal());
$("#confirmer-nouvelle").addEventListener("click", () => {
  $("#dialogue-nouvelle").close();
  etat.ws?.send(JSON.stringify({ type: "nouvelle" }));
});
// Réglages de l'échange : tiroir sous le champ sur mobile, pastille quand ils s'écartent des valeurs par défaut.
const majPointReglages = () => { $("#point-reglages").hidden = !($("#plan-seul").checked || $("#plafond").value); };
// Le panneau reste ouvert au clic ailleurs (pour ne pas gêner la saisie) ; Échap le ferme et rend le focus au bouton.
const basculerReglages = (ouvert) => {
  $("#reglages").classList.toggle("ouvert", ouvert);
  $("#ouvrir-reglages").setAttribute("aria-expanded", String(ouvert));
};
$("#ouvrir-reglages").addEventListener("click", () => basculerReglages(!$("#reglages").classList.contains("ouvert")));
if (location.host) $("#hote").textContent = location.host;
for (const id of ["plan-seul", "plafond"]) $(`#${id}`).addEventListener("change", majPointReglages);
$("#theme").addEventListener("click", themeSuivant);
$("#voir-claude").addEventListener("click", voirClaude);
$("#voir-changements").addEventListener("click", basculerDroite);
$("#rafraichir-changements").addEventListener("click", rafraichirChangements);
$$("#droite .onglet").forEach((b) => b.addEventListener("click", () => choisirOnglet(b.dataset.onglet)));
$$("[data-ouvrir]").forEach((b) => b.addEventListener("click", () => ouvrirTiroir(b.dataset.ouvrir)));
$$("[data-fermer]").forEach((b) => b.addEventListener("click", fermerTiroirs));
$("#voile").addEventListener("click", fermerTiroirs);
$$("[data-fermer-dialogue]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
$$("#editeur .onglet").forEach((b) => b.addEventListener("click", () => vueAgent(b.dataset.vue)));
$("#form-agent").addEventListener("submit", enregistrerAgent);
$("#supprimer-agent").addEventListener("click", supprimerAgent);
$("#nouveau-depot").addEventListener("click", ouvrirDialogueDepot);
$("#form-depot").addEventListener("submit", creerDepot);
$("#sim-commande").addEventListener("input", simulerBientot);
$("#sim-agent").addEventListener("change", simuler);
$("#ouvrir-palette").addEventListener("click", ouvrirPalette);
$$("#vues-onglets .onglet").forEach((b) => b.addEventListener("click", () => vueCentre(b.dataset.vueCentre)));
$("#rafraichir-historique").addEventListener("click", chargerHistorique);
$("#synchro-rafraichir").addEventListener("click", rafraichirGit);
$("#synchro-pull").addEventListener("click", () => actionSynchro("pull"));
$("#synchro-push").addEventListener("click", () => actionSynchro("push"));
$("#historique-local").addEventListener("change", chargerHistorique);
$("#palette-saisie").addEventListener("input", () => { paletteChoix = 0; afficherPalette(); });
$("#palette-saisie").addEventListener("keydown", (e) => {
  const trouves = $("#palette-liste")._trouves || [];
  if (e.key === "ArrowDown") { paletteChoix = Math.min(trouves.length - 1, paletteChoix + 1); afficherPalette(); e.preventDefault(); }
  if (e.key === "ArrowUp") { paletteChoix = Math.max(0, paletteChoix - 1); afficherPalette(); e.preventDefault(); }
  if (e.key === "Enter" && trouves[paletteChoix]) { e.preventDefault(); $("#palette").close(); trouves[paletteChoix].faire(); }
});
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ouvrirPalette(); }
  if (e.key === "Escape") {
    fermerTiroirs();
    if ($("#reglages").classList.contains("ouvert")) { basculerReglages(false); $("#ouvrir-reglages").focus(); }
  }
});
matchMedia("(max-width: 1180px)").addEventListener("change", () => { fermerTiroirs(); majBoutonChangements(); });
setInterval(afficherUsage, 60_000); // les comptes à rebours avancent
setInterval(() => { if (!document.hidden) rafraichirEtat().catch(() => {}); }, 30_000);

// ——— Démarrage ———
Scene.init($("#toile"), $("#calque"));
Scene.cout = (nom) => dollars(etat.compteurs?.parAgent[nom]?.cout || 0);
appliquerTheme(document.documentElement.dataset.theme || "auto");
if (localStorage.getItem("forge-droite") === "0") document.body.classList.add("sans-droite");
majBoutonChangements();
afficherPoints();
etat.compteurs = compteursVides();
if (!localStorage.getItem("forge-depot")) afficherAccueil(); // sinon : le dépôt repris l'affichera
vueCentre(["fil", "forge", "historique"].includes(localStorage.getItem("forge-vue")) ? localStorage.getItem("forge-vue") : "fil");
rafraichirEtat().then(() => {
  const dernier = localStorage.getItem("forge-depot");
  const reprise = dernier && etat.depots.some((d) => d.id === dernier);
  if (reprise) choisir(dernier); else afficherAccueil();
  document.body.classList.remove("chargement");
}).catch((err) => {
  etat.charge = true;
  etat.erreurServeur = true;
  document.body.classList.remove("chargement");
  afficherDepots();
  afficherAccueil();
  toast(`Serveur injoignable : ${err.message}`, true);
});
