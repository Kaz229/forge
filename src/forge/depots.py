"""Repérage des dépôts git sous un dossier racine."""

from __future__ import annotations

import os
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass
from pathlib import Path

from . import reglages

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
    """Le dossier où chercher les dépôts : FORGE_RACINE, sinon le paramètre, sinon le défaut."""
    choisie = os.environ.get("FORGE_RACINE") or reglages.lire()["racine"]
    return Path(choisie or RACINE_PAR_DEFAUT).expanduser()


def _git(chemin: Path, *args: str) -> str:
    resultat = subprocess.run(
        ["git", "-C", str(chemin), *args],
        capture_output=True,
        text=True,
        timeout=10,
    )
    return resultat.stdout.rstrip() if resultat.returncode == 0 else ""  # garder les espaces du début (git status)


def branche_courante(chemin: Path) -> str:
    # symbolic-ref marche aussi sans commit ; rev-parse couvre la tête détachée
    return _git(chemin, "symbolic-ref", "--short", "-q", "HEAD") or _git(chemin, "rev-parse", "--short", "HEAD") or "?"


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
    with ThreadPoolExecutor(max_workers=8) as executeur:  # un appel git par dépôt : en parallèle
        depots = list(executeur.map(lambda c: lire_depot(c, base), [c for c in trouves if c != base]))
    return sorted(depots, key=lambda d: d.date_commit, reverse=True)


# ——— Changements en cours d'un dépôt ———
STATUTS = {"M": "modifié", "A": "ajouté", "D": "supprimé", "R": "renommé", "C": "copié", "?": "nouveau", "U": "conflit"}
LIGNES_MAX = 400  # au-delà, le diff d'un fichier est coupé


def _numstat(chemin: Path) -> dict[str, tuple[int, int]]:
    """Lignes ajoutées et supprimées par fichier, face au dernier commit (ou à vide sans commit)."""
    stats: dict[str, tuple[int, int]] = {}
    for ligne in _git(chemin, "diff", "--numstat", "--no-renames", _base(chemin)).splitlines():
        ajouts, suppressions, fichier = (ligne.split("\t", 2) + ["", "", ""])[:3]
        if fichier:
            stats[fichier] = (int(ajouts) if ajouts.isdigit() else 0, int(suppressions) if suppressions.isdigit() else 0)
    return stats


VIDE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"  # l'arbre vide de git, pour un dépôt sans commit


def _base(chemin: Path) -> str:
    return "HEAD" if _git(chemin, "rev-parse", "--verify", "-q", "HEAD") else VIDE


def _patchs_suivis(chemin: Path) -> dict[str, list[str]]:
    """Le diff de tous les fichiers suivis en un seul appel, découpé par fichier."""
    patchs: dict[str, list[str]] = {}
    courant: list[str] | None = None
    for ligne in _git(chemin, "diff", "--no-color", "--no-renames", "-U3", _base(chemin)).splitlines():
        if ligne.startswith("diff --git "):
            courant = None
        elif ligne.startswith("+++ ") or ligne.startswith("--- "):
            cible = ligne[4:]
            if cible != "/dev/null" and courant is None:
                courant = patchs.setdefault(cible[2:] if cible[:2] in ("a/", "b/") else cible, [])
        elif courant is not None and (ligne.startswith(("@@", "+", "-", " ", "\\"))):
            courant.append(ligne)
    return patchs


def _patch_nouveau(chemin: Path, fichier: str) -> tuple[str, bool]:
    cible = chemin / fichier
    try:
        if cible.stat().st_size > 200_000:
            return "", True
        lignes = cible.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeDecodeError):
        return "", False
    return "\n".join("+" + ligne for ligne in lignes[:LIGNES_MAX]), len(lignes) > LIGNES_MAX


def _compter_lignes(fichier: Path) -> int:
    try:
        with fichier.open("rb") as f:
            return sum(1 for _ in f)
    except OSError:
        return 0


