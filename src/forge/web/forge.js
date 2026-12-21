// Forge : page unique. Liste des dépôts, équipe, fil de discussion en direct.
"use strict";

const $ = (s) => document.querySelector(s);
const etat = {
  depots: [],
  equipe: [],
  courant: null,   // id du dépôt choisi
  ws: null,
  travail: false,
  fils: new Map(), // id du dépôt → nœuds du fil (on garde l'historique en changeant de dépôt)
  compteurs: new Map(),
};

// ——— Utilitaires ———
const echapper = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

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

const euros = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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

// ——— Équipe ———
function afficherEquipe(actifs = new Map()) {
  const zone = $("#equipe");
  zone.innerHTML = "";
  const membres = [{ nom: "principal", description: "Reçoit ta demande et répartit le travail." }, ...etat.equipe];
  const cpt = compteursCourants();
  for (const m of membres) {
    const el = document.createElement("span");
    el.className = "membre" + (actifs.get(m.nom) ? " actif" : "");
    el.title = m.description;
    const nb = cpt.parAgent[m.nom] ? `<span class="nb">×${cpt.parAgent[m.nom]}</span>` : "";
    el.innerHTML = `<span class="voyant"></span>${echapper(m.nom)}${nb}`;
    zone.appendChild(el);
  }
}

const actifs = new Map();
function marquer(agent, actif) {
  if (actif) actifs.set(agent, (actifs.get(agent) || 0) + 1);
  else actifs.set(agent, Math.max(0, (actifs.get(agent) || 0) - 1));
  afficherEquipe(actifs);
}

// ——— Compteurs ———
function compteursCourants() {
  if (!etat.compteurs.has(etat.courant)) etat.compteurs.set(etat.courant, { cout: 0, deleg: 0, duree: null, parAgent: {} });
  return etat.compteurs.get(etat.courant);
}
function afficherCompteurs() {
  const c = compteursCourants();
  $("#cpt-cout").textContent = `${euros.format(c.cout)} $`;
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
}
function bulle(classe, qui, html) {
  const el = document.createElement("div");
  el.className = `bulle ${classe}`;
  el.innerHTML = (qui ? `<div class="qui">${echapper(qui)}</div>` : "") + html;
  ajouter(el);
}
function ligne(classe, etiquette, detail) {
  const el = document.createElement("div");
  el.className = `ligne ${classe}`;
  el.innerHTML = `<span class="etiquette">${echapper(etiquette)}</span><span class="detail" title="${echapper(detail)}">${echapper(detail)}</span>`;
  ajouter(el);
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
    case "delegation":
      c.deleg += 1;
      c.parAgent[ev.vers] = (c.parAgent[ev.vers] || 0) + 1;
      ligne("delegation", `→ ${ev.vers}`, ev.consigne);
      marquer(ev.vers, true);
      break;
    case "retour":
      ligne("retour", `✓ ${ev.agent}`, ev.erreur ? "a échoué" : "a rendu son travail");
      marquer(ev.agent, false);
      break;
    case "refus":
      ligne("refus", "refusé", `${ev.raison} (${ev.commande})`);
      break;
    case "fin":
      c.cout += ev.cout_usd || 0;
      c.duree = ev.duree_ms;
      ligne("fin", ev.erreur ? "interrompu" : "terminé",
        `${Math.round(ev.duree_ms / 1000)} s · ${ev.tours} tours · ${euros.format(ev.cout_usd || 0)} $`);
      finTravail();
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
  afficherEquipe(actifs);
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
  if (!texte || !etat.ws || etat.travail) return;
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
async function demarrer() {
  const r = await fetch("/api/etat");
  const donnees = await r.json();
  etat.depots = donnees.depots;
  etat.equipe = donnees.equipe;
  $("#version").textContent = `v${donnees.version}`;
  $("#racine").textContent = `${donnees.depots.length} dépôts · ${donnees.racine}`;
  afficherDepots();
  afficherEquipe();
}

$("#filtre").addEventListener("input", afficherDepots);
$("#saisie").addEventListener("submit", envoyer);
$("#texte").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) envoyer(e);
});
$("#stop").addEventListener("click", () => etat.ws && etat.ws.send(JSON.stringify({ type: "stop" })));
$("#nouvelle").addEventListener("click", () => etat.ws && etat.ws.send(JSON.stringify({ type: "nouvelle" })));
$("#ouvrir-depots").addEventListener("click", () => document.body.classList.toggle("tiroir"));

demarrer();
