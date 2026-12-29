// Paramètres de Forge. Chaque changement part tout de suite au serveur (data/reglages.json) ;
// le thème et l'autorisation de notifier restent propres au navigateur.
"use strict";

// ——— Fenêtre ———
function ongletParametres(nom) {
  $$("#parametres [data-parametres]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.parametres === nom)));
  $$("#parametres .corps-parametres > section").forEach((s) => { s.hidden = s.id !== `param-${nom}`; });
  erreurParametres("");
  if (nom === "claude") chargerConnexion();
  if (nom === "donnees") chargerDonnees();
}
async function ouvrirParametres(onglet = "general") {
  fermerTiroirs();
  ongletParametres(onglet);
  if (!$("#parametres").open) { $("#parametres").showModal(); $(`[data-parametres="${onglet}"]`).focus(); }
  try {
    const r = await api("GET", "/api/reglages");
    recevoirReglages(r.reglages);
    $("#champ-racine").value = r.racine;
    $("#champ-racine").placeholder = r.racine_defaut;
    $("#champ-racine").disabled = $("#form-racine button").disabled = r.racine_imposee;
    if (r.racine_imposee) $("#aide-racine").textContent = "Imposé au lancement par la variable FORGE_RACINE.";
  } catch (err) { erreurParametres(err.message); }
}
function erreurParametres(texte) {
  $("#erreur-parametres").hidden = !texte;
  $("#erreur-parametres").textContent = texte;
}

// ——— Valeurs ———
const versChamp = (v) => (v == null ? "" : String(v));
function depuisChamp(champ) {
  if (champ.type === "checkbox") return champ.checked;
  if (champ.value === "") return null;
  return Number.isNaN(Number(champ.value)) ? champ.value : Number(champ.value);
}
function recevoirReglages(r) {
  etat.reglages = r;
  for (const c of $$("[data-reglage]")) {
    if (c.type === "checkbox") c.checked = r[c.dataset.reglage] === true;
    else c.value = versChamp(r[c.dataset.reglage]);
  }
  // Une notification demandée ici mais interdite par le navigateur ne partira jamais : on le montre.
  if (window.Notification?.permission !== "granted") for (const cle of ["notifier_accord", "notifier_fin"]) $(`[data-reglage="${cle}"]`).checked = false;
  $("#choix-theme").value = document.documentElement.dataset.theme;
  const dit = { demander: "avec ton accord", passer: "sans demander", refuser: "refusé" };
  $("#regles-choisies").textContent = `Pousser une branche : ${dit[r.push]}. Ouvrir ou fermer une PR : ${dit[r.pr]}. Effacer du travail : ${dit[r.effacer]}. Fusionner une PR : toujours avec ton accord.`.replaceAll(" :", "\u00a0:");
  afficherUsage();
}
// Les réglages de départ de la zone de saisie.
function appliquerDepart(cles = ["modele", "effort", "plafond", "plan_seul"]) {
  const r = etat.reglages;
  for (const cle of cles) {
    if (cle === "plan_seul") $("#plan-seul").checked = r.plan_seul;
    else $(`#${cle}`).value = versChamp(r[cle]);
  }
  majPointReglages();
  afficherEquipe();
}

async function changerReglage(champ) {
  const cle = champ.dataset.reglage;
  if (cle.startsWith("notifier_") && champ.checked && !(await autoriserNotifications())) { champ.checked = false; return; }
  erreurParametres("");
  try {
    const r = await api("PUT", "/api/reglages", { [cle]: depuisChamp(champ) });
    recevoirReglages(r.reglages);
    if (["modele", "effort", "plafond", "plan_seul"].includes(cle)) appliquerDepart([cle]);
    if (["push", "pr", "effacer"].includes(cle)) simuler();
  } catch (err) {
    erreurParametres(err.message);
    recevoirReglages(etat.reglages); // l'écran montre ce qui est vraiment enregistré
  }
}

async function changerRacine(e) {
  e.preventDefault();
  erreurParametres("");
  try {
    await api("PUT", "/api/reglages", { racine: $("#champ-racine").value });
    localStorage.removeItem("forge-depot");
    location.reload(); // autres dépôts, autres fils : on repart proprement
  } catch (err) { erreurParametres(err.message); }
}

// ——— Notifications ———
async function autoriserNotifications() {
  if (!window.Notification) { erreurParametres("Ce navigateur ne sait pas afficher de notifications."); return false; }
  const reponse = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (reponse !== "granted") erreurParametres("Le navigateur bloque les notifications de Forge. Autorise-les dans les réglages du site, puis réessaie.");
  return reponse === "granted";
}
function notifier(cle, titre, corps) {
  if (!etat.reglages?.[cle] || document.hasFocus() || window.Notification?.permission !== "granted") return;
  const n = new Notification(titre, { body: corps, tag: `forge-${cle}`, icon: Scene.portrait("principal") });
  n.onclick = () => { window.focus(); n.close(); };
}

// ——— Alerte d'usage : une seule fois par fenêtre et par remise à zéro ———
function alerterUsage(u) {
  const seuil = etat.reglages?.alerte_usage;
  if (!seuil || u.utilisation == null || u.utilisation * 100 < seuil) return;
  const marque = `${u.fenetre}:${u.reinitialisation}:${seuil}`;
  const vues = JSON.parse(localStorage.getItem("forge-alertes") || "[]");
  if (vues.includes(marque)) return;
  localStorage.setItem("forge-alertes", JSON.stringify([...vues, marque].slice(-12)));
  toast(`Usage Claude à ${Math.round(u.utilisation * 100)} % (${(FENETRES[u.fenetre] || u.fenetre).toLowerCase()}). Haiku et un effort bas le ménagent.`, true);
}

// ——— Connexion à Claude ———
const COMMANDE_CONNEXION = "claude auth login";
async function chargerConnexion() {
  const zone = $("#connexion-claude");
  zone.innerHTML = '<div class="reglage"><span><span class="squelette l45"></span><span class="squelette fin l60"></span></span></div>';
  const c = await api("GET", "/api/claude").catch((err) => ({ connecte: false, probleme: err.message }));
  const expire = c.expire ? new Date(c.expire) : null;
  const proche = expire && expire - Date.now() < 3 * 86400_000;
  const quand = expire && !Number.isNaN(+expire) ? `Connexion valable jusqu'au ${expire.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}.` : "";
  zone.innerHTML = c.connecte
    ? `<div class="reglage"><span><b>Connecté à Claude</b><small>${echapper([c.compte, c.formule && `formule ${c.formule}`].filter(Boolean).join(", "))}. ${quand}</small></span>${icone("coche", "ok")}</div>`
    : `<div class="reglage"><span><b>Pas connecté à Claude</b><small>${echapper(c.probleme || "Les agents ne peuvent pas travailler.")}</small></span>${icone("attention", "alerte")}</div>`;
  if (!c.connecte || proche) {
    zone.insertAdjacentHTML("beforeend", `<div class="reglage pleine"><span><b>Se reconnecter</b><small>Lance cette commande dans un terminal, puis reviens ici.</small></span>
      <div class="champ-bouton"><code>${COMMANDE_CONNEXION}</code><button type="button" class="bouton" data-connexion="copier">${icone("copier")}Copier</button><button type="button" class="bouton" data-connexion="verifier">Vérifier</button></div></div>`);
  }
}

// ——— Données ———
const taille = (o) => (o < 1024 ? `${o} octets` : o < 1048576 ? `${Math.round(o / 1024)} Ko` : `${(o / 1048576).toFixed(1).replace(".", ",")} Mo`);
let aEffacer = null; // clé d'un fil, ou "" pour tous
function afficherDonnees(d) {
  $("#dossier-donnees").textContent = d.dossier;
  $("#total-donnees").textContent = d.fils.length ? `${d.fils.length} ${pluriel(d.fils.length, "fil")}, ${taille(d.octets)}` : "";
  $("#effacer-tout").hidden = !d.fils.length;
  $("#liste-donnees").innerHTML = d.fils.map((f) => `<li class="reglage"><span><b>${echapper(f.cle)}</b><small>${f.demandes} ${pluriel(f.demandes, "demande")}, ${taille(f.octets)}, ${ilYa(f.date)}</small></span>
    <button type="button" class="bouton" data-effacer="${echapper(f.cle)}">Effacer</button></li>`).join("") || '<li class="vide">Aucun fil gardé. Il y en aura un à ta première demande.</li>';
}
async function chargerDonnees() {
  try { afficherDonnees(await api("GET", "/api/donnees")); } catch (err) { erreurParametres(err.message); }
}
function demanderEffacement(cle) {
  aEffacer = cle;
  $("#titre-effacer").textContent = cle ? `Effacer le fil de ${cle} ?` : "Effacer tous les fils ?";
  $("#dialogue-effacer").showModal();
}
async function effacer() {
  $("#dialogue-effacer").close();
  erreurParametres("");
  try { afficherDonnees(await api("DELETE", `/api/donnees${aEffacer ? `?cle=${encodeURIComponent(aEffacer)}` : ""}`)); } catch (err) { erreurParametres(err.message); }
}

// ——— Branchements ———
$("#ouvrir-parametres").addEventListener("click", () => ouvrirParametres());
$("#regler-garde").addEventListener("click", () => ouvrirParametres("garde"));
$$("#parametres [data-parametres]").forEach((b) => b.addEventListener("click", () => ongletParametres(b.dataset.parametres)));
$$("[data-reglage]").forEach((c) => c.addEventListener("change", () => changerReglage(c)));
$("#choix-theme").addEventListener("change", (e) => appliquerTheme(e.target.value));
$("#form-racine").addEventListener("submit", changerRacine);
$("#effacer-tout").addEventListener("click", () => demanderEffacement(""));
$("#liste-donnees").addEventListener("click", (e) => { const b = e.target.closest("[data-effacer]"); if (b) demanderEffacement(b.dataset.effacer); });
$("#confirmer-effacer").addEventListener("click", effacer);
$("#connexion-claude").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-connexion]");
  if (b?.dataset.connexion === "verifier") chargerConnexion();
  if (b?.dataset.connexion === "copier") {
    await navigator.clipboard.writeText(COMMANDE_CONNEXION).then(() => { b.lastChild.textContent = "Copié"; }, () => erreurParametres("Copie impossible : sélectionne la commande à la main."));
  }
});
document.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === ",") { e.preventDefault(); ouvrirParametres(); } });
