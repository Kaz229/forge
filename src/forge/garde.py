"""Garde-fous appliqués à chaque commande que les agents veulent lancer.

Trois issues : la commande passe, elle est refusée, ou elle attend ton accord dans l'app.
Seul l'agent `git` touche au distant (push, PR, clonage), et toujours avec ton accord.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

AGENT_GIT = "git"
BRANCHES_PROTEGEES = {"main", "master"}

PUSH = re.compile(r"\bgit\b[^;&|]*\bpush\b")
FORCE = re.compile(r"(\s--force(?!-with-lease)\b|\s-f\b)")
VERS_PROTEGEE = re.compile(r"\bpush\b[^;&|]*\b(main|master)\b")
GH_DISTANT = re.compile(r"\bgh\s+(pr\s+(create|merge|close)|repo\s+(create|delete|edit))\b")
CLONE = re.compile(r"\bgit\b[^;&|]*\bclone\b|\bgh\s+repo\s+clone\b")
EFFACE = re.compile(r"\bgit\b[^;&|]*\b(reset\b[^;&|]*--hard|clean\b[^;&|]*-[a-z]*f|branch\s+-D|stash\s+(drop|clear))")
RM_HORS_DEPOT = re.compile(r"\brm\s+-[a-z]*r[a-z]*f?\s+(/|~|\$HOME)(\s|$)")
ECRITURES_GIT = re.compile(r"\bgit\b[^;&|]*\b(commit|merge|rebase|cherry-pick|am)\b")
NOUVELLE_BRANCHE = re.compile(r"\bgit\b[^;&|]*\b(checkout\s+-b|switch\s+-c|switch\s+--create)\b")


@dataclass
class Decision:
    issue: str  # "refus" ou "accord"
    raison: str


def refus(raison: str) -> Decision:
    return Decision("refus", raison)


def accord(raison: str) -> Decision:
    return Decision("accord", raison)


def branche_poussee(commande: str, branche: str) -> str:
    """La branche visée par un `git push` : le refspec s'il est donné, la branche courante sinon."""
    apres = re.split(r"\bpush\b", commande, maxsplit=1)[1]
    apres = re.split(r"[;&|]", apres, maxsplit=1)[0]
    positionnels = [m for m in apres.split() if not m.startswith("-")]
    if len(positionnels) < 2 or positionnels[1] == "HEAD":
        return branche
    return positionnels[1].split(":")[-1].removeprefix("refs/heads/")


def verifier_commande(commande: str, branche: str, agent: str = "principal") -> Decision | None:
    """Renvoie la décision, ou None si la commande passe sans rien demander."""
    est_git = agent == AGENT_GIT

    if RM_HORS_DEPOT.search(commande):
        return refus("Suppression hors du dépôt.")

    if PUSH.search(commande):
        if not est_git:
            return refus("Seul l'agent git pousse : confie-lui cette étape.")
        if FORCE.search(commande):
            return refus("Pas de push forcé (--force-with-lease est permis, avec ton accord).")
        cible = branche_poussee(commande, branche)
        if cible in BRANCHES_PROTEGEES or VERS_PROTEGEE.search(commande):
            return refus(f"Jamais de push direct sur main ou master (cible : {cible}).")
        return accord(f"Pousser la branche « {cible} » vers le distant.")

    if GH_DISTANT.search(commande):
        if not est_git:
            return refus("Les PR et dépôts distants passent par l'agent git.")
        return accord("Action sur GitHub (PR ou dépôt).")

    if CLONE.search(commande) and not est_git:
        return refus("Le clonage est le travail de l'agent git.")

    if EFFACE.search(commande):
        if not est_git:
            return refus("Commande qui efface du travail : réservée à l'agent git, avec ton accord.")
        return accord("Cette commande efface du travail non sauvegardé.")

    if (
        branche in BRANCHES_PROTEGEES
        and ECRITURES_GIT.search(commande)
        and not NOUVELLE_BRANCHE.search(commande)
    ):
        return refus(f"Pas d'écriture git sur « {branche} » : crée d'abord une branche (git switch -c …).")
    return None
