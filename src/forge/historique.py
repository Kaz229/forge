"""Ce qui reste d'un dépôt d'un lancement à l'autre : le fil de la conversation et la session Claude.

Tout est rangé dans `data/` (ignoré par git) :
- `data/journaux/<dépôt>.jsonl` : les événements affichés dans le fil, un par ligne ;
- `data/sessions.json` : l'identifiant de session Claude de chaque dépôt, pour reprendre la conversation.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

DOSSIER_PAR_DEFAUT = Path(__file__).resolve().parents[2] / "data"
EVENEMENTS_MAX = 3000
# Événements trop fréquents ou sans intérêt une fois passés.
EPHEMERES = {"estimation", "usage", "repos", "historique"}


def dossier_donnees() -> Path:
    return Path(os.environ.get("FORGE_DONNEES", DOSSIER_PAR_DEFAUT)).expanduser()


def corriger_cumuls(evenements: list[dict[str, Any]]) -> float:
    """Jusqu'à la 0.4.1, « fin » portait le coût cumulé de la conversation au lieu de celui du tour.

    Ramène ces anciens événements au coût du tour (et le partage par agent avec), puis renvoie le
    dernier cumul connu, d'où l'atelier repart.
    """
    cumul = 0.0
    for e in evenements:
        if e.get("type") != "fin":
            continue
        if "cumul_usd" not in e:
            total = e.get("cout_usd") or 0.0
            tour = total - cumul if total >= cumul else total
            for part in (e.get("par_agent") or {}).values():
                part["cout_usd"] = part.get("cout_usd", 0.0) * (tour / total if total else 0.0)
            e["cout_usd"], e["cumul_usd"] = tour, total
        cumul = e["cumul_usd"]
    return cumul


class Journal:
    def __init__(self, depot: str, dossier: Path | None = None) -> None:
        base = dossier or dossier_donnees()
        self.fichier = base / "journaux" / f"{depot.replace('/', '__')}.jsonl"
        self.evenements: list[dict[str, Any]] = self._lire()
        self.cumul = corriger_cumuls(self.evenements)

    def _lire(self) -> list[dict[str, Any]]:
        try:
            lignes = self.fichier.read_text(encoding="utf-8").splitlines()
        except OSError:
            return []
        evenements = []
        for ligne in lignes[-EVENEMENTS_MAX:]:
            try:
                evenements.append(json.loads(ligne))
            except ValueError:
                continue
        return evenements

    def ajouter(self, evenement: dict[str, Any]) -> None:
        if evenement.get("type") in EPHEMERES:
            return
        self.evenements.append(evenement)
        try:
            self.fichier.parent.mkdir(parents=True, exist_ok=True)
            if len(self.evenements) > EVENEMENTS_MAX * 1.5:
                self.evenements = self.evenements[-EVENEMENTS_MAX:]
                self.fichier.write_text(
                    "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in self.evenements), encoding="utf-8"
                )
            else:
                with self.fichier.open("a", encoding="utf-8") as f:
                    f.write(json.dumps(evenement, ensure_ascii=False) + "\n")
        except OSError:
            pass  # l'historique est un confort : on continue sans lui

    def vider(self) -> None:
        self.evenements = []
        self.fichier.unlink(missing_ok=True)


def resume_donnees(dossier: Path | None = None) -> list[dict[str, Any]]:
    """Les fils gardés : un par dépôt, le plus récent d'abord."""
    fils = []
    for f in ((dossier or dossier_donnees()) / "journaux").glob("*.jsonl"):
        try:
            stat = f.stat()
            with f.open(encoding="utf-8") as lignes:
                demandes = sum('"type": "demande"' in ligne for ligne in lignes)
        except (OSError, UnicodeDecodeError):
            continue
        fils.append({"cle": f.stem.replace("__", "/"), "octets": stat.st_size, "demandes": demandes, "date": int(stat.st_mtime)})
    return sorted(fils, key=lambda f: f["date"], reverse=True)


class Sessions:
    """Identifiant de session Claude par dépôt."""

    def __init__(self, dossier: Path | None = None) -> None:
        self.fichier = (dossier or dossier_donnees()) / "sessions.json"

    def _tout(self) -> dict[str, str]:
        try:
            return json.loads(self.fichier.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def lire(self, depot: str) -> str | None:
        return self._tout().get(depot)

    def ecrire(self, depot: str, session_id: str | None) -> None:
        tout = self._tout()
        if session_id:
            tout[depot] = session_id
        else:
            tout.pop(depot, None)
        try:
            self.fichier.parent.mkdir(parents=True, exist_ok=True)
            self.fichier.write_text(json.dumps(tout, indent=2), encoding="utf-8")
        except OSError:
            pass
