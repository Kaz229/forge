"""Serveur web local de Forge."""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import claude_agent_sdk
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import __version__, equipe, reglages, synchro
from .atelier import Atelier
from .depots import RACINE_PAR_DEFAUT, branche_courante, changements, detail_commit, ecrire_charte, historique_git, lire_charte, lire_claude_md, nouveau_depot, racine, trouver_depots
from .garde import verifier_commande
from .historique import Journal, Sessions, dossier_donnees, resume_donnees

WEB = Path(__file__).parent / "web"

app = FastAPI(title="Forge")


# ——— Usage Claude (gardé entre deux lancements) ———
def _fichier_usage() -> Path:
    return dossier_donnees() / "usage.json"


def _lire_usage() -> dict[str, dict[str, Any]]:
    try:
        return json.loads(_fichier_usage().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


usage_claude: dict[str, dict[str, Any]] = _lire_usage()  # dernière valeur connue par fenêtre (5 h, semaine…)


def _noter_usage(evenement: dict[str, Any]) -> None:
    usage_claude[evenement["fenetre"]] = evenement
    with contextlib.suppress(OSError):
        _fichier_usage().parent.mkdir(parents=True, exist_ok=True)
        _fichier_usage().write_text(json.dumps(usage_claude, ensure_ascii=False), encoding="utf-8")


# ——— Une salle par dépôt : l'atelier, son journal et les pages connectées ———
def _cle(depot: str) -> str:
    """Le nom sous lequel ranger le fil d'un dépôt. Deux racines peuvent avoir un dépôt du même nom."""
    base = racine().resolve()
    if base == RACINE_PAR_DEFAUT.resolve():
        return depot
    return f"{base.name}-{hashlib.sha256(str(base).encode()).hexdigest()[:6]}/{depot}"


class Salle:
    def __init__(self, depot: str, chemin: Path) -> None:
        self.depot = depot
        self.cle = _cle(depot)
        self.journal = Journal(self.cle)
        self.pages: set[WebSocket] = set()
        self.atelier = Atelier(chemin, equipe.charger_equipe(depot=depot))
        self.atelier.session_id = Sessions().lire(self.cle)
        self.atelier.cumul = self.journal.cumul if self.atelier.session_id else 0.0
        self.atelier.emettre = self.diffuser
        self.tache: asyncio.Task | None = None

    @property
    def travaille(self) -> bool:
        return self.tache is not None and not self.tache.done()

    async def diffuser(self, evenement: dict[str, Any]) -> None:
        evenement = {**evenement, "heure": round(time.time(), 1)}  # la page en tire les heures et les durées
        if evenement.get("type") == "usage":
            _noter_usage(evenement)
        self.journal.ajouter(evenement)
        for page in list(self.pages):
            try:
                await page.send_json(evenement)
            except Exception:  # page fermée : on continue sans elle
                self.pages.discard(page)

    async def oublier(self) -> None:
        """Efface le fil et la conversation Claude ; les fichiers du dépôt ne bougent pas."""
        if self.travaille:
            await self.atelier.arreter()
        await self.atelier.fermer()
        Sessions().ecrire(self.cle, None)
        self.journal.vider()
        await self.diffuser({"type": "nouvelle"})

    def lancer(
        self, texte: str, plan_seul: bool, plafond: float | None, modele: str | None = None, effort: str | None = None,
    ) -> None:
        async def travailler() -> None:
            try:
                await self.atelier.envoyer(texte, plan_seul=plan_seul, plafond=plafond, modele=modele, effort=effort)
            except Exception as erreur:  # on remonte tout à la page plutôt que de couper
                await self.diffuser({"type": "erreur", "message": str(erreur)})
            finally:
                Sessions().ecrire(self.cle, self.atelier.session_id)

        self.tache = asyncio.create_task(travailler())


salles: dict[str, Salle] = {}


def _chemin(depot: str) -> Path:
    """Le dossier d'un dépôt à partir de son identifiant, sans sortir de la racine."""
    base = racine().resolve()
    chemin = (base / depot).resolve()
    if not depot or not chemin.is_relative_to(base) or chemin == base or not (chemin / ".git").exists():
        raise HTTPException(404, f"Dépôt inconnu : {depot}")
    return chemin


def _salle(depot: str) -> Salle:
    if depot not in salles:
        salles[depot] = Salle(depot, _chemin(depot))
    return salles[depot]


# ——— Pages et état ———
@app.get("/")
def accueil() -> FileResponse:
    return FileResponse(WEB / "index.html")


@app.get("/api/etat")
def etat(depot: str | None = None) -> dict:
    return {
        "version": __version__,
        "racine": str(racine()),
        "depots": [{**d.en_dict(), "travaille": d.id in salles and salles[d.id].travaille} for d in trouver_depots()],
        "equipe": [m.en_dict() for m in equipe.charger_equipe(depot=depot)],
        "outils": equipe.OUTILS_CONNUS,
        "modeles": equipe.MODELES,
        "usage": list(usage_claude.values()),
        "reglages": reglages.lire(),
    }


# ——— Paramètres ———
@app.get("/api/reglages")
def voir_reglages() -> dict:
    return {
        "reglages": reglages.lire(),
        "racine": str(racine()),
        "racine_imposee": bool(os.environ.get("FORGE_RACINE")),
        "racine_defaut": str(RACINE_PAR_DEFAUT),
    }


@app.put("/api/reglages")
async def changer_reglages(changes: dict) -> dict:
    avant = racine().resolve()
    if "racine" in changes and any(s.travaille for s in salles.values()):
        raise HTTPException(409, "Des agents travaillent : attends qu'ils aient fini pour changer de dossier.")
    try:
        reglages.modifier(changes)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    if racine().resolve() != avant:  # d'autres dépôts : on repart de salles neuves, les fils restent gardés
        for salle in list(salles.values()):
            await salle.atelier.deconnecter()
        salles.clear()
    return voir_reglages()


def _connexion_claude() -> dict:
    """Ce que Claude Code dit de la connexion (celui que le SDK embarque, donc celui des agents)."""
    embarque = Path(claude_agent_sdk.__file__).parent / "_bundled" / "claude"
    programme = str(embarque) if embarque.exists() else shutil.which("claude")
    if not programme:
        return {"connecte": False, "probleme": "Claude Code est introuvable."}
    try:
        r = subprocess.run([programme, "auth", "status"], capture_output=True, text=True, timeout=20)
        d = json.loads(r.stdout)
    except (OSError, subprocess.TimeoutExpired, ValueError):
        return {"connecte": False, "probleme": "Claude Code ne répond pas."}
    return {
        "connecte": bool(d.get("loggedIn")), "compte": d.get("email"), "formule": d.get("subscriptionType"),
        "expire": d.get("loginExpiresAt"),
    }


@app.get("/api/claude")
def voir_claude() -> dict:
    return _connexion_claude()


@app.get("/api/donnees")
def voir_donnees() -> dict:
    fils = resume_donnees()
    return {"dossier": str(dossier_donnees()), "fils": fils, "octets": sum(f["octets"] for f in fils)}


@app.delete("/api/donnees")
async def effacer_donnees(cle: str | None = None) -> dict:
    """Efface le fil `cle`, ou tous les fils. Refuse si un agent concerné travaille."""
    visees = [f["cle"] for f in resume_donnees() if cle is None or f["cle"] == cle]
    if cle is not None and not visees:
        raise HTTPException(404, "Ce fil n'existe plus.")
    ouvertes = {s.cle: s for s in salles.values()}
    if any(c in ouvertes and ouvertes[c].travaille for c in visees):
        raise HTTPException(409, "Des agents travaillent sur ce dépôt : arrête-les d'abord.")
    for c in visees:
        if c in ouvertes:
            await ouvertes[c].oublier()
        else:
            Sessions().ecrire(c, None)
            Journal(c).vider()
    return voir_donnees()


@app.post("/api/depots")
async def creer_depot(donnees: dict) -> dict:
    try:
        cible = await asyncio.to_thread(nouveau_depot, str(donnees.get("nom", "")), str(donnees.get("url", "")))
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return {"id": cible.name}  # cloné directement sous la racine


@app.get("/api/changements")
def voir_changements(depot: str) -> dict:
    return changements(_chemin(depot))


@app.get("/api/historique")
def voir_historique(depot: str, nombre: int = 150, tout: bool = True) -> dict:
    return historique_git(_chemin(depot), max(10, min(nombre, 600)), tout)


@app.get("/api/commit")
def voir_commit(depot: str, empreinte: str) -> dict:
    try:
        return detail_commit(_chemin(depot), empreinte)
    except ValueError as e:
        raise HTTPException(404, str(e)) from e


# ——— Synchro avec le distant (Pull et Push lancés par l'utilisateur, hors garde) ———
@app.get("/api/synchro")
async def voir_synchro(depot: str, fetch: bool = False) -> dict:
    return await asyncio.to_thread(synchro.etat, _chemin(depot), fetch)


@app.post("/api/synchro/pull")
async def tirer(donnees: dict) -> dict:
    return await asyncio.to_thread(synchro.tirer, _chemin(str(donnees.get("depot", ""))))


@app.post("/api/synchro/push")
async def pousser(donnees: dict) -> dict:
    return await asyncio.to_thread(synchro.pousser, _chemin(str(donnees.get("depot", ""))))


@app.get("/api/claude-md")
def voir_claude_md(depot: str) -> dict:
    return {"contenu": lire_claude_md(_chemin(depot))}


@app.post("/api/garde")
def simuler_garde(donnees: dict) -> dict:
    """Ce que les garde-fous décideraient pour une commande, sans rien lancer."""
    commande = str(donnees.get("commande", ""))
    agent = str(donnees.get("agent") or "principal")
    branche = str(donnees.get("branche") or "")
    if not branche and donnees.get("depot"):
        branche = branche_courante(_chemin(str(donnees["depot"])))
    decision = verifier_commande(commande, branche or "main", agent, reglages.lire())
    if decision is None:
        return {"issue": "passe", "raison": "Rien ne s'y oppose : la commande passe sans rien demander.", "branche": branche}
    return {"issue": decision.issue, "raison": decision.raison, "branche": branche}


# ——— Gestion de l'équipe ———
@app.get("/api/design")
def voir_design(depot: str | None = None) -> dict:
    """Les règles communes à tous les agents, et la charte du dépôt (null s'il n'en a pas)."""
    return {"communes": equipe.lire_regles(), "projet": lire_charte(_chemin(depot)) if depot else None}


@app.put("/api/design")
async def changer_design(donnees: dict) -> dict:
    depot, texte = donnees.get("depot"), donnees.get("texte")
    if donnees.get("portee") not in ("communes", "projet") or not isinstance(texte, str):
        raise HTTPException(422, "Demande incomplète.")
    try:
        if donnees["portee"] == "communes":
            equipe.enregistrer_regles(texte)
            await _equipe_changee(depot)  # chaque atelier les reprend à sa prochaine demande
        elif depot in salles and salles[depot].travaille:
            raise HTTPException(409, "Des agents travaillent sur ce dépôt : attends qu'ils aient fini.")
        else:
            ecrire_charte(_chemin(str(depot or "")), texte)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return voir_design(depot)


async def _equipe_changee(depot: str | None) -> list[dict]:
    for salle in salles.values():
        await salle.atelier.recharger(equipe.charger_equipe(depot=salle.depot))
    return [m.en_dict() for m in equipe.charger_equipe(depot=depot)]


def _membre(nom: str | None, donnees: dict) -> equipe.Membre:
    portee = "projet" if donnees.get("portee") == "projet" else "commune"
    if portee == "projet" and not donnees.get("depot"):
        raise ValueError("Un agent propre à un projet a besoin d'un dépôt.")
    if donnees.get("markdown") is not None:
        return equipe.valider_markdown(nom or str(donnees.get("nom", "")).strip().lower(), str(donnees["markdown"]), portee)
    return equipe.valider({**donnees, "nom": nom or donnees.get("nom", ""), "portee": portee})


@app.post("/api/agents")
async def creer_agent(donnees: dict) -> dict:
    depot = donnees.get("depot")
    try:
        membre = _membre(None, donnees)
        fichier = equipe.fichier_de(membre.nom, membre.portee, depot)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    if fichier.exists():
        raise HTTPException(409, f"L'agent « {membre.nom} » existe déjà.")
    equipe.enregistrer(membre, depot=depot)
    return {"equipe": await _equipe_changee(depot)}


@app.put("/api/agents/{nom}")
async def modifier_agent(nom: str, donnees: dict) -> dict:
    depot = donnees.get("depot")
    try:
        membre = _membre(nom, donnees)
        if not equipe.fichier_de(nom, membre.portee, depot).exists():
            raise HTTPException(404, f"Agent inconnu : {nom}")
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    equipe.enregistrer(membre, depot=depot)
    return {"equipe": await _equipe_changee(depot)}


@app.delete("/api/agents/{nom}")
async def supprimer_agent(nom: str, portee: str = "commune", depot: str | None = None) -> dict:
    try:
        supprime = equipe.supprimer(nom, portee=portee, depot=depot)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    if not supprime:
        raise HTTPException(404, f"Agent inconnu : {nom}")
    return {"equipe": await _equipe_changee(depot)}


# ——— Discussion ———
@app.websocket("/ws")
async def discussion(ws: WebSocket, depot: str) -> None:
    # Un site ouvert dans le même navigateur peut viser localhost : seule la page de Forge a le droit de parler aux agents.
    origine = ws.headers.get("origin")
    if origine and urlsplit(origine).netloc != ws.headers.get("host"):
        await ws.close(code=1008)
        return
    await ws.accept()
    try:
        salle = _salle(depot)
    except HTTPException as e:
        await ws.send_json({"type": "erreur", "message": e.detail})
        await ws.close()
        return

    # La page reçoit d'abord tout le fil, puis le direct.
    await ws.send_json({"type": "historique", "evenements": salle.journal.evenements, "travaille": salle.travaille})
    salle.pages.add(ws)
    atelier = salle.atelier
    try:
        while True:
            demande = await ws.receive_json()
            genre = demande.get("type")
            if genre == "message" and str(demande.get("texte", "")).strip():
                if salle.travaille:
                    await ws.send_json({"type": "erreur", "message": "L'atelier travaille déjà."})
                    continue
                texte = str(demande["texte"])
                plafond = demande.get("plafond")
                await salle.diffuser({"type": "demande", "texte": texte, "plan_seul": bool(demande.get("plan_seul"))})
                salle.lancer(
                    texte, bool(demande.get("plan_seul")), float(plafond) if plafond else None,
                    modele=demande.get("modele"), effort=demande.get("effort"),
                )
            elif genre == "accord":
                atelier.repondre_accord(str(demande.get("id")), bool(demande.get("ok")))
            elif genre == "stop":
                await atelier.arreter()
            elif genre == "rembobiner":
                try:
                    changes = await atelier.rembobiner(str(demande.get("id")))
                    await salle.diffuser({
                        "type": "rembobine", "id": demande.get("id"),
                        "texte": demande.get("texte", ""), "fichiers": changes,
                    })
                except Exception as erreur:
                    await ws.send_json({"type": "erreur", "message": f"Retour impossible : {erreur}"})
            elif genre == "nouvelle":
                await salle.oublier()
    except WebSocketDisconnect:
        pass  # le travail continue sans la page ; elle retrouvera le fil en revenant
    finally:
        salle.pages.discard(ws)


app.mount("/static", StaticFiles(directory=WEB), name="static")
