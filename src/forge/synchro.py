"""Synchro d'un dépôt avec son distant : avance/retard, Pull et Push lancés par l'utilisateur.

Ces commandes ne passent pas par la garde (réservée aux commandes Bash des agents) : c'est
l'utilisateur qui clique. Push n'envoie que la branche courante, jamais les points de Forge
(`refs/forge/points/*`), les étiquettes ni le reste.
"""

from __future__ import annotations

import os
import subprocess
from dataclasses import dataclass
from pathlib import Path

DELAI_LOCAL = 10  # secondes, commandes sans réseau
DELAI_FETCH = 15
DELAI_PUSH = 60


@dataclass
class Sortie:
    code: int
    texte: str
    erreur: str

    @property
    def ok(self) -> bool:
        return self.code == 0


def _env() -> dict[str, str]:
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "LC_ALL": "C"}  # messages git en anglais : on les traduit
    env.setdefault("GIT_SSH_COMMAND", "ssh -o BatchMode=yes")  # pas de question ssh (phrase de passe, hôte inconnu)
    return env


def _git(chemin: Path, *args: str, delai: float = DELAI_LOCAL) -> Sortie:
    try:
        r = subprocess.run(
            ["git", "-C", str(chemin), *args],
            capture_output=True, text=True, timeout=delai, stdin=subprocess.DEVNULL, env=_env(),
        )
    except subprocess.TimeoutExpired:
        return Sortie(124, "", f"délai dépassé ({delai:.0f} s)")
    return Sortie(r.returncode, r.stdout.strip(), r.stderr.strip())


def _traduire(erreur: str) -> str:
    """Un message git (en anglais) → une phrase française lisible."""
    bas = erreur.lower()
    if "délai dépassé" in bas:
        return "Le distant ne répond pas : " + erreur + "."
    if "could not resolve host" in bas or "unable to access" in bas or "network is unreachable" in bas:
        return "Distant injoignable : vérifiez la connexion internet."
    if ("authentication failed" in bas or "could not read username" in bas or "permission denied" in bas
            or "terminal prompts disabled" in bas or "host key verification failed" in bas):
        return "Accès refusé par le distant : identifiants manquants ou invalides."
    if "repository not found" in bas or "does not appear to be a git repository" in bas:
        return "Dépôt distant introuvable."
    dernieres = [ligne for ligne in erreur.splitlines() if ligne.strip()]
    return "Git a refusé : " + (dernieres[-1].removeprefix("fatal: ").removeprefix("error: ") if dernieres else "erreur inconnue")


def _branche(chemin: Path) -> str | None:
    sortie = _git(chemin, "symbolic-ref", "--short", "-q", "HEAD")
    return sortie.texte if sortie.ok and sortie.texte else None


def _distants(chemin: Path) -> list[str]:
    sortie = _git(chemin, "remote")
    return sortie.texte.split() if sortie.ok else []


def _config(chemin: Path, cle: str) -> str:
    sortie = _git(chemin, "config", "--get", cle)
    return sortie.texte if sortie.ok else ""


def _distant(chemin: Path, branche: str | None, distants: list[str]) -> str | None:
    """Le distant de la branche s'il est configuré, sinon origin, sinon le premier."""
    if not distants:
        return None
    suivi = _config(chemin, f"branch.{branche}.remote") if branche else ""
    if suivi in distants:
        return suivi
    return "origin" if "origin" in distants else distants[0]


def _existe(chemin: Path, ref: str) -> bool:
    return _git(chemin, "rev-parse", "--verify", "-q", ref).ok


