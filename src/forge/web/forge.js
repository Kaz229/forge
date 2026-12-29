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
  signatureEquipe: "", signatureTetes: "",
  activite: null,            // bloc « ce que font les agents » en cours de remplissage
  actions: new Map(),        // agent → sa dernière action, en clair
  taches: new Map(),         // agent → débuts (heures) de ses tâches en cours
  accords: new Map(),        // id → demande d'accord sans réponse
  dernierLocuteur: null,
  charge: false, erreurServeur: false, nbActifs: 0,
  reglages: null,            // paramètres enregistrés (forge-parametres.js)
};
const OUTILS_ECRITURE = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const PROTEGEES = ["main", "master"];

// ——— Utilitaires ———
const echapper = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dollars = (n) => `${fmt.format(n || 0)} $`;
const portrait = (nom, taille = 28) => `<img class="portrait" src="${Scene.portrait(nom)}" alt="" width="${taille}" height="${Math.round((taille * 13) / 14)}">`;
const agentHtml = (nom) => `<b>${echapper(nom)}</b>`;
const heure = (s) => (s ? new Date(s * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "");
function duree(secondes) {
  const s = Math.max(0, Math.round(secondes));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 && s < 600 ? ` ${s % 60} s` : ""}`;
  return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
}
const plusTard = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function ilYa(secondes) {
  if (!secondes) return "aucun commit";
  const d = Date.now() / 1000 - secondes;
  if (d < 60) return "à l'instant";
  if (d < 3600) return `il y a ${Math.max(1, Math.round(d / 60))} min`;
  if (d < 86400) return `il y a ${Math.round(d / 3600)} h`;
  if (d < 86400 * 30) return `il y a ${Math.round(d / 86400)} j`;
  return new Date(secondes * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

function dansCombien(secondes) {
  if (!secondes) return "";
  const d = secondes - Date.now() / 1000;
  if (d <= 0) return "remise à zéro en cours";
  if (d < 3600) return `remise à zéro dans ${Math.ceil(d / 60)} min`;
  if (d < 86400) return `remise à zéro dans ${Math.floor(d / 3600)} h ${String(Math.floor((d % 3600) / 60)).padStart(2, "0")}`;
  return "remise à zéro " + new Date(secondes * 1000).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" });
}

function toast(texte, erreur = false) {
  const el = document.createElement("div");
  el.className = "toast" + (erreur ? " erreur" : "");
  el.textContent = texte;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.classList.add("part"); setTimeout(() => el.remove(), 260); }, erreur ? 6000 : 3500);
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
}
function themeSuivant() {
  const ordre = Object.keys(THEMES);
  appliquerTheme(ordre[(ordre.indexOf(document.documentElement.dataset.theme) + 1) % ordre.length]);
}

// ——— Tiroirs et panneau droit ———
const ecranMoyen = () => matchMedia("(max-width: 1240px)").matches;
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
  // L'API ne donne que « travaille ou non » : le nombre d'agents n'est connu que pour le dépôt ouvert.
  const n = d.id === etat.courant ? nbAgentsAuTravail() : 0;
  const droite = d.travaille ? `<span class="au-travail">${n ? `${n} ${pluriel(n, "agent")}` : "au travail"}</span>`
    : `<span class="depot-date">${ilYa(d.date_commit).replace("il y a ", "")}</span>`;
  li.innerHTML = `<button type="button" aria-current="${d.id === etat.courant}" title="${echapper(d.id)}\n${echapper(d.chemin || "")}">
      <span class="depot-nom">${d.travaille ? '<span class="vif" aria-hidden="true"></span>' : ""}<span class="nom">${echapper(d.id)}</span></span>${droite}
      <span class="depot-meta">${echapper(d.branche)}</span>${d.modifs ? `<span class="modifs">${d.modifs} ${pluriel(d.modifs, "fichier")} ${pluriel(d.modifs, "modifié")}</span>` : ""}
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
    section.innerHTML = `<div class="titre-groupe">${g.titre}</div><ul></ul>`;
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
  branche.innerHTML = `${icone("branche")}<span>${echapper(d.branche)}</span>`;
  branche.classList.toggle("protegee", PROTEGEES.includes(d.branche));
  branche.title = PROTEGEES.includes(d.branche) ? `Branche protégée : les agents créeront une branche avant d'écrire (${d.branche})` : `Branche ${d.branche}`;
}

// ——— Usage Claude ———
const FENETRES = { five_hour: "Session de 5 h", seven_day: "Semaine", seven_day_opus: "Semaine, Opus", seven_day_sonnet: "Semaine, Sonnet", overage: "Dépassement" };
function afficherUsage() {
  if (!etat.usage.size) return;
  const zone = $("#jauges");
  zone.innerHTML = "";
  const ordre = Object.keys(FENETRES);
  const fenetres = [...etat.usage.values()].sort((a, b) => ordre.indexOf(a.fenetre) - ordre.indexOf(b.fenetre));
  for (const u of fenetres) {
    const pct = u.utilisation == null ? null : Math.round(u.utilisation * 100);
    const alerte = u.statut === "rejected" || (pct ?? 0) >= (etat.reglages?.alerte_usage || 101);
    const el = document.createElement("div");
    el.className = "jauge" + (alerte ? " alerte" : "");
    el.innerHTML = `
      <span class="fenetre">${echapper(FENETRES[u.fenetre] || u.fenetre)}</span>
      <b>${pct == null ? (u.statut === "rejected" ? "épuisée" : "ok") : `${pct} %`}</b>
      ${pct == null ? "" : `<div class="jauge-barre"><span style="width:${Math.min(100, pct)}%"></span></div>`}
      <span class="jauge-pied">${dansCombien(u.reinitialisation).replace(/^./, (c) => c.toUpperCase())}</span>`;
    zone.appendChild(el);
  }
}

