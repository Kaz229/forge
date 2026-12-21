// Forge : page unique. Dépôts, équipe, fil de discussion en direct, usage Claude.
"use strict";

const $ = (s) => document.querySelector(s);
const etat = {
  depots: [],
  equipe: [],
  outils: [],
  modeles: [],
  usage: new Map(), // fenêtre → dernière info d'usage Claude
  courant: null,    // id du dépôt choisi
  ws: null,
  travail: false,
  fils: new Map(),  // id du dépôt → nœud du fil (l'historique reste en changeant de dépôt)
  compteurs: new Map(),
  plans: new Map(), // id du dépôt → bloc du plan en cours
};
const actifs = new Map();

// ——— Utilitaires ———
const echapper = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dollars = (n) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0)} $`;

function markdown(texte) {
  const blocs = echapper(texte).split(/```(?:[\w-]*)\n?([\s\S]*?)```/g);
  return blocs.map((morceau, i) => {
    if (i % 2) return `<pre><code>${morceau}</code></pre>`;
    return morceau.split(/\n{2,}/).filter((p) => p.trim()).map((p) =>
      "<p>" + p
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\n/g, "<br>") + "</p>"
    ).join("");
  }).join("");
}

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
  if (d <= 0) return "repart maintenant";
  if (d < 3600) return `repart dans ${Math.ceil(d / 60)} min`;
  if (d < 86400) return `repart dans ${Math.floor(d / 3600)} h ${String(Math.round((d % 3600) / 60)).padStart(2, "0")}`;
  return "repart " + new Date(secondes * 1000).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" });
}

// ——— Dépôts ———
function afficherDepots() {
  const filtre = $("#filtre").value.trim().toLowerCase();
  const liste = $("#liste-depots");
  liste.innerHTML = "";
  for (const d of etat.depots) {
    if (filtre && !d.id.toLowerCase().includes(filtre)) continue;
    const li = document.createElement("li");
    const modifs = d.modifs ? `<span class="modifs mono">${d.modifs} modif${d.modifs > 1 ? "s" : ""}</span>` : "";
    li.innerHTML = `<button type="button" aria-current="${d.id === etat.courant}">
      <span class="depot-nom">${echapper(d.id)}</span>${modifs}
      <span class="depot-meta mono">${echapper(d.branche)} · ${ilYa(d.date_commit)}</span>
    </button>`;
    li.querySelector("button").addEventListener("click", () => choisir(d.id));
    liste.appendChild(li);
  }
}

// ——— Usage Claude ———
const FENETRES = { five_hour: "Session (5 h)", seven_day: "Semaine", seven_day_opus: "Semaine · Opus", seven_day_sonnet: "Semaine · Sonnet", overage: "Dépassement" };

function afficherUsage() {
  const zone = $("#jauges");
  if (!etat.usage.size) return;
  zone.innerHTML = "";
  for (const u of etat.usage.values()) {
    const pct = u.utilisation == null ? null : Math.round(u.utilisation * 100);
    const alerte = u.statut !== "allowed" || (pct ?? 0) >= 80;
    const el = document.createElement("div");
    el.className = "jauge" + (alerte ? " alerte" : "");
    el.innerHTML = `
      <div class="jauge-tete"><span>${echapper(FENETRES[u.fenetre] || u.fenetre)}</span>
        <b>${pct == null ? (u.statut === "rejected" ? "épuisé" : "ok") : `${pct} % utilisé`}</b></div>
      ${pct == null ? "" : `<div class="jauge-barre"><span style="width:${Math.min(100, pct)}%"></span></div>`}
      <div class="jauge-pied">${pct == null ? "" : `reste ${100 - Math.min(100, pct)} % · `}${dansCombien(u.reinitialisation)}</div>`;
    zone.appendChild(el);
  }
}

// ——— Équipe ———
function afficherEquipe() {
  const zone = $("#equipe");
  zone.innerHTML = "";
  const cpt = etat.courant ? compteursCourants() : { parAgent: {} };
  const puce = (nom, description, cliquable) => {
    const el = document.createElement(cliquable ? "button" : "span");
    if (cliquable) el.type = "button";
    el.className = "membre" + (actifs.get(nom) ? " actif" : "") + (cliquable ? "" : " principal-puce");
    el.title = cliquable ? `${description}\n(cliquer pour modifier)` : description;
    const c = cpt.parAgent[nom];
    const infos = c ? `<span class="cout">${c.deleg ? `×${c.deleg} · ` : ""}${dollars(c.cout)}</span>` : "";
    el.innerHTML = `<span class="voyant"></span>${echapper(nom)}${infos}`;
    if (cliquable) el.addEventListener("click", () => ouvrirEditeur(etat.equipe.find((m) => m.nom === nom)));
    zone.appendChild(el);
  };
  puce("principal", "Reçoit ta demande, la découpe et la répartit.", false);
  for (const m of etat.equipe) puce(m.nom, m.description, true);
  const ajout = document.createElement("button");
  ajout.type = "button";
  ajout.className = "membre ajout";
  ajout.textContent = "+ agent";
  ajout.addEventListener("click", () => ouvrirEditeur(null));
  zone.appendChild(ajout);
}

function marquer(agent, actif) {
  actifs.set(agent, Math.max(0, (actifs.get(agent) || 0) + (actif ? 1 : -1)));
  afficherEquipe();
}

// ——— Éditeur d'agent ———
let enEdition = null;

function ouvrirEditeur(membre) {
  enEdition = membre;
  const f = $("#form-agent");
  f.reset();
  $("#titre-editeur").textContent = membre ? `Agent ${membre.nom}` : "Nouvel agent";
  f.nom.value = membre ? membre.nom : "";
  f.nom.readOnly = !!membre;
  f.description.value = membre ? membre.description : "";
  f.consignes.value = membre ? membre.consignes : "";
  f.modele.innerHTML = etat.modeles.map((m) => `<option value="${m}">${m === "inherit" ? "comme l'agent principal" : m}</option>`).join("");
  f.modele.value = membre ? membre.modele : "inherit";
  $("#choix-outils").innerHTML = etat.outils.map((o) =>
    `<label><input type="checkbox" value="${o}" ${membre && membre.outils && membre.outils.includes(o) ? "checked" : ""}>${o}</label>`
  ).join("");
  $("#supprimer-agent").hidden = !membre;
  $("#erreur-agent").hidden = true;
  $("#editeur").showModal();
}

async function appelEquipe(methode, url, corps) {
  const r = await fetch(url, {
    method: methode,
    headers: { "Content-Type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const donnees = await r.json();
  if (!r.ok) throw new Error(donnees.detail || "Erreur");
  etat.equipe = donnees.equipe;
  afficherEquipe();
}

async function enregistrerAgent(e) {
  e.preventDefault();
  const f = $("#form-agent");
  const corps = {
    nom: f.nom.value.trim(),
    description: f.description.value,
    consignes: f.consignes.value,
    modele: f.modele.value,
    outils: [...document.querySelectorAll("#choix-outils input:checked")].map((i) => i.value),
  };
  try {
    if (enEdition) await appelEquipe("PUT", `/api/agents/${encodeURIComponent(enEdition.nom)}`, corps);
    else await appelEquipe("POST", "/api/agents", corps);
    $("#editeur").close();
  } catch (err) {
    $("#erreur-agent").textContent = err.message;
    $("#erreur-agent").hidden = false;
  }
}

async function supprimerAgent() {
  if (!enEdition || !confirm(`Supprimer l'agent « ${enEdition.nom} » ? Son fichier sera effacé.`)) return;
  try {
    await appelEquipe("DELETE", `/api/agents/${encodeURIComponent(enEdition.nom)}`);
    $("#editeur").close();
  } catch (err) {
    $("#erreur-agent").textContent = err.message;
    $("#erreur-agent").hidden = false;
  }
}

