"""Repérage des dépôts git sous un dossier racine."""

from __future__ import annotations

import os
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path

RACINE_PAR_DEFAUT = Path.home() / "Documents" / "Perso"
DOSSIERS_IGNORES = {"node_modules", ".venv", "venv", "build", "dist", "__pycache__"}


@dataclass
class Depot:
    id: str  # chemin relatif à la racine, sert d'identifiant
    nom: str
    chemin: str
    branche: str
    modifs: int  # fichiers modifiés ou non suivis
    dernier_commit: str
    date_commit: int  # horodatage unix, 0 si aucun commit

    def en_dict(self) -> dict:
        return asdict(self)


def racine() -> Path:
    return Path(os.environ.get("FORGE_RACINE", RACINE_PAR_DEFAUT)).expanduser()


def _git(chemin: Path, *args: str) -> str:
    resultat = subprocess.run(
        ["git", "-C", str(chemin), *args],
        capture_output=True,
        text=True,
        timeout=10,
    )
    return resultat.stdout.strip() if resultat.returncode == 0 else ""


def branche_courante(chemin: Path) -> str:
    return _git(chemin, "rev-parse", "--abbrev-ref", "HEAD") or "?"


def lire_depot(chemin: Path, base: Path) -> Depot:
    statut = _git(chemin, "status", "--porcelain")
    journal = _git(chemin, "log", "-1", "--format=%ct%x1f%s")
    date, _, message = journal.partition("\x1f")
    return Depot(
        id=str(chemin.relative_to(base)),
        nom=chemin.name,
        chemin=str(chemin),
        branche=branche_courante(chemin),
        modifs=len(statut.splitlines()) if statut else 0,
        dernier_commit=message,
        date_commit=int(date) if date.isdigit() else 0,
    )


def trouver_depots(base: Path | None = None, profondeur: int = 2) -> list[Depot]:
    """Dépôts git jusqu'à `profondeur` niveaux sous `base`, les plus récents d'abord."""
    base = (base or racine()).resolve()
    trouves: list[Path] = []

    def parcourir(dossier: Path, niveau: int) -> None:
        if (dossier / ".git").exists():
            trouves.append(dossier)
            return  # pas de dépôts dans les dépôts
        if niveau >= profondeur:
            return
        try:
            enfants = sorted(p for p in dossier.iterdir() if p.is_dir())
        except PermissionError:
            return
        for enfant in enfants:
            if enfant.name.startswith(".") or enfant.name in DOSSIERS_IGNORES:
                continue
            parcourir(enfant, niveau + 1)

    parcourir(base, 0)
    depots = [lire_depot(c, base) for c in trouves if c != base]
    return sorted(depots, key=lambda d: d.date_commit, reverse=True)