// ——— Équipe ———
const DESCRIPTION_PRINCIPAL = "Reçoit ta demande, la découpe et la répartit.";
const NOMS_MODELES = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku" };
function afficherEquipe() {
  const membres = [{ nom: "principal", description: DESCRIPTION_PRINCIPAL, modele: $("#modele").value }, ...etat.equipe];
  const actif = (nom) => (etat.actifs.get(nom) || 0) > 0;
  const actifs = nbAgentsAuTravail();
  const cpt = etat.compteurs?.parAgent || {};

  // Cette fonction est appelée à chaque événement : on ne redessine que si quelque chose a changé.
  const empreinte = JSON.stringify([membres.map((m) => [m.nom, m.description, m.modele, m.portee, actif(m.nom), etat.actions.get(m.nom), cpt[m.nom]])]);
  if (empreinte !== etat.signatureTetes) {
    etat.signatureTetes = empreinte;
    $("#equipe-tetes").innerHTML = membres.map((m) => portrait(m.nom).replace('class="portrait"', `class="portrait${actif(m.nom) ? " actif" : ""}"`)).join("");
    $("#equipe-texte").textContent = actifs ? `${actifs} au travail` : "Équipe";
    $("#equipe").classList.toggle("actif", actifs > 0);
    $("#equipe").setAttribute("aria-label", `Équipe : ${membres.length} agents${actifs ? `, ${actifs} au travail` : ""}`);

    const liste = $("#liste-equipe");
    const focus = liste.contains(document.activeElement) ? document.activeElement.dataset.nom : null;
    liste.innerHTML = "";
    for (const m of membres) {
      const c = cpt[m.nom];
      const li = document.createElement("li");
      const balise = m.nom === "principal" ? "div" : "button";
      const modele = NOMS_MODELES[m.modele] || (m.modele === "inherit" ? "comme le principal" : m.modele || "");
      const fait = actif(m.nom) ? etat.actions.get(m.nom) || "au travail" : m.description;
      li.innerHTML = `<${balise} class="agent-equipe${actif(m.nom) ? " actif" : ""}" data-nom="${echapper(m.nom)}" title="${echapper(m.description)}">
        ${portrait(m.nom, 42)}
        <span class="nom-agent">${echapper(m.nom)}<small>${echapper(modele)}${m.portee === "projet" ? ", propre à ce dépôt" : ""}</small></span>
        <span class="cout">${c?.cout ? dollars(c.cout) : ""}</span>
        <span class="fait">${echapper(fait)}</span>
        <span class="taches">${c?.deleg ? `${c.deleg} ${pluriel(c.deleg, "tâche")}` : ""}</span></${balise}>`;
      if (balise === "button") { $("button", li).type = "button"; $("button", li).addEventListener("click", () => ouvrirEditeur(m)); }
      liste.appendChild(li);
    }
    if (focus) $(`[data-nom="${CSS.escape(focus)}"]`, liste)?.focus();
  }
  if (actifs !== etat.nbActifs) { etat.nbActifs = actifs; afficherDepots(); }
  const signature = etat.equipe.map((m) => `${m.nom}:${m.portee}`).join(",");
  if (signature !== etat.signatureEquipe) { etat.signatureEquipe = signature; Scene.equipe(etat.equipe); remplirSimulateur(); }
}
$("#equipe").addEventListener("click", () => montrerDroite("equipe"));
$("#ajouter-agent").addEventListener("click", () => ouvrirEditeur(null));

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
function compteursVides() { return { cout: 0, deleg: 0, parAgent: {} }; }
function compteurAgent(nom) { return (etat.compteurs.parAgent[nom] ||= { deleg: 0, cout: 0, jetons: 0 }); }
function afficherCompteurs() {
  const c = etat.compteurs || compteursVides();
  $("#depense").hidden = !(c.cout > 0);
  $("#cpt-cout").textContent = dollars(c.cout);
  majAvancePlan();
}

// ——— Fil ———
function ajouter(noeud) {
  const f = $("#fil");
  $(".accueil", f)?.remove();
  // On ne suit le direct que si on était déjà en bas : remonter lire ne doit pas être interrompu.
  const enBas = f.scrollHeight - f.scrollTop - f.clientHeight < 120;
  f.appendChild(noeud);
  if (!etat.rejeu && enBas) defiler();
  return noeud;
}
function defiler() { const f = $("#fil"); f.scrollTop = f.scrollHeight; }
// Tout ce qui n'est pas un appel d'outil ferme le bloc d'activité en cours.
function element(balise, classe, html) {
  const el = document.createElement(balise);
  el.className = classe;
  el.innerHTML = html;
  etat.activite = null;
  etat.dernierLocuteur = null;
  return ajouter(el);
}
// Une note : la phrase, et si besoin la commande sur une seule ligne (en entier au survol).
function note(texte, { probleme = false, commande = "", signe = probleme ? "attention" : "retour" } = {}) {
  const code = commande ? `<span class="commande" title="${echapper(commande)}">${echapper(commande.replace(/\s+/g, " ").slice(0, 200))}</span>` : "";
  return element("div", `note${probleme ? " probleme" : ""}`, `${icone(signe)}<div>${echapper(texte)}${code}</div>`);
}