// ——— Compteurs ———
function compteursCourants() {
  if (!etat.compteurs.has(etat.courant)) etat.compteurs.set(etat.courant, { cout: 0, deleg: 0, duree: null, parAgent: {} });
  return etat.compteurs.get(etat.courant);
}
function compteurAgent(nom) {
  const c = compteursCourants();
  return (c.parAgent[nom] ||= { deleg: 0, cout: 0, jetons: 0 });
}
function afficherCompteurs() {
  const c = compteursCourants();
  $("#cpt-cout").textContent = dollars(c.cout);
  $("#cpt-deleg").textContent = c.deleg;
  $("#cpt-duree").textContent = c.duree == null ? "–" : `${Math.round(c.duree / 1000)} s`;
}

// ——— Fil ———
function fil() {
  if (!etat.fils.has(etat.courant)) etat.fils.set(etat.courant, document.createElement("div"));
  return etat.fils.get(etat.courant);
}
function ajouter(noeud) {
  fil().appendChild(noeud);
  const zone = $("#fil");
  zone.scrollTop = zone.scrollHeight;
  return noeud;
}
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

function afficherPlan(taches) {
  const el = document.createElement("div");
  el.className = "plan";
  el.innerHTML = `<h4>Plan · ${taches.length} tâche${taches.length > 1 ? "s" : ""}</h4><ol>${taches.map((t) =>
    `<li data-id="${t.id}" data-etat="${t.etat}"><span class="qui-tache">${echapper(t.agent)}</span><span class="quoi">${echapper(t.tache)}</span></li>`
  ).join("")}</ol>`;
  etat.plans.set(etat.courant, el);
  ajouter(el);
}
function majTache(id, etatTache) {
  const plan = etat.plans.get(etat.courant);
  const li = plan && plan.querySelector(`li[data-id="${id}"]`);
  if (li) li.dataset.etat = etatTache;
}

