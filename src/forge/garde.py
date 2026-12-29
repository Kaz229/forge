"""Garde-fous appliqués à chaque commande que les agents veulent lancer.

Trois issues : la commande passe, elle est refusée, ou elle attend ton accord dans l'app.
Seul l'agent `git` touche au distant (push, PR, clonage), avec ton accord sauf réglage contraire.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

AGENT_GIT = "git"
BRANCHES_PROTEGEES = {"main", "master"}

PUSH = re.compile(r"\bgit\b[^;&|]*\bpush\b")
FORCE = re.compile(r"(\s--force(?!-with-lease)\b|\s-f\b|\bpush\b[^;&|]*\s\+\S)")  # « +branche » force aussi
TOUT_POUSSER = re.compile(r"\bpush\b[^;&|]*\s--(all|mirror|branches)\b")
# Le seul push qui peut passer sans demander : une branche, sans rien d'enchaîné ni d'option inhabituelle.
PUSH_SIMPLE = re.compile(r"^\s*git push(\s+(-u|--set-upstream|-q|--quiet))*(\s+origin(\s+[\w./-]+)?)?\s*(2>&1)?\s*$")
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


def verifier_commande(
    commande: str, branche: str, agent: str = "principal", reglages: dict | None = None,
) -> Decision | None:
    """Renvoie la décision, ou None si la commande passe sans rien demander.

    Une commande peut en enchaîner plusieurs (`git push && git reset --hard`) : on regarde toutes les
    règles et la plus stricte l'emporte. `reglages` (voir reglages.py) assouplit ou durcit les push,
    les PR et les commandes qui effacent ; les règles absolues n'en dépendent pas.
    """
    est_git = agent == AGENT_GIT
    choix = {"push": "demander", "pr": "demander", "effacer": "demander", **(reglages or {})}
    refusees: list[Decision] = []
    accords: list[Decision] = []

    def selon(cle: str, raison: str, interdit: str) -> None:
        if choix[cle] == "refuser":
            refusees.append(refus(interdit))
        elif choix[cle] != "passer":
            accords.append(accord(raison))

    if RM_HORS_DEPOT.search(commande):
        refusees.append(refus("Suppression hors du dépôt."))

    if PUSH.search(commande):
        cible = branche_poussee(commande, branche)
        if not est_git:
            refusees.append(refus("Seul l'agent git pousse : confie-lui cette étape."))
        elif FORCE.search(commande):
            refusees.append(refus("Pas de push forcé (--force-with-lease est permis, avec ton accord)."))
        elif cible in BRANCHES_PROTEGEES or VERS_PROTEGEE.search(commande):
            refusees.append(refus(f"Jamais de push direct sur main ou master (cible : {cible})."))
        elif TOUT_POUSSER.search(commande):
            refusees.append(refus("Pousser toutes les branches toucherait main : pousse une seule branche."))
        elif choix["push"] == "refuser":
            refusees.append(refus("Les push sont coupés dans les paramètres."))
        elif "--force-with-lease" in commande:
            accords.append(accord(f"Réécrire la branche « {cible} » sur le distant."))
        elif choix["push"] != "passer" or not PUSH_SIMPLE.match(commande):
            accords.append(accord(f"Pousser la branche « {cible} » vers le distant."))

    if m := GH_DISTANT.search(commande):
        if not est_git:
            refusees.append(refus("Les PR et dépôts distants passent par l'agent git."))
        elif len(GH_DISTANT.findall(commande)) == 1 and m.group(2) in ("create", "close"):
            selon("pr", "Action sur GitHub (PR ou dépôt).", "Les PR sont coupées dans les paramètres.")
        elif choix["pr"] == "refuser" and m.group(2):
            refusees.append(refus("Les PR sont coupées dans les paramètres."))
        else:  # fusionner une PR ou toucher à un dépôt GitHub : toujours demandé
            accords.append(accord("Action sur GitHub (PR ou dépôt)."))

    if CLONE.search(commande) and not est_git:
        refusees.append(refus("Le clonage est le travail de l'agent git."))

    if EFFACE.search(commande):
        if not est_git:
            refusees.append(refus("Commande qui efface du travail : réservée à l'agent git, avec ton accord."))
        else:
            selon("effacer", "Cette commande efface du travail non sauvegardé.",
                  "Les commandes qui effacent du travail sont coupées dans les paramètres.")

    if (
        branche in BRANCHES_PROTEGEES
        and ECRITURES_GIT.search(commande)
        and not NOUVELLE_BRANCHE.search(commande)
    ):
        refusees.append(refus(f"Pas d'écriture git sur « {branche} » : crée d'abord une branche (git switch -c …)."))

    if refusees:
        return refusees[0]
    if accords:
        return accord(" ".join(a.raison for a in accords))
    return None