const LONG = 700; // au-delà, le rapport d'un agent est replié : la réponse du principal passe d'abord
function message(ev) {
  const suite = etat.dernierLocuteur === ev.agent;
  const principal = ev.agent === "principal";
  const el = element("article", `message ${principal ? "principal" : "agent"}${suite ? " suite" : ""}`,
    `<div class="tete">${portrait(ev.agent)}</div><header>${agentHtml(ev.agent)}<time>${heure(ev.heure)}</time></header><div class="md">${markdownSur(ev.texte)}</div>`);
  for (const code of $$('pre.md-code code[class^="langue-"]', el)) {
    const langue = Couleur.langueNommee(code.className.slice(7));
    if (langue) code.innerHTML = Couleur.bloc(code.textContent, langue);
  }
  if (!principal && ev.texte.length > LONG) {
    el.classList.add("replie");
    const b = document.createElement("button");
    b.type = "button"; b.className = "lire"; b.textContent = "Lire tout le rapport";
    b.setAttribute("aria-expanded", "false");
    b.addEventListener("click", () => {
      const replie = el.classList.toggle("replie");
      b.textContent = replie ? "Lire tout le rapport" : "Replier";
      b.setAttribute("aria-expanded", String(!replie));
    });
    el.appendChild(b);
  }
  etat.dernierLocuteur = ev.agent;
}

// « codeur écrit forge.css » : l'appel d'outil dit avec des mots.
const VERBES = { Read: "lit", Edit: "écrit", MultiEdit: "écrit", Write: "écrit", NotebookEdit: "écrit", Bash: "lance", Grep: "cherche", Glob: "cherche", WebFetch: "consulte", WebSearch: "cherche sur le web" };
function enClair(ev) {
  const detail = String(ev.detail || "");
  const objet = ["Read", "Edit", "MultiEdit", "Write", "NotebookEdit"].includes(ev.outil) ? detail.split("/").pop() : detail;
  return `${VERBES[ev.outil] || `utilise ${ev.outil}`}${objet ? ` ${objet}` : ""}`;
}
function activite(ev) {
  if (!etat.activite) {
    const el = element("details", "activite", `<summary>${icone("chevron")}<span class="derniere"></span><span class="nombre"></span></summary><ol></ol>`);
    etat.activite = { el, nombre: 0 };
  }
  const a = etat.activite;
  a.nombre += 1;
  $(".derniere", a.el).textContent = `${ev.agent} ${enClair(ev)}`;
  $(".nombre", a.el).textContent = a.nombre > 1 ? `${a.nombre} actions` : "";
  const li = document.createElement("li");
  li.innerHTML = `<span>${echapper(ev.agent)}</span><span>${echapper(ev.outil)}</span><span class="mono" title="${echapper(ev.detail)}">${echapper(ev.detail)}</span>`;
  $("ol", a.el).appendChild(li);
  etat.actions.set(ev.agent, enClair(ev));
}

function delegation(ev) {
  element("div", "relais", `${portrait(ev.agent)}<span>${agentHtml(ev.agent)} confie à</span>${portrait(ev.vers)}<span>${agentHtml(ev.vers)}</span><span class="quoi" title="${echapper(ev.consigne)}">${echapper(ev.consigne)}</span>`);
  etat.actions.set(ev.vers, ev.consigne || "");
  if (!etat.taches.has(ev.vers)) etat.taches.set(ev.vers, []);
  etat.taches.get(ev.vers).push(ev.heure || 0);
}
function retourAgent(ev) {
  const debut = etat.taches.get(ev.agent)?.shift();
  const temps = debut && ev.heure ? ` en ${duree(ev.heure - debut)}` : "";
  const el = element("div", `relais fini${ev.erreur ? " rate" : ""}${etat.rejeu ? "" : " neuf"}`,
    `<span class="jeton">${portrait(ev.agent)}<span>${agentHtml(ev.agent)} ${ev.erreur ? "n'a pas réussi" : "a fini"}${temps}</span>${icone(ev.erreur ? "fermer" : "coche")}</span>`);
  return el;
}

