"""Les paramètres de Forge, choisis dans la page et gardés dans `data/reglages.json`.

Seuls les écarts avec les valeurs par défaut sont utiles : un fichier absent, abîmé ou d'une autre
version ne bloque rien, chaque valeur invalide retombe sur son défaut.

Les règles absolues (pas de push sur main ou master, pas de push forcé, pas de commit sur main) ne
sont volontairement pas des paramètres : voir `garde.py`.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .historique import dossier_donnees

DEFAUTS: dict[str, Any] = {
    # Général
    "racine": "",  # vide : le dossier par défaut
    "vue": "reprendre",
    # Demandes : ce que la zone de saisie propose à l'ouverture
    "modele": "sonnet",
    "effort": "medium",
    "plafond": None,
    "plan_seul": False,
    # Garde-fous
    "push": "demander",
    "pr": "demander",
    "effacer": "demander",
    "delai_accord_min": 15,
    # Claude et notifications
    "alerte_usage": 80,
    "notifier_accord": False,
    "notifier_fin": False,
}
CHOIX: dict[str, tuple] = {
    "vue": ("reprendre", "fil", "forge", "historique"),
    "modele": ("haiku", "sonnet", "opus"),
    "effort": ("low", "medium", "high"),
    "plafond": (None, 0.5, 1, 2.5, 5),
    "push": ("demander", "passer", "refuser"),
    "pr": ("demander", "passer", "refuser"),
    "effacer": ("demander", "refuser"),  # effacer du travail sans rien demander : jamais
    "delai_accord_min": (5, 15, 30, 60),
    "alerte_usage": (None, 50, 70, 80, 90),
}
DELAI_MAX_MIN = max(CHOIX["delai_accord_min"])


def _fichier() -> Path:
    return dossier_donnees() / "reglages.json"


def _verifier(cle: str, valeur: Any) -> Any:
    """La valeur prête à garder, ou ValueError."""
    if cle not in DEFAUTS:
        raise ValueError(f"Paramètre inconnu : {cle}.")
    if cle in CHOIX:
        # « True == 1 » en Python : un booléen n'est jamais un choix valable ici.
        if isinstance(valeur, bool) or valeur not in CHOIX[cle]:
            raise ValueError(f"Valeur impossible pour « {cle} ».")
        return valeur
    if cle == "racine":
        texte = str(valeur or "").strip()
        if not texte:
            return ""
        dossier = Path(texte).expanduser()
        if not dossier.is_absolute() or not dossier.is_dir():
            raise ValueError("Ce dossier n'existe pas. Donne un chemin complet, par exemple ~/Documents/Perso.")
        return str(dossier.resolve())
    if not isinstance(valeur, bool):
        raise ValueError(f"« {cle} » attend oui ou non.")
    return valeur


def lire() -> dict[str, Any]:
    try:
        gardes = json.loads(_fichier().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        gardes = {}
    reglages = dict(DEFAUTS)
    for cle, valeur in (gardes.items() if isinstance(gardes, dict) else ()):
        try:
            reglages[cle] = _verifier(cle, valeur)
        except (ValueError, TypeError):
            continue
    return reglages


def modifier(changements: dict[str, Any]) -> dict[str, Any]:
    """Applique tous les changements, ou aucun s'il y en a un d'invalide."""
    valides = {}
    for cle, valeur in changements.items():
        try:
            valides[cle] = _verifier(cle, valeur)
        except TypeError as e:  # une liste, un objet…
            raise ValueError(f"Valeur impossible pour « {cle} ».") from e
    reglages = {**lire(), **valides}
    _fichier().parent.mkdir(parents=True, exist_ok=True)
    temporaire = _fichier().with_suffix(".tmp")
    temporaire.write_text(json.dumps(reglages, ensure_ascii=False, indent=2), encoding="utf-8")
    temporaire.replace(_fichier())  # jamais de fichier à moitié écrit
    return reglages
