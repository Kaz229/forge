"""Serveur web local de Forge."""

from __future__ import annotations

import asyncio
import contextlib
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import __version__
from .atelier import Atelier
from .depots import racine, trouver_depots
from .equipe import charger_equipe

WEB = Path(__file__).parent / "web"

app = FastAPI(title="Forge")
ateliers: dict[str, Atelier] = {}


@app.get("/")
def accueil() -> FileResponse:
    return FileResponse(WEB / "index.html")


@app.get("/api/etat")
def etat() -> dict:
    return {
        "version": __version__,
        "racine": str(racine()),
        "depots": [d.en_dict() for d in trouver_depots()],
        "equipe": [m.en_dict() for m in charger_equipe()],
    }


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
        atelier = ateliers[depot] = Atelier(Path(connus[depot].chemin), charger_equipe())

    tache: asyncio.Task | None = None

    async def travailler(texte: str) -> None:
        try:
            async for evenement in atelier.envoyer(texte):
                await ws.send_json(evenement)
        except Exception as erreur:  # on remonte tout à la page plutôt que de couper
            await ws.send_json({"type": "erreur", "message": str(erreur)})

    try:
        while True:
            demande = await ws.receive_json()
            if demande.get("type") == "message" and demande.get("texte", "").strip():
                if tache and not tache.done():
                    await ws.send_json({"type": "erreur", "message": "L'atelier travaille déjà."})
                    continue
                tache = asyncio.create_task(travailler(demande["texte"]))
            elif demande.get("type") == "stop":
                await atelier.arreter()
            elif demande.get("type") == "nouvelle":
                if tache and not tache.done():
                    await atelier.arreter()
                await atelier.fermer()
                await ws.send_json({"type": "nouvelle"})
    except WebSocketDisconnect:
        if tache and not tache.done():
            tache.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await tache


app.mount("/static", StaticFiles(directory=WEB), name="static")