function afficherAccord(ev) {
  const el = document.createElement("div");
  el.className = "accord-bloc";
  el.dataset.id = ev.id;
  el.innerHTML = `<p><strong>${echapper(ev.agent)}</strong> demande ton accord : ${echapper(ev.raison)}</p>
    <pre>${echapper(ev.commande)}</pre>
    <div class="boutons"><button type="button" class="bouton-plein" data-ok="1">Autoriser</button>
    <button type="button" class="bouton-fantome" data-ok="0">Refuser</button></div>
    <span class="verdict"></span>`;
  el.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    etat.ws.send(JSON.stringify({ type: "accord", id: ev.id, ok: b.dataset.ok === "1" }));
  }));
  ajouter(el);
  statut("en attente de ton accord", true);
}
function accordRendu(ev) {
  const el = fil().querySelector(`.accord-bloc[data-id="${ev.id}"]`);
  if (!el) return;
  el.classList.add("rendu");
  el.querySelector(".verdict").textContent = ev.ok ? "✓ autorisé" : "✗ refusé";
  if (etat.travail) statut("l'atelier travaille…", true);
}

function recevoir(ev) {
  const c = compteursCourants();
  switch (ev.type) {
    case "texte":
      bulle(`agent ${ev.agent === "principal" ? "principal" : ""}`, ev.agent, markdown(ev.texte));
      break;
    case "outil":
      ligne("outil", ev.agent === "principal" ? ev.outil : `${ev.agent} › ${ev.outil}`, ev.detail);
      break;
    case "plan":
      afficherPlan(ev.taches);
      break;
    case "tache":
      majTache(ev.id, ev.etat);
      break;
    case "delegation":
      c.deleg += 1;
      compteurAgent(ev.vers).deleg += 1;
      ligne("delegation", `→ ${ev.vers}`, ev.consigne);
      marquer(ev.vers, true);
      break;
    case "retour":
      ligne("retour", `✓ ${ev.agent}`, ev.erreur ? "a échoué" : "a rendu son travail");
      marquer(ev.agent, false);
      break;
    case "accord":
      afficherAccord(ev);
      break;
    case "accord_rendu":
      accordRendu(ev);
      break;
    case "refus":
      ligne("refus", "refusé", `${ev.agent} : ${ev.raison} (${ev.commande})`);
      break;
    case "usage":
      etat.usage.set(ev.fenetre, ev);
      afficherUsage();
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
      break;
    }
    case "repos":
      finTravail();
      rafraichirDepots();
      break;
    case "erreur":
      ligne("erreur", "erreur", ev.message);
      finTravail();
      break;
    case "nouvelle":
      fil().innerHTML = "";
      etat.compteurs.delete(etat.courant);
      ligne("fin", "nouvelle", "conversation vide, l'agent repart de zéro");
      break;
  }
  afficherCompteurs();
  afficherEquipe();
}

