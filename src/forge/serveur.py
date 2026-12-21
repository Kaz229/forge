"""Serveur web local de Forge."""

from __future__ import annotations

import asyncio
import contextlib
import json
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import __version__, equipe
from .atelier import Atelier
from .depots import racine, trouver_depots

WEB = Path(__file__).parent / "web"
FICHIER_USAGE = Path(__file__).resolve().parents[2] / "data" / "usage.json"

app = FastAPI(title="Forge")
ateliers: dict[str, Atelier] = {}


def _lire_usage() -> dict[str, dict[str, Any]]:
    try:
        return json.loads(FICHIER_USAGE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _noter_usage(evenement: dict[str, Any]) -> None:
    usage_claude[evenement["fenetre"]] = evenement
    with contextlib.suppress(OSError):
        FICHIER_USAGE.parent.mkdir(exist_ok=True)
        FICHIER_USAGE.write_text(json.dumps(usage_claude, ensure_ascii=False), encoding="utf-8")


usage_claude: dict[str, dict[str, Any]] = _lire_usage()  # dernière valeur connue par fenêtre (5 h, semaine…)


@app.get("/")
def accueil() -> FileResponse:
    return FileResponse(WEB / "index.html")


@app.get("/api/etat")
def etat() -> dict:
    return {
        "version": __version__,
        "racine": str(racine()),
        "depots": [d.en_dict() for d in trouver_depots()],
        "equipe": [m.en_dict() for m in equipe.charger_equipe()],
        "outils": equipe.OUTILS_CONNUS,
        "modeles": equipe.MODELES,
        "usage": list(usage_claude.values()),
    }


# ——— Gestion de l'équipe ———
async def _equipe_changee() -> list[dict]:
    membres = equipe.charger_equipe()
    for atelier in ateliers.values():
        await atelier.recharger(membres)
    return [m.en_dict() for m in membres]


@app.post("/api/agents")
async def creer_agent(donnees: dict) -> dict:
    try:
        membre = equipe.valider(donnees)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    if (equipe.dossier_agents() / f"{membre.nom}.md").exists():
        raise HTTPException(409, f"L'agent « {membre.nom} » existe déjà.")
    equipe.enregistrer(membre)
    return {"equipe": await _equipe_changee()}


@app.put("/api/agents/{nom}")
async def modifier_agent(nom: str, donnees: dict) -> dict:
    if not (equipe.dossier_agents() / f"{nom}.md").exists():
        raise HTTPException(404, f"Agent inconnu : {nom}")
    try:
        membre = equipe.valider({**donnees, "nom": nom})
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    equipe.enregistrer(membre)
    return {"equipe": await _equipe_changee()}


@app.delete("/api/agents/{nom}")
async def supprimer_agent(nom: str) -> dict:
    if not equipe.supprimer(nom):
        raise HTTPException(404, f"Agent inconnu : {nom}")
    return {"equipe": await _equipe_changee()}


# ——— Discussion ———
@app.websocket("/ws")
async def discussion(ws: WebSocket, depot: str) -> None:
    connus = {d.id: d for d in trouver_depots()}
    await ws.accept()
    if depot not in connus:
        await ws.send_json({"type": "erreur", "message": f"Dépôt inconnu : {depot}"})
        await ws.close()
        return
    atelier = ateliers.get(depot)
    if atelier is None:
        atelier = ateliers[depot] = Atelier(Path(connus[depot].chemin), equipe.charger_equipe())

    async def emettre(evenement: dict[str, Any]) -> None:
        if evenement.get("type") == "usage":
            _noter_usage(evenement)
        with contextlib.suppress(Exception):  # page fermée : on continue sans elle
            await ws.send_json(evenement)

    atelier.emettre = emettre
    tache: asyncio.Task | None = None

    async def travailler(texte: str) -> None:
        try:
            await atelier.envoyer(texte)
        except Exception as erreur:  # on remonte tout à la page plutôt que de couper
            await emettre({"type": "erreur", "message": str(erreur)})

    try:
        while True:
            demande = await ws.receive_json()
            genre = demande.get("type")
            if genre == "message" and demande.get("texte", "").strip():
                if tache and not tache.done():
                    await emettre({"type": "erreur", "message": "L'atelier travaille déjà."})
                    continue
                tache = asyncio.create_task(travailler(demande["texte"]))
            elif genre == "accord":
                atelier.repondre_accord(str(demande.get("id")), bool(demande.get("ok")))
            elif genre == "stop":
                await atelier.arreter()
            elif genre == "nouvelle":
                if tache and not tache.done():
                    await atelier.arreter()
                await atelier.fermer()
                await emettre({"type": "nouvelle"})
    except WebSocketDisconnect:
        for identifiant in list(atelier.accords):
            atelier.repondre_accord(identifiant, False)
        if tache and not tache.done():
            tache.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await tache


app.mount("/static", StaticFiles(directory=WEB), name="static")
