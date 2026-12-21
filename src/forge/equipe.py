"""L'équipe : agents spécialisés déclarés dans des fichiers Markdown (dossier `agents/`).

Format d'un fichier :

    ---
    description: Quand l'agent principal doit faire appel à lui.
    outils: Read, Grep, Glob        (facultatif : tous les outils sinon)
    modele: inherit                  (facultatif : sonnet, opus, haiku ou un identifiant)
    ---
    Consignes de l'agent…

Le nom de l'agent est le nom du fichier sans `.md`.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from claude_agent_sdk import AgentDefinition

DOSSIER_PAR_DEFAUT = Path(__file__).resolve().parents[2] / "agents"


@dataclass
class Membre:
    nom: str
    description: str
    consignes: str
    outils: list[str] | None
    modele: str | None

    def definition(self) -> AgentDefinition:
        return AgentDefinition(
            description=self.description,
            prompt=self.consignes,
            tools=self.outils,
            model=self.modele,
        )

    def en_dict(self) -> dict:
        return {"nom": self.nom, "description": self.description, "outils": self.outils}


def dossier_agents() -> Path:
    return Path(os.environ.get("FORGE_AGENTS", DOSSIER_PAR_DEFAUT)).expanduser()


def lire_membre(fichier: Path) -> Membre:
    texte = fichier.read_text(encoding="utf-8")
    entete: dict[str, str] = {}
    corps = texte
    if texte.startswith("---"):
        _, bloc, corps = texte.split("---", 2)
        for ligne in bloc.strip().splitlines():
            cle, sep, valeur = ligne.partition(":")
            if sep:
                entete[cle.strip().lower()] = valeur.strip()
    if not entete.get("description"):
        raise ValueError(f"{fichier.name} : il manque « description » dans l'en-tête.")
    outils = [o.strip() for o in entete.get("outils", "").split(",") if o.strip()] or None
    return Membre(
        nom=fichier.stem,
        description=entete["description"],
        consignes=corps.strip(),
        outils=outils,
        modele=entete.get("modele") or None,
    )


def charger_equipe(dossier: Path | None = None) -> list[Membre]:
    dossier = dossier or dossier_agents()
    if not dossier.is_dir():
        return []
    return [lire_membre(f) for f in sorted(dossier.glob("*.md"))]
