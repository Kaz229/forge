"""L'équipe : agents spécialisés déclarés dans des fichiers Markdown (dossier `agents/`).

Format d'un fichier :

    ---
    description: Quand l'agent principal doit faire appel à lui.
    outils: Read, Grep, Glob        (facultatif : tous les outils sinon)
    modele: inherit                  (facultatif : sonnet, opus, haiku ou un identifiant)
    ---
    Consignes de l'agent…

Le nom de l'agent est le nom du fichier sans `.md`. Les fichiers se gèrent aussi depuis l'app.

Deux portées : l'équipe commune (`agents/*.md`) sert à tous les dépôts ; les agents propres à
un dépôt vivent dans `agents/projets/<dépôt>/*.md` et s'ajoutent à l'équipe commune (ou la
remplacent pour un même nom) sur ce dépôt seulement.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path

from claude_agent_sdk import AgentDefinition

DOSSIER_PAR_DEFAUT = Path(__file__).resolve().parents[2] / "agents"
NOM_VALIDE = re.compile(r"^[a-z][a-z0-9-]{1,30}$")
NOMS_RESERVES = {"principal", "general-purpose"}
OUTILS_CONNUS = ["Read", "Grep", "Glob", "Edit", "Write", "Bash", "WebFetch", "WebSearch"]
MODELES = ["inherit", "opus", "sonnet", "haiku"]


@dataclass
class Membre:
    nom: str
    description: str
    consignes: str
    outils: list[str] | None
    modele: str | None
    portee: str = "commune"  # « commune » ou « projet »

    def definition(self, regles: str = "") -> AgentDefinition:
        """L'agent pour le SDK, avec les règles communes à la suite de ses consignes."""
        return AgentDefinition(
            description=self.description,
            prompt=f"{self.consignes}\n\n{regles}".strip(),
            tools=self.outils,
            model=self.modele,
        )

    def en_dict(self) -> dict:
        return {
            "nom": self.nom,
            "description": self.description,
            "consignes": self.consignes,
            "outils": self.outils,
            "modele": self.modele or "inherit",
            "portee": self.portee,
            "markdown": self.en_markdown(),
        }

    def en_markdown(self) -> str:
        lignes = ["---", f"description: {self.description}"]
        if self.outils:
            lignes.append(f"outils: {', '.join(self.outils)}")
        if self.modele and self.modele != "inherit":
            lignes.append(f"modele: {self.modele}")
        lignes += ["---", self.consignes.strip(), ""]
        return "\n".join(lignes)


def dossier_agents() -> Path:
    return Path(os.environ.get("FORGE_AGENTS", DOSSIER_PAR_DEFAUT)).expanduser()


# ——— Règles de design : les mêmes pour tous les agents ; la charte DESIGN.md d'un dépôt passe avant ———
LONGUEUR_REGLES = 12_000  # elles pèsent sur chaque agent lancé


def _fichier_regles() -> Path:
    return dossier_agents() / "regles" / "design.md"


def lire_regles() -> str:
    try:
        return _fichier_regles().read_text(encoding="utf-8").strip()
    except (OSError, UnicodeDecodeError):
        return ""


def bloc_regles() -> str:
    """Les règles, prêtes à suivre les consignes d'un agent."""
    regles = lire_regles()
    return f"# Règles de design communes\n\n{regles}" if regles else ""


def enregistrer_regles(texte: str) -> None:
    texte = texte.strip()
    if len(texte) > LONGUEUR_REGLES:
        raise ValueError(f"Trop long : {LONGUEUR_REGLES} caractères au plus, car chaque agent les relit.")
    _fichier_regles().parent.mkdir(parents=True, exist_ok=True)
    _fichier_regles().write_text(texte + "\n" if texte else "", encoding="utf-8")


def dossier_projet(depot: str, base: Path | None = None) -> Path:
    """Dossier des agents propres à un dépôt (l'identifiant peut contenir des « / »)."""
    if not depot or ".." in depot.split("/") or depot.startswith("/"):
        raise ValueError(f"Dépôt invalide : {depot!r}")
    return (base or dossier_agents()) / "projets" / depot.replace("/", "__")


