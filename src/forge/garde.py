"""Garde-fous appliqués à chaque commande que les agents veulent lancer."""

from __future__ import annotations

import re

BRANCHES_PROTEGEES = {"main", "master"}

# Toujours refusé, quelle que soit la branche.
INTERDITS = [
    (re.compile(r"\bgit\b[^;&|]*\bpush\b"), "Forge ne pousse jamais : c'est toi qui pousses."),
    (re.compile(r"\bgit\b[^;&|]*\breset\b[^;&|]*--hard\b"), "« git reset --hard » efface du travail."),
    (re.compile(r"\bgit\b[^;&|]*\bclean\b[^;&|]*-[a-z]*f"), "« git clean -f » efface des fichiers non suivis."),
    (re.compile(r"\brm\s+-[a-z]*r[a-z]*f?\s+(/|~|\$HOME)(\s|$)"), "Suppression hors du dépôt."),
]

# Refusé seulement sur une branche protégée.
ECRITURES_GIT = re.compile(r"\bgit\b[^;&|]*\b(commit|merge|rebase|cherry-pick|am)\b")
NOUVELLE_BRANCHE = re.compile(r"\bgit\b[^;&|]*\b(checkout\s+-b|switch\s+-c|switch\s+--create)\b")


def verifier_commande(commande: str, branche: str) -> str | None:
    """Renvoie la raison du refus, ou None si la commande est permise."""
    for motif, raison in INTERDITS:
        if motif.search(commande):
            return raison
    if (
        branche in BRANCHES_PROTEGEES
        and ECRITURES_GIT.search(commande)
        and not NOUVELLE_BRANCHE.search(commande)
    ):
        return f"Pas d'écriture git sur « {branche} » : crée d'abord une branche (git switch -c …)."
    return None