// ——— Connexion ———
function statut(texte, travail = false) {
  const s = $("#statut");
  s.textContent = texte;
  s.classList.toggle("travail", travail);
}
function finTravail() {
  etat.travail = false;
  actifs.clear();
  $("#stop").hidden = true;
  $("#envoyer").disabled = false;
  statut("prêt");
}

function choisir(id) {
  if (etat.ws) etat.ws.close();
  etat.courant = id;
  etat.travail = false;
  actifs.clear();
  document.body.classList.remove("tiroir");
  const d = etat.depots.find((x) => x.id === id);
  $("#nom-depot").textContent = d.nom;
  const puce = $("#branche-depot");
  puce.hidden = false;
  puce.textContent = d.branche;
  puce.classList.toggle("protegee", ["main", "master"].includes(d.branche));
  const zone = $("#fil");
  zone.innerHTML = "";
  zone.appendChild(fil());
  afficherDepots();
  afficherEquipe();
  afficherCompteurs();

  statut("connexion…");
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?depot=${encodeURIComponent(id)}`);
  etat.ws = ws;
  ws.onopen = () => {
    statut("prêt");
    $("#texte").disabled = false;
    $("#envoyer").disabled = false;
    $("#nouvelle").disabled = false;
    $("#texte").focus();
  };
  ws.onmessage = (m) => recevoir(JSON.parse(m.data));
  ws.onclose = () => {
    if (etat.ws !== ws) return;
    statut("déconnecté");
    $("#texte").disabled = true;
    $("#envoyer").disabled = true;
  };
}

function envoyer(e) {
  e.preventDefault();
  const texte = $("#texte").value.trim();
  if (!texte || !etat.ws || etat.ws.readyState !== WebSocket.OPEN || etat.travail) return;
  bulle("moi", "", echapper(texte));
  etat.ws.send(JSON.stringify({ type: "message", texte }));
  $("#texte").value = "";
  etat.travail = true;
  $("#stop").hidden = false;
  $("#envoyer").disabled = true;
  statut("l'atelier travaille…", true);
  marquer("principal", true);
}

// ——— Démarrage ———
async function rafraichirDepots() {
  const donnees = await (await fetch("/api/etat")).json();
  etat.depots = donnees.depots;
  etat.equipe = donnees.equipe;
  etat.outils = donnees.outils;
  etat.modeles = donnees.modeles;
  for (const u of donnees.usage) etat.usage.set(u.fenetre, u);
  $("#version").textContent = `v${donnees.version}`;
  $("#racine").textContent = `${donnees.depots.length} dépôts · ${donnees.racine}`;
  const d = etat.depots.find((x) => x.id === etat.courant);
  if (d) {
    $("#branche-depot").textContent = d.branche;
    $("#branche-depot").classList.toggle("protegee", ["main", "master"].includes(d.branche));
  }
  afficherDepots();
  afficherEquipe();
  afficherUsage();
}

$("#filtre").addEventListener("input", afficherDepots);
$("#saisie").addEventListener("submit", envoyer);
$("#texte").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) envoyer(e);
});
$("#stop").addEventListener("click", () => etat.ws && etat.ws.send(JSON.stringify({ type: "stop" })));
$("#nouvelle").addEventListener("click", () => etat.ws && etat.ws.send(JSON.stringify({ type: "nouvelle" })));
$("#ouvrir-depots").addEventListener("click", () => document.body.classList.toggle("tiroir"));
$("#form-agent").addEventListener("submit", enregistrerAgent);
$("#annuler-agent").addEventListener("click", () => $("#editeur").close());
$("#supprimer-agent").addEventListener("click", supprimerAgent);
setInterval(afficherUsage, 60_000); // les comptes à rebours avancent

rafraichirDepots();