function bilan(ev) {
  const parts = Object.entries(ev.par_agent || {}).sort((x, y) => y[1].cout_usd - x[1].cout_usd);
  const titre = `${ev.erreur ? "Interrompu après" : "Terminé en"} ${duree(ev.duree_ms / 1000)}, ${dollars(ev.cout_usd)}`;
  element("details", "bilan", `<summary>${icone("chevron")}${titre}</summary><table>${parts.map(([nom, p]) =>
    `<tr><td>${portrait(nom)}${echapper(nom)}</td><td>${dollars(p.cout_usd)}</td></tr>`).join("")}</table>`);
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

const titrePlan = (texte) => `<h3>${texte}<span class="avance"></span></h3>`;
function majAvancePlan() {
  const lis = etat.plan ? $$("li", etat.plan) : [];
  if (lis.length) $(".avance", etat.plan).textContent = `${lis.filter((l) => l.dataset.etat === "fait").length} sur ${lis.length}`;
}
function planLance() { if (etat.plan && $(".lancer", etat.plan)) $("h3", etat.plan).firstChild.textContent = "Plan lancé"; }
function afficherPlan(ev) {
  $$(".plan .lancer").forEach((b) => b.remove()); // un seul plan en attente à la fois
  const el = element("div", "plan", `${titrePlan(ev.propose ? "Plan proposé" : "Plan")}<ol>${ev.taches.map((t) => `<li data-id="${t.id}" data-etat="${t.etat}">
      ${portrait(t.agent)}<span class="qui-tache">${echapper(t.agent)}</span><span class="quoi">${markdownEnLigneSur(t.tache)}</span>
      <span class="etat">${icone("coche", "icone-fait")}${icone("fermer", "icone-echec")}</span></li>`).join("")}</ol>`);
  if (ev.propose) {
    const zone = document.createElement("div");
    zone.className = "lancer";
    zone.innerHTML = `<button type="button" class="bouton-braise">Lancer ce plan</button><span class="discret petit">ou écris ce qu'il faut changer</span>`;
    zone.querySelector("button").addEventListener("click", () => { planLance(); envoyerTexte("Lance le plan.", false); });
    el.appendChild(zone);
  }
  etat.plan = el;
}

// Demandes d'accord : une zone fixe au-dessus de la saisie, présente dans toutes les vues.
function majAccords() {
  const zone = $("#accords");
  zone.hidden = !etat.accords.size;
  for (const el of $$(".demande-accord", zone)) if (!etat.accords.has(el.dataset.id)) el.remove();
  for (const ev of etat.accords.values()) {
    if ($(`.demande-accord[data-id="${CSS.escape(ev.id)}"]`, zone)) continue;
    const el = document.createElement("div");
    el.className = "demande-accord";
    el.dataset.id = ev.id;
    el.innerHTML = `${portrait(ev.agent)}<p>${agentHtml(ev.agent)} demande ton accord. ${echapper(ev.raison)}</p>
      <div class="commande">${echapper(ev.commande)}</div>
      <div class="boutons"><button type="button" class="bouton" data-ok="0">Refuser</button><button type="button" class="bouton-braise" data-ok="1">Autoriser</button></div>`;
    $$("button", el).forEach((b) => b.addEventListener("click", () => {
      if (etat.ws?.readyState !== WebSocket.OPEN) return toast("Connexion perdue : réessaie dans un instant.", true);
      $$("button", el).forEach((x) => { x.disabled = true; });
      etat.ws.send(JSON.stringify({ type: "accord", id: ev.id, ok: b.dataset.ok === "1" }));
    }));
    zone.appendChild(el);
  }
  document.title = etat.accords.size ? "Accord demandé, Forge" : "Forge";
}

function recevoir(ev) {
  const c = etat.compteurs;
  if (ev.type !== "historique") Scene.evenement(ev, etat.rejeu);
  switch (ev.type) {
    case "historique":
      rejouer(ev);
      return;
    case "demande":
      if (ev.texte.startsWith("Lance le plan")) planLance();
      etat.actions.clear();
      $$(".plan .lancer").forEach((b) => b.remove());
      element("div", "demande", `<div>${ev.plan_seul ? '<span class="mode">Plan seul</span>' : ""}${echapper(ev.texte)}</div>`);
      if (!etat.rejeu) { defiler(); debutTravail(); }
      break;
    case "point":
      etat.points.push({ id: ev.id, texte: ev.texte, heure: ev.heure });
      afficherPoints();
      break;
    case "texte":
      message(ev);
      break;
    case "outil":
      activite(ev);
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
      delegation(ev);
      if (!etat.rejeu) marquer(ev.vers, true);
      break;
    case "retour":
      retourAgent(ev);
      if (!etat.rejeu) marquer(ev.agent, false);
      break;
    case "accord":
      etat.accords.set(ev.id, ev);
      if (!etat.rejeu) { majAccords(); statut("en attente de ton accord", true); notifier("notifier_accord", `${ev.agent} attend ton accord`, ev.raison); }
      return;
    case "accord_rendu": {
      const demande = etat.accords.get(ev.id);
      etat.accords.delete(ev.id);
      if (demande) note(ev.ok ? "Tu as autorisé cette commande." : "Cette commande a été refusée.", { commande: demande.commande, signe: ev.ok ? "coche" : "fermer" });
      if (!etat.rejeu) { majAccords(); if (etat.travail) statut("l'atelier travaille", true); }
      break;
    }
    case "refus":
      note(`Commande de ${ev.agent} bloquée. ${ev.raison}`, { probleme: true, commande: ev.commande });
      break;
    case "usage":
      etat.usage.set(ev.fenetre, ev);
      afficherUsage();
      alerterUsage(ev);
      return;
    case "estimation": {
      const est = $("#estimation");
      est.hidden = false;
      est.textContent = `environ ${dollars(ev.usd)}${ev.plafond ? ` sur ${dollars(ev.plafond)}` : ""}`;
      est.classList.toggle("proche", !!ev.plafond && ev.usd > ev.plafond * 0.8);
      return;
    }
    case "plafond":
      note(`Échange arrêté : le coût estimé (${dollars(ev.usd)}) dépasse ton plafond de ${dollars(ev.plafond)}.`, { probleme: true });
      break;
    case "fin": {
      c.cout += ev.cout_usd || 0;
      for (const [nom, part] of Object.entries(ev.par_agent || {})) {
        const a = compteurAgent(nom);
        a.cout += part.cout_usd;
        a.jetons += part.jetons;
      }
      bilan(ev);
      if (!etat.rejeu && etat.vueCentre === "historique") chargerSynchro(false); // les agents ont pu commiter
      break;
    }
    case "repos":
      finTravail();
      notifier("notifier_fin", `L'équipe a fini sur ${etat.courant}`, "Sa réponse t'attend dans le fil.");
      rafraichirEtat().catch(() => {});
      rafraichirChangements();
      if (etat.vueCentre === "historique") chargerHistorique();
      return;
    case "erreur":
      note(ev.message, { probleme: true });
      if (!etat.rejeu) finTravail();
      break;
    case "rembobine": {
      const n = (ev.fichiers || []).length;
      note(`${n} fichier${n > 1 ? "s" : ""} remis comme avant « ${ev.texte || "cette demande"} »${n ? ` : ${ev.fichiers.slice(0, 6).join(", ")}${n > 6 ? "…" : ""}` : ""}`);
      if (!etat.rejeu) { toast(n ? `${n} fichier${n > 1 ? "s" : ""} remis en l'état` : "Rien à changer : le dossier était déjà dans cet état"); rafraichirChangements(); }
      break;
    }
    case "nouvelle":
      viderFil();
      if (!etat.rejeu) afficherAccueil();
      break;
  }
  if (!etat.rejeu) { afficherCompteurs(); afficherEquipe(); }
}

function afficherAccueil() {
  const d = etat.depots.find((x) => x.id === etat.courant);
  const zone = $("#fil");
  if (!d) {
    zone.innerHTML = `<div class="accueil"><div class="rang" aria-hidden="true">${["principal", ...etat.equipe.map((m) => m.nom)].map((n) => portrait(n, 42)).join("")}</div>
      <h3>Choisis un dépôt pour mettre l'équipe au travail.</h3>
      <p class="discret">L'agent principal découpe ta demande et la répartit. Les push et les PR attendent ton accord, et rien ne s'écrit sur <code>main</code>.</p>
      <div class="actions-accueil"><button type="button" class="bouton-braise" data-accueil="choisir">Choisir un dépôt</button>
      <button type="button" class="bouton" data-accueil="cloner">Cloner ou créer</button></div></div>`;
    return;
  }
  const idees = ["Résume l'architecture de ce dépôt.", "Lance les tests et dis-moi ce qui échoue."];
  if (d.modifs) idees.unshift("Relis les changements en cours.");
  zone.innerHTML = `<div class="accueil">${portrait("principal", 56)}
    <h3>Que faut-il faire sur ${echapper(d.nom)} ?</h3>
    <p class="discret">Écris ta demande en bas, ou pars d'une de celles-ci. « Plan seul » montre le plan sans rien lancer.</p>
    <div class="suggestions">${idees.map((i) => `<button type="button" data-suggestion="${echapper(i)}">${echapper(i)}${icone("chevron")}</button>`).join("")}</div></div>`;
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
  etat.activite = etat.dernierLocuteur = null;
  etat.actions.clear(); etat.taches.clear(); etat.accords.clear();
  majAccords();
  afficherPoints();
}

function rejouer(ev) {
  viderFil();
  etat.rejeu = true;
  for (const e of ev.evenements) recevoir(e);
  etat.rejeu = false;
  if (!$("#fil").children.length) afficherAccueil();
  if (!ev.travaille) etat.accords.clear(); // demandes restées sans réponse avant un redémarrage
  majAccords();
  if (ev.travaille) {
    debutTravail();
    if (etat.accords.size) statut("en attente de ton accord", true);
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
  const liste = $("#liste-points");
  liste.innerHTML = "";
  if (!etat.points.length) {
    liste.innerHTML = '<li class="vide"><p>Aucun point de retour. Il y en aura un à ta première demande.</p></li>';
    return;
  }
  [...etat.points].reverse().forEach((p) => {
    const li = document.createElement("li");
    li.innerHTML = `<div><div class="texte-point">${echapper(p.texte)}</div>${p.heure ? `<span class="discret petit">${new Date(p.heure * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>` : ""}</div>
      <button type="button" class="bouton">Revenir avant</button>`;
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
    $("#entete-changements").hidden = true;
    $("#liste-changements").innerHTML = `<div class="vide"><h3>Changements illisibles</h3><p>${echapper(err.message)}</p></div>`;
    return;
  }
  if (depot !== etat.courant) return;
  $("#cpt-fichiers").textContent = r.fichiers.length;
  $("#cpt-fichiers").hidden = !r.fichiers.length;
  $("#voir-changements").setAttribute("aria-label", `Panneau du dépôt${r.fichiers.length ? ` (${r.fichiers.length} ${pluriel(r.fichiers.length, "fichier")} ${pluriel(r.fichiers.length, "modifié")})` : ""}`);
  $("#entete-changements").hidden = !r.fichiers.length;
  $("#resume-changements").innerHTML = `${r.fichiers.length} ${pluriel(r.fichiers.length, "fichier")} <span class="plus">+${r.ajouts}</span> <span class="moins">−${r.suppressions}</span>`;
  const liste = $("#liste-changements");
  const ouverts = new Set($$("details[open]", liste).map((d) => d.dataset.chemin));
  const premiere = !liste.dataset.depot || liste.dataset.depot !== depot;
  liste.dataset.depot = depot;
  liste.innerHTML = r.fichiers.length ? "" : '<div class="vide"><h3>Rien à committer</h3><p>Les fichiers modifiés par les agents, ou par toi, apparaîtront ici avec leur diff.</p></div>';
  r.fichiers.forEach((f, i) => {
    const d = document.createElement("details");
    d.className = "fichier";
    d.dataset.chemin = f.chemin;
    d.open = premiere ? i < 2 && f.ajouts + f.suppressions < 150 : ouverts.has(f.chemin);
    const coupure = f.chemin.lastIndexOf("/") + 1;
    d.innerHTML = `<summary>${icone("chevron")}<span class="chemin" title="${echapper(f.chemin)}"><b>${echapper(f.chemin.slice(coupure))}</b><span>${echapper(f.chemin.slice(0, Math.max(0, coupure - 1)))}</span></span>
      ${f.statut === "modifié" ? "" : `<span class="marque-statut">${echapper(f.statut)}</span>`}
      <span class="plus">+${f.ajouts}</span><span class="moins">−${f.suppressions}</span></summary>`;
    // Le diff n'est dessiné qu'à l'ouverture : un gros changement ne ralentit pas la page.
    const dessiner = () => { if (d.open && !$(".patch", d)) d.insertAdjacentHTML("beforeend", patchHtml(f)); };
    d.addEventListener("toggle", dessiner);
    dessiner();
    liste.appendChild(d);
  });
}
// Le diff : numéros de ligne, fond vert ou rouge, et le code coloré selon le langage du fichier.
function patchHtml(f) {
  if (!f.patch) return '<div class="patch"><div><span class="coupe">Pas d\'aperçu : fichier binaire, vide ou trop gros.</span></div></div>';
  const langue = Couleur.langueDe(f.chemin);
  let avant = 1, apres = 1;
  const lignes = f.patch.split("\n").map((l) => {
    const h = l.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/);
    if (h) { avant = Number(h[1]); apres = Number(h[2]); return `<span class="h">ligne ${apres}${h[3] ? ` : ${echapper(h[3])}` : ""}</span>`; }
    if (l.startsWith("\\")) return "";
    const signe = l[0], code = Couleur.ligne(l.slice(1), langue);
    if (signe === "+") return `<span class="a" data-n="${apres++}">+${code}</span>`;
    if (signe === "-") return `<span class="r" data-n="${avant++}">-${code}</span>`;
    avant++;
    return `<span data-n="${apres++}"> ${code}</span>`;
  });
  return `<div class="patch" tabindex="0" role="region" aria-label="Diff de ${echapper(f.chemin)}"><div>${lignes.join("")}${f.coupe ? '<span class="coupe">La suite est coupée : le fichier change trop.</span>' : ""}</div></div>`;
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
const ISSUES = { passe: "Passe", refus: "Refusée", accord: "Attend ton accord" };
async function simuler() {
  const commande = $("#sim-commande").value.trim();
  const zone = $("#verdict");
  if (!commande) { zone.className = "verdict"; zone.textContent = "Tape une commande."; return; }
  try {
    const r = await api("POST", "/api/garde", { commande, agent: $("#sim-agent").value || "principal", depot: etat.courant });
    zone.className = `verdict ${r.issue === "accord" ? "accord-requis" : r.issue}`;
    zone.innerHTML = `<b>${ISSUES[r.issue]}</b>${echapper(r.raison)}`;
  } catch (err) {
    zone.className = "verdict refus";
    zone.textContent = err.message;
  }
}
const simulerBientot = plusTard(simuler, 180);

// ——— Règles de design : communes à tous, ou charte du dépôt (DESIGN.md) ———
const DEMANDE_CHARTE = "Confie à l'agent design l'écriture de DESIGN.md pour ce dépôt, à partir de l'interface qui existe déjà : identité, couleurs, typographie, espacements, composants, à éviter. Court, sans toucher au code. Montre-moi l'essentiel pour que je valide.";
let porteeDesign = "communes";
async function ouvrirDesign(portee) {
  if (portee === "projet" && !etat.courant) return toast("Ouvre un dépôt d'abord.", true);
  try {
    const r = await api("GET", `/api/design${etat.courant ? `?depot=${encodeURIComponent(etat.courant)}` : ""}`);
    porteeDesign = portee;
    const projet = portee === "projet";
    $("#titre-design").textContent = projet ? `Charte de ${etat.courant}` : "Règles de design communes";
    $("#aide-design").textContent = !projet ? "Tous les agents les reçoivent, dans tous les dépôts, dès leur prochaine demande."
      : r.projet === null ? "Ce dépôt n'a pas de charte : les agents suivent les règles communes et le style en place. Écris-la ici, ou demande-la à l'agent design."
      : "Le fichier DESIGN.md du dépôt. Il passe avant les règles communes, et se commite avec le projet.";
    $("#texte-design").value = (projet ? r.projet : r.communes) ?? "";
    $("#demander-charte").hidden = !projet || r.projet !== null;
    $("#erreur-design").hidden = true;
    fermerTiroirs();
    $("#dialogue-design").showModal();
  } catch (err) { toast(err.message, true); }
}
async function enregistrerDesign(e) {
  e.preventDefault();
  try {
    await api("PUT", "/api/design", { portee: porteeDesign, depot: etat.courant, texte: $("#texte-design").value });
    $("#dialogue-design").close();
    toast(porteeDesign === "projet" ? "DESIGN.md enregistré" : "Règles communes enregistrées");
    if (porteeDesign === "projet") rafraichirChangements();
  } catch (err) {
    $("#erreur-design").textContent = err.message;
    $("#erreur-design").hidden = false;
  }
}
// On prépare la demande dans la saisie : c'est toi qui l'envoies.
function demanderCharte() {
  $("#dialogue-design").close();
  vueCentre("fil");
  $("#texte").value = DEMANDE_CHARTE;
  $("#texte").focus();
}

// ——— CLAUDE.md ———
async function voirClaude() {
  if (!etat.courant) return;
  try {
    const r = await api("GET", `/api/claude-md?depot=${encodeURIComponent(etat.courant)}`);
    $("#titre-claude").textContent = `CLAUDE.md de ${etat.courant}`;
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
    const vue = $("#vue-forge");
    vue.scrollLeft = (vue.scrollWidth - vue.clientWidth) / 2; // sur mobile : centré sur le foyer
  }
  if (nom === "historique") { chargerSynchro(true); chargerHistorique(); }
  if (nom === "fil") defiler();
}

const videGraphe = (titre, texte) => `<li class="vide"><h3>${titre}</h3><p>${echapper(texte)}</p></li>`;
const LARGEURS_SQUELETTE = [60, 45, 70, 35, 55, 65, 40];
async function chargerHistorique() {
  const graphe = $("#graphe");
  if (!etat.courant) {
    $("#resume-historique").textContent = "";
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
      $("#resume-historique").textContent = "";
      graphe.innerHTML = videGraphe("Aucun commit pour l'instant", "Le premier commit d'un agent ou le tien apparaîtra ici, avec ses branches.");
      return;
    }
    const branches = new Set(d.commits.flatMap((c) => c.refs.filter((r) => r.genre !== "etiquette").map((r) => r.nom)));
    $("#resume-historique").textContent = `${d.complet ? "" : "Les "}${d.commits.length} ${d.complet ? "" : "derniers "}commits, ${branches.size} branche${branches.size > 1 ? "s" : ""}`;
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
  const voyant = '<span class="vif" aria-hidden="true"></span>';
  const enLigne = !!(d && d.distant && d.branche && d.amont);
  const aPousser = !!(d && d.distant && d.branche && (!d.amont || d.avance > 0));
  const aTirer = enLigne && d.retard > 0;

  if (!etat.courant) compteur.textContent = "Choisis un dépôt.";
  else if (!d) compteur.innerHTML = s.chargement ? `${voyant}<span class="discret">Interrogation de GitHub…</span>` : "";
  else if (!d.distant) compteur.innerHTML = '<span class="discret">Pas de dépôt distant</span>';
  else if (!d.branche) compteur.innerHTML = '<span class="discret">HEAD détachée : rien à synchroniser</span>';
  else if (!d.amont) compteur.innerHTML = '<span class="sens">Branche pas encore en ligne</span>';
  else if (!d.avance && !d.retard) compteur.innerHTML = `<span class="sens a-jour">${icone("coche")}À jour avec GitHub</span>`;
  else compteur.innerHTML = [d.avance && `<span class="sens">${icone("envoyer")}${d.avance} ${pluriel(d.avance, "commit")} à envoyer</span>`, d.retard && `<span class="sens">${icone("recevoir")}${d.retard} ${pluriel(d.retard, "commit")} à récupérer</span>`].filter(Boolean).join("");

  const morceaux = [];
  if (d?.branche) morceaux.push(`${echapper(d.branche)}${d.amont ? ` suit ${echapper(d.amont)}` : ""}`);
  if (s.chargement && d) morceaux.push("vérification en cours");
  else if (d && d.distant && !d.fetch && d.erreur) morceaux.push(`<span title="${echapper(d.erreur)}">GitHub injoignable, chiffres peut-être en retard</span>`);
  detail.innerHTML = morceaux.join(", ");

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
  pull.innerHTML = s.action === "pull" ? "Pull…" : `${icone("recevoir")}Pull`;
  push.innerHTML = s.action === "push" ? "Push…" : `${icone("envoyer")}Push`;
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
    { genre: "action", nom: "Règles de design communes", faire: () => ouvrirDesign("communes") },
    { genre: "action", nom: "Charte de design du dépôt", detail: "DESIGN.md", faire: () => ouvrirDesign("projet"), si: () => etat.courant },
    { genre: "action", nom: "Lire le CLAUDE.md", faire: voirClaude, si: () => etat.courant },
    { genre: "action", nom: "Basculer « Plan seul »", faire: () => $("#plan-seul").click() },
    { genre: "action", nom: "Paramètres", detail: "⌘,", faire: () => ouvrirParametres() },
    { genre: "action", nom: "Changer de thème", faire: themeSuivant },
    { genre: "vue", nom: "Fil de discussion", faire: () => vueCentre("fil") },
    { genre: "vue", nom: "La forge", detail: "l'équipe au travail", faire: () => vueCentre("forge") },
    { genre: "vue", nom: "Historique git", detail: "graphe des branches", faire: () => vueCentre("historique"), si: () => etat.courant },
  ].filter((a) => !a.si || a.si());
  const depots = etat.depots.map((d) => ({ genre: "dépôt", nom: d.id, detail: d.branche, faire: () => choisir(d.id) }));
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
    li.innerHTML = `<span>${echapper(x.nom)}</span><span class="detail">${echapper(x.detail || "")}</span><span class="genre">${x.genre}</span>`;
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
  $("#stop").hidden = false;
  $("#saisie").classList.add("occupee"); // les réglages ne changent rien à un échange déjà lancé
  $("#envoyer").hidden = true; // pendant le travail, « Arrêter » prend sa place
  statut("l'atelier travaille", true);
  marquer("principal", true);
  afficherSynchro();
}
function finTravail() {
  etat.travail = false;
  Scene.travail(false);
  etat.actifs.clear();
  const ouvert = etat.ws && etat.ws.readyState === WebSocket.OPEN;
  $("#stop").hidden = $("#estimation").hidden = true;
  $("#saisie").classList.remove("occupee");
  $("#envoyer").hidden = false;
  $("#envoyer").disabled = !ouvert;
  statut("");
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
  $("#saisie").classList.remove("occupee");
  $("#envoyer").hidden = false;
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
  statut("connexion");
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?depot=${encodeURIComponent(id)}`);
  etat.ws = ws;
  ws.onopen = () => {
    $("#hors-ligne").hidden = true;
    statut("");
    $("#texte").disabled = false;
    $("#envoyer").disabled = etat.travail;
    if (!matchMedia("(max-width: 760px)").matches) $("#texte").focus();
  };
  ws.onmessage = (m) => recevoir(JSON.parse(m.data));
  ws.onclose = () => {
    if (etat.ws !== ws) return;
    $("#hors-ligne").hidden = false;
    statut("connexion perdue, nouvel essai");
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
  $("#version").textContent = d.version;
  const premier = !etat.reglages;
  if (!$("#parametres").open) recevoirReglages(d.reglages);
  if (premier) {
    appliquerDepart();
    if (d.reglages.vue !== "reprendre") vueCentre(d.reglages.vue);
  }
  afficherDepots();
  afficherEquipe();
  afficherUsage();
  majEnteteDepot();
}

// ——— Branchements ———
$("#filtre").addEventListener("input", afficherDepots);
$("#saisie").addEventListener("submit", envoyer);
$("#modele").addEventListener("change", afficherEquipe); // pour cette page seulement ; le défaut est dans les paramètres
$("#texte").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) envoyer(e); });
$("#stop").addEventListener("click", () => etat.ws?.send(JSON.stringify({ type: "stop" })));
$("#nouvelle").addEventListener("click", () => $("#dialogue-nouvelle").showModal());
$("#confirmer-nouvelle").addEventListener("click", () => {
  $("#dialogue-nouvelle").close();
  etat.ws?.send(JSON.stringify({ type: "nouvelle" }));
});
// Réglages de l'échange : tiroir sous le champ sur mobile, pastille quand ils s'écartent des valeurs par défaut.
function majPointReglages() {
  const r = etat.reglages;
  $("#point-reglages").hidden = !r || ($("#plan-seul").checked === r.plan_seul && $("#plafond").value === versChamp(r.plafond) && $("#modele").value === r.modele && $("#effort").value === r.effort);
}
// Le panneau reste ouvert au clic ailleurs (pour ne pas gêner la saisie) ; Échap le ferme et rend le focus au bouton.
const basculerReglages = (ouvert) => {
  $("#reglages").classList.toggle("ouvert", ouvert);
  $("#ouvrir-reglages").setAttribute("aria-expanded", String(ouvert));
};
$("#ouvrir-reglages").addEventListener("click", () => basculerReglages(!$("#reglages").classList.contains("ouvert")));
for (const id of ["plan-seul", "plafond", "modele", "effort"]) $(`#${id}`).addEventListener("change", majPointReglages);
$("#voir-claude").addEventListener("click", voirClaude);
$("#regles-communes").addEventListener("click", () => ouvrirDesign("communes"));
$("#charte-projet").addEventListener("click", () => ouvrirDesign("projet"));
$("#form-design").addEventListener("submit", enregistrerDesign);
$("#demander-charte").addEventListener("click", demanderCharte);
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
matchMedia("(max-width: 1240px)").addEventListener("change", () => { fermerTiroirs(); majBoutonChangements(); });
setInterval(afficherUsage, 60_000); // les comptes à rebours avancent
setInterval(() => { if (!document.hidden) rafraichirEtat().catch(() => {}); }, 30_000);

// ——— Démarrage ———
Scene.init($("#toile"), $("#calque"));
$$("[data-portrait]").forEach((i) => { i.src = Scene.portrait(i.dataset.portrait); });
Scene.cout = (nom) => dollars(etat.compteurs?.parAgent[nom]?.cout || 0);
appliquerTheme(document.documentElement.dataset.theme || "auto");
if (localStorage.getItem("forge-droite") === "0") document.body.classList.add("sans-droite");
majBoutonChangements();
afficherPoints();
etat.compteurs = compteursVides();
if (!localStorage.getItem("forge-depot")) afficherAccueil(); // sinon : le dépôt repris l'affichera
vueCentre(["fil", "forge", "historique"].includes(localStorage.getItem("forge-vue")) ? localStorage.getItem("forge-vue") : "fil");
function demarrer() {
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
}
window.addEventListener("DOMContentLoaded", demarrer); // après forge-parametres.js