def changements(chemin: Path) -> dict:
    """Fichiers modifiés depuis le dernier commit, avec leur diff."""
    stats = _numstat(chemin)
    patchs = _patchs_suivis(chemin)
    fichiers = []
    for ligne in _git(chemin, "status", "--porcelain=v1", "-uall").splitlines():
        code, fichier = ligne[:2], ligne[3:]
        if " -> " in fichier:
            fichier = fichier.split(" -> ", 1)[1]
        fichier = fichier.strip('"')
        nouveau = code == "??"
        lettre = "?" if nouveau else (code.strip() or "M")[0]
        if nouveau:
            patch, coupe = _patch_nouveau(chemin, fichier)
        else:
            corps = patchs.get(fichier, [])
            patch, coupe = "\n".join(corps[:LIGNES_MAX]), len(corps) > LIGNES_MAX
        if nouveau:
            ajouts, suppressions = _compter_lignes(chemin / fichier), 0
        else:
            ajouts, suppressions = stats.get(fichier, (0, 0))
        fichiers.append({
            "chemin": fichier,
            "statut": STATUTS.get(lettre, "modifié"),
            "ajouts": ajouts,
            "suppressions": suppressions,
            "patch": patch,
            "coupe": coupe,
        })
    return {
        "branche": branche_courante(chemin),
        "fichiers": fichiers,
        "ajouts": sum(f["ajouts"] for f in fichiers),
        "suppressions": sum(f["suppressions"] for f in fichiers),
    }


def lire_charte(chemin: Path) -> str | None:
    fichier = chemin / "DESIGN.md"
    return fichier.read_text(encoding="utf-8", errors="replace") if fichier.is_file() else None


def ecrire_charte(chemin: Path, texte: str) -> None:
    fichier = chemin / "DESIGN.md"
    if fichier.is_symlink():
        raise ValueError("DESIGN.md est un lien vers un autre fichier : modifie-le directement.")
    if not texte.strip():
        raise ValueError("La charte est vide. Pour t'en passer, supprime DESIGN.md du dépôt.")
    fichier.write_text(texte.rstrip() + "\n", encoding="utf-8")


def lire_claude_md(chemin: Path) -> str | None:
    for nom in ("CLAUDE.md", ".claude/CLAUDE.md"):
        fichier = chemin / nom
        if fichier.is_file():
            return fichier.read_text(encoding="utf-8", errors="replace")
    return None


# ——— Nouveau dépôt (clonage ou création), lancé par l'utilisateur depuis l'app ———
NOM_DEPOT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
URL_GIT = re.compile(r"^(https://[^\s]+|git@[^\s:]+:[^\s]+)$")


def nouveau_depot(nom: str, url: str = "", base: Path | None = None) -> Path:
    """Clone `url` dans la racine sous le nom `nom`, ou crée un dépôt vide s'il n'y a pas d'URL."""
    nom, url = nom.strip(), url.strip()
    if not nom and url:
        nom = url.rstrip("/").rsplit("/", 1)[-1].rsplit(":", 1)[-1].removesuffix(".git")
    if not NOM_DEPOT.match(nom) or nom in {".", ".."}:
        raise ValueError("Nom : lettres, chiffres, points, tirets et soulignés, sans espace.")
    if url and not URL_GIT.match(url):
        raise ValueError("Adresse : https://… ou git@hôte:chemin.")
    cible = (base or racine()) / nom
    if cible.exists():
        raise ValueError(f"« {nom} » existe déjà dans {cible.parent}.")
    if url:
        resultat = subprocess.run(
            ["git", "clone", "--", url, str(cible)], capture_output=True, text=True, timeout=600,
            env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
        )
        if resultat.returncode != 0:
            raise ValueError("Le clonage a échoué : " + (resultat.stderr.strip().splitlines() or ["erreur inconnue"])[-1])
    else:
        cible.mkdir(parents=True)
        subprocess.run(["git", "init", "-q", "-b", "main", str(cible)], check=True, timeout=30)
    return cible


# ——— Historique git en graphe (voies façon client git) ———
SEPARATEUR = "\x1f"


def _refs(decorations: str) -> list[dict[str, str]]:
    """« HEAD -> main, origin/main, tag: v1 » → étiquettes typées."""
    refs = []
    for brut in (d.strip() for d in decorations.split(",") if d.strip()):
        if brut.startswith("HEAD -> "):
            refs.append({"nom": brut[8:], "genre": "tete"})
        elif brut == "HEAD":
            refs.append({"nom": "HEAD", "genre": "detachee"})
        elif brut.startswith("tag: "):
            refs.append({"nom": brut[5:], "genre": "etiquette"})
        elif brut.startswith("refs/forge/"):
            continue  # nos points de retour : sans intérêt ici
        elif "/" in brut and brut.split("/", 1)[0] in ("origin", "upstream"):
            if not brut.endswith("/HEAD"):
                refs.append({"nom": brut, "genre": "distante"})
        else:
            refs.append({"nom": brut, "genre": "locale"})
    return refs