def lire_membre(fichier: Path, portee: str = "commune") -> Membre:
    return analyser(fichier.read_text(encoding="utf-8"), fichier.stem, portee, fichier.name)


def analyser(texte: str, nom: str, portee: str = "commune", source: str = "") -> Membre:
    """Lit le Markdown d'un agent (en-tête + consignes)."""
    entete: dict[str, str] = {}
    corps = texte
    if texte.startswith("---"):
        _, bloc, corps = texte.split("---", 2)
        for ligne in bloc.strip().splitlines():
            cle, sep, valeur = ligne.partition(":")
            if sep:
                entete[cle.strip().lower()] = valeur.strip()
    if not entete.get("description"):
        raise ValueError(f"{source or nom} : il manque « description » dans l'en-tête.")
    outils = [o.strip() for o in entete.get("outils", "").split(",") if o.strip()] or None
    return Membre(
        nom=nom,
        description=entete["description"],
        consignes=corps.strip(),
        outils=outils,
        modele=entete.get("modele") or None,
        portee=portee,
    )


def charger_equipe(dossier: Path | None = None, depot: str | None = None) -> list[Membre]:
    """L'équipe commune, plus les agents propres à `depot` s'il est donné."""
    dossier = dossier or dossier_agents()
    membres: dict[str, Membre] = {}
    if dossier.is_dir():
        for f in sorted(dossier.glob("*.md")):
            membres[f.stem] = lire_membre(f)
    if depot:
        propre = dossier_projet(depot, dossier)
        if propre.is_dir():
            for f in sorted(propre.glob("*.md")):
                membres[f.stem] = lire_membre(f, "projet")
    return sorted(membres.values(), key=lambda m: m.nom)


def valider(donnees: dict) -> Membre:
    """Construit un membre à partir de ce que la page envoie ; lève ValueError si c'est invalide."""
    nom = str(donnees.get("nom", "")).strip().lower()
    if not NOM_VALIDE.match(nom):
        raise ValueError("Nom : minuscules, chiffres et tirets, 2 à 31 caractères, commençant par une lettre.")
    if nom in NOMS_RESERVES:
        raise ValueError(f"« {nom} » est réservé.")
    description = " ".join(str(donnees.get("description", "")).split())
    if not description:
        raise ValueError("La description est obligatoire : c'est elle qui dit à l'agent principal quand l'appeler.")
    consignes = str(donnees.get("consignes", "")).strip()
    if not consignes:
        raise ValueError("Les consignes sont obligatoires.")
    outils = [o for o in donnees.get("outils") or [] if o in OUTILS_CONNUS] or None
    modele = str(donnees.get("modele") or "inherit")
    if modele not in MODELES:
        raise ValueError(f"Modèle inconnu : {modele}.")
    portee = "projet" if donnees.get("portee") == "projet" else "commune"
    return Membre(nom=nom, description=description, consignes=consignes, outils=outils, modele=modele, portee=portee)


def valider_markdown(nom: str, texte: str, portee: str = "commune") -> Membre:
    """Valide un agent écrit directement en Markdown (onglet « fichier » de l'app)."""
    try:
        brut = analyser(texte, nom, portee)
    except ValueError as e:
        raise ValueError(str(e)) from e
    return valider({**brut.en_dict(), "nom": nom, "outils": brut.outils or []})


def fichier_de(nom: str, portee: str = "commune", depot: str | None = None, dossier: Path | None = None) -> Path:
    base = dossier_projet(depot or "", dossier) if portee == "projet" else (dossier or dossier_agents())
    return base / f"{nom}.md"


def enregistrer(membre: Membre, dossier: Path | None = None, depot: str | None = None) -> None:
    fichier = fichier_de(membre.nom, membre.portee, depot, dossier)
    fichier.parent.mkdir(parents=True, exist_ok=True)
    fichier.write_text(membre.en_markdown(), encoding="utf-8")


def supprimer(nom: str, dossier: Path | None = None, portee: str = "commune", depot: str | None = None) -> bool:
    if not NOM_VALIDE.match(nom):
        return False
    fichier = fichier_de(nom, portee, depot, dossier)
    if not fichier.exists():
        return False
    fichier.unlink()
    return True
