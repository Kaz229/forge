"""Points de retour : une photo du dossier de travail avant chaque demande, pour pouvoir y revenir.

La photo est un commit git « hors branche » (référence `refs/forge/points/<id>`) qui contient
tous les fichiers du dossier, suivis ou non, sauf ceux que `.gitignore` exclut. Elle passe par un
index temporaire : ni ta branche, ni ton index, ni tes fichiers ne sont touchés en la prenant.

Revenir à un point remet chaque fichier dans son état de la photo et supprime ceux apparus depuis.
Les commits, les branches et l'historique git ne bougent pas.
"""

from __future__ import annotations

import os
import subprocess
import tempfile
from pathlib import Path

PREFIXE_REF = "refs/forge/points/"
IDENTITE = {
    "GIT_AUTHOR_NAME": "Forge", "GIT_AUTHOR_EMAIL": "forge@localhost",
    "GIT_COMMITTER_NAME": "Forge", "GIT_COMMITTER_EMAIL": "forge@localhost",
}


def _git(chemin: Path, *args: str, index: str | None = None, entree: str | None = None) -> str:
    env = {**os.environ, **IDENTITE}
    if index:
        env["GIT_INDEX_FILE"] = index
    resultat = subprocess.run(
        ["git", "-C", str(chemin), *args], capture_output=True, text=True, timeout=60, env=env, input=entree,
    )
    if resultat.returncode != 0:
        raise RuntimeError(resultat.stderr.strip() or f"git {args[0]} a échoué")
    return resultat.stdout.strip()


def _arbre_actuel(chemin: Path, index: str) -> str:
    """L'arbre de tout le dossier (fichiers suivis et non suivis), via un index jetable."""
    _git(chemin, "add", "-A", "--", ".", index=index)
    return _git(chemin, "write-tree", index=index)


def creer_point(chemin: Path, message: str = "") -> str:
    with tempfile.TemporaryDirectory() as dossier:
        index = str(Path(dossier) / "index")
        arbre = _arbre_actuel(chemin, index)
    parent = []
    try:
        parent = ["-p", _git(chemin, "rev-parse", "--verify", "-q", "HEAD")]
    except RuntimeError:
        pass  # dépôt sans commit
    point = _git(chemin, "commit-tree", arbre, *parent, entree=f"Forge : point avant « {message[:200]} »\n")
    _git(chemin, "update-ref", PREFIXE_REF + point, point)
    return point


def revenir(chemin: Path, point: str) -> list[str]:
    """Remet le dossier dans l'état du point. Renvoie les fichiers changés."""
    if not point or not all(c in "0123456789abcdef" for c in point):
        raise ValueError("Point inconnu.")
    _git(chemin, "rev-parse", "--verify", "-q", f"{PREFIXE_REF}{point}")  # le point doit être à nous
    with tempfile.TemporaryDirectory() as dossier:
        index = str(Path(dossier) / "index")
        actuel = _arbre_actuel(chemin, index)
        changes = [f for f in _git(chemin, "diff", "--name-only", "--no-renames", point, actuel).splitlines() if f]
        apparus = _git(chemin, "diff", "--name-only", "--no-renames", "--diff-filter=A", point, actuel).splitlines()
        for fichier in apparus:
            (chemin / fichier).unlink(missing_ok=True)
        _git(chemin, "read-tree", point, index=index)
        _git(chemin, "checkout-index", "-a", "-f", index=index)
    return changes


def oublier_points(chemin: Path) -> None:
    for ref in _git(chemin, "for-each-ref", "--format=%(refname)", PREFIXE_REF).splitlines():
        if ref:
            _git(chemin, "update-ref", "-d", ref)