def _amont(chemin: Path, branche: str, distant: str | None) -> str | None:
    suivi = _git(chemin, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")
    if suivi.ok and suivi.texte and _existe(chemin, suivi.texte):
        return suivi.texte
    if distant and _existe(chemin, f"refs/remotes/{distant}/{branche}"):
        return f"{distant}/{branche}"
    return None


def _nombre(texte: str) -> int:
    return int(texte) if texte.isdigit() else 0


def etat(chemin: Path, fetch: bool = False) -> dict:
    """Où en est la branche courante face à son amont, avec un fetch préalable si demandé."""
    distants = _distants(chemin)
    branche = _branche(chemin)
    distant = _distant(chemin, branche, distants)
    a_fetche, erreur = False, None
    if fetch and distant:
        sortie = _git(chemin, "fetch", "--prune", distant, delai=DELAI_FETCH)
        a_fetche = sortie.ok
        if not sortie.ok:
            erreur = "Mise à jour impossible. " + _traduire(sortie.erreur)
    resultat = {"branche": branche, "amont": None, "distant": bool(distants), "avance": 0, "retard": 0,
                "fetch": a_fetche, "erreur": erreur}
    if branche is None:  # tête détachée
        return resultat
    amont = _amont(chemin, branche, distant)
    resultat["amont"] = amont
    if amont:
        compte = _git(chemin, "rev-list", "--left-right", "--count", f"HEAD...{amont}")
        avance, _, retard = compte.texte.partition("\t") if compte.ok else ("", "", "")
        resultat["avance"], resultat["retard"] = _nombre(avance.strip()), _nombre(retard.strip())
    elif _existe(chemin, "HEAD"):  # jamais poussée : les commits absents de toute branche distante
        compte = _git(chemin, "rev-list", "--count", "HEAD", "--not", "--remotes")
        resultat["avance"] = _nombre(compte.texte) if compte.ok else 0
    return resultat


def _reponse(chemin: Path, ok: bool, message: str) -> dict:
    return {"ok": ok, "message": message, "etat": etat(chemin)}


def tirer(chemin: Path) -> dict:
    """Pull en avance rapide seulement : rien n'est modifié si c'est impossible."""
    distants = _distants(chemin)
    branche = _branche(chemin)
    if branche is None:
        return _reponse(chemin, False, "Tête détachée : passez sur une branche avant de tirer.")
    distant = _distant(chemin, branche, distants)
    if distant is None:
        return _reponse(chemin, False, "Ce dépôt n'a pas de distant.")
    recup = _git(chemin, "fetch", "--prune", distant, delai=DELAI_FETCH)
    if not recup.ok:
        return _reponse(chemin, False, "Pull impossible. " + _traduire(recup.erreur))
    amont = _amont(chemin, branche, distant)
    if amont is None:
        return _reponse(chemin, False, f"La branche « {branche} » n'existe pas encore sur le distant : rien à tirer.")
    compte = _git(chemin, "rev-list", "--left-right", "--count", f"HEAD...{amont}")
    avance, _, retard = compte.texte.partition("\t")
    avance, retard = _nombre(avance.strip()), _nombre(retard.strip())
    if retard == 0:
        return _reponse(chemin, True, "Déjà à jour.")
    if avance > 0:
        return _reponse(chemin, False, f"Branches divergentes ({avance} commit(s) local(aux), {retard} sur {amont}) : "
                                       "avance rapide impossible, rien n'a été modifié.")
    fusion = _git(chemin, "merge", "--ff-only", "--no-edit", amont, delai=DELAI_PUSH)
    if not fusion.ok:
        bas = fusion.erreur.lower()
        if "would be overwritten" in bas or "your local changes" in bas or "untracked working tree files" in bas:
            return _reponse(chemin, False, "Des changements non commités gênent le Pull : commitez-les ou mettez-les "
                                           "de côté. Rien n'a été modifié.")
        return _reponse(chemin, False, "Pull impossible. " + _traduire(fusion.erreur))
    return _reponse(chemin, True, f"{retard} commit(s) récupéré(s) depuis {amont}.")


def pousser(chemin: Path) -> dict:
    """Push de la seule branche courante (même main : c'est l'utilisateur qui le demande)."""
    distants = _distants(chemin)
    branche = _branche(chemin)
    if branche is None:
        return _reponse(chemin, False, "Tête détachée : impossible de pousser sans branche.")
    distant = _distant(chemin, branche, distants)
    if distant is None:
        return _reponse(chemin, False, "Ce dépôt n'a pas de distant.")
    if not _existe(chemin, "HEAD"):
        return _reponse(chemin, False, "Aucun commit à pousser.")
    # La branche distante suivie si elle est sur ce distant, sinon le même nom que la locale.
    cible = _config(chemin, f"branch.{branche}.merge") if _config(chemin, f"branch.{branche}.remote") == distant else ""
    if not cible.startswith("refs/heads/"):
        cible = f"refs/heads/{branche}"
    # Réfspec explicite, sans --all/--tags/--mirror ni étiquettes suivies.
    envoi = _git(chemin, "push", "--no-follow-tags", "-u", distant, f"HEAD:{cible}", delai=DELAI_PUSH)
    if not envoi.ok:
        bas = envoi.erreur.lower()
        if "non-fast-forward" in bas or "fetch first" in bas or "rejected" in bas:
            return _reponse(chemin, False, "Le distant a des commits que vous n'avez pas : faites d'abord un Pull.")
        return _reponse(chemin, False, "Push impossible. " + _traduire(envoi.erreur))
    nom = cible.removeprefix("refs/heads/")
    if "everything up-to-date" in envoi.erreur.lower():
        return _reponse(chemin, True, f"Rien de nouveau à pousser sur {distant}/{nom}.")
    return _reponse(chemin, True, f"Branche « {branche} » poussée sur {distant}/{nom}.")