def calculer_voies(commits: list[dict]) -> None:
    """Ajoute à chaque commit (du plus récent au plus ancien) sa colonne et les traits de sa ligne.

    - `voie` : colonne du point ;
    - `haut` : traits [colonne en haut de la ligne, colonne au milieu] (un trait qui finit sur le point
      arrive au milieu dans la colonne du point) ;
    - `bas` : traits [colonne au milieu, colonne en bas de la ligne] (les parents partent du point).
    """
    voies: list[str | None] = []  # hash attendu dans chaque colonne
    for c in commits:
        avant = list(voies)
        if c["hash"] in voies:
            colonne = voies.index(c["hash"])
        else:
            colonne = voies.index(None) if None in voies else len(voies)
            if colonne == len(voies):
                voies.append(None)
        haut = [[i, colonne if h == c["hash"] else i] for i, h in enumerate(avant) if h is not None]
        for i, h in enumerate(voies):
            if h == c["hash"]:
                voies[i] = None
        sorties = []
        for n, parent in enumerate(c["parents"]):
            if n == 0 and voies[colonne] is None and parent not in voies:
                voies[colonne] = parent
                sorties.append(colonne)
            elif parent in voies:
                sorties.append(voies.index(parent))
            else:
                libre = voies.index(None) if None in voies else len(voies)
                if libre == len(voies):
                    voies.append(None)
                voies[libre] = parent
                sorties.append(libre)
        while voies and voies[-1] is None:
            voies.pop()
        bas = [[colonne, s] for s in sorties]
        bas += [[i, i] for i, h in enumerate(voies) if h is not None and i not in sorties]
        c.update(voie=colonne, haut=haut, bas=bas)


def historique_git(chemin: Path, nombre: int = 150, tout: bool = True) -> dict:
    """Les derniers commits de toutes les branches (ou des branches locales), avec leurs voies."""
    format_ = SEPARATEUR.join(["%H", "%h", "%P", "%an", "%ct", "%D", "%s"])
    portee = ["--exclude=refs/forge/*", "--all"] if tout else ["--branches", "--tags"]
    sortie = _git(chemin, "log", *portee, "--topo-order", f"-n{nombre}", "--decorate=short", f"--format={format_}")
    commits = []
    for ligne in sortie.splitlines():
        champs = ligne.split(SEPARATEUR)
        if len(champs) < 7:
            continue
        h, court, parents, auteur, date, deco, sujet = champs[:7]
        commits.append({
            "hash": h, "court": court, "parents": parents.split(), "auteur": auteur,
            "date": int(date) if date.isdigit() else 0, "refs": _refs(deco), "sujet": sujet,
        })
    connus = {c["hash"] for c in commits}
    for c in commits:  # les parents hors de la fenêtre ne tirent pas de trait vers le bas
        c["parents"] = [p for p in c["parents"] if p in connus] or ([] if not c["parents"] else c["parents"][:1])
    calculer_voies(commits)
    return {"branche": branche_courante(chemin), "commits": commits, "complet": len(commits) < nombre}


HASH = re.compile(r"^[0-9a-f]{7,40}$")


def detail_commit(chemin: Path, empreinte: str) -> dict:
    if not HASH.match(empreinte):
        raise ValueError("Commit inconnu.")
    message = _git(chemin, "show", "-s", "--format=%B", empreinte)
    if not message and not _git(chemin, "cat-file", "-t", empreinte):
        raise ValueError("Commit inconnu.")
    fichiers = []
    for ligne in _git(chemin, "show", "--numstat", "--format=", "--no-renames", empreinte).splitlines():
        ajouts, suppressions, fichier = (ligne.split("\t", 2) + ["", "", ""])[:3]
        if fichier:
            fichiers.append({"chemin": fichier, "ajouts": int(ajouts) if ajouts.isdigit() else 0,
                             "suppressions": int(suppressions) if suppressions.isdigit() else 0})
    return {"message": message.strip(), "fichiers": fichiers}
