"""Une session de travail : l'agent principal sur un dépôt, avec son équipe."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from claude_agent_sdk import (
    AssistantMessage,
    ClaudeAgentOptions,
    ClaudeSDKClient,
    PermissionResultAllow,
    PermissionResultDeny,
    ResultMessage,
    TextBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
)

from .depots import branche_courante
from .equipe import Membre
from .garde import verifier_commande

PRINCIPAL = "principal"
OUTILS_DELEGATION = {"Agent", "Task"}

CONSIGNES_PRINCIPAL = """\
Tu es l'agent principal de Forge, l'atelier où l'utilisateur travaille sur ses dépôts git.
Tu comprends la demande, tu la découpes, puis tu confies chaque morceau à l'agent \
spécialisé qui convient (outil Agent). Tu fais toi-même seulement ce qui est court.
Ton équipe : {equipe}.
Règles : réponds en français, brièvement. Avant de modifier du code, crée une branche \
si tu es sur main ou master. Ne pousse jamais. À la fin, dis ce qui a changé et ce qui \
reste à vérifier."""


def resumer_entree(entree: dict[str, Any]) -> str:
    """Une ligne lisible pour un appel d'outil."""
    for cle in ("command", "file_path", "path", "pattern", "url", "query", "description"):
        if entree.get(cle):
            valeur = str(entree[cle]).replace("\n", " ")
            return valeur if len(valeur) <= 140 else valeur[:139] + "…"
    return ""


class Traducteur:
    """Traduit les messages du SDK en événements simples pour la page web."""

    def __init__(self) -> None:
        self.delegations: dict[str, str] = {}  # id de l'appel → nom de l'agent

    def agent_de(self, parent: str | None) -> str:
        return self.delegations.get(parent or "", PRINCIPAL)

    def traduire(self, message: Any) -> list[dict[str, Any]]:
        evenements: list[dict[str, Any]] = []
        if isinstance(message, AssistantMessage):
            agent = self.agent_de(message.parent_tool_use_id)
            for bloc in message.content:
                if isinstance(bloc, TextBlock) and bloc.text.strip():
                    evenements.append({"type": "texte", "agent": agent, "texte": bloc.text})
                elif isinstance(bloc, ToolUseBlock) and bloc.name in OUTILS_DELEGATION:
                    membre = bloc.input.get("subagent_type") or "agent"
                    self.delegations[bloc.id] = membre
                    evenements.append({
                        "type": "delegation",
                        "agent": agent,
                        "vers": membre,
                        "consigne": bloc.input.get("description") or resumer_entree(bloc.input),
                    })
                elif isinstance(bloc, ToolUseBlock):
                    evenements.append({
                        "type": "outil",
                        "agent": agent,
                        "outil": bloc.name,
                        "detail": resumer_entree(bloc.input),
                    })
        elif isinstance(message, UserMessage) and isinstance(message.content, list):
            for bloc in message.content:
                if isinstance(bloc, ToolResultBlock) and bloc.tool_use_id in self.delegations:
                    evenements.append({
                        "type": "retour",
                        "agent": self.delegations[bloc.tool_use_id],
                        "erreur": bool(bloc.is_error),
                    })
        elif isinstance(message, ResultMessage):
            evenements.append({
                "type": "fin",
                "duree_ms": message.duration_ms,
                "cout_usd": message.total_cost_usd,
                "tours": message.num_turns,
                "erreur": message.is_error,
                "raison": message.terminal_reason,
            })
        return evenements


class Atelier:
    def __init__(self, chemin: Path, equipe: list[Membre]) -> None:
        self.chemin = chemin
        self.equipe = equipe
        self.client: ClaudeSDKClient | None = None
        self.verrou = asyncio.Lock()
        self.refus: list[dict[str, str]] = []

    async def _autoriser(self, outil: str, entree: dict[str, Any], _contexte: Any):
        if outil == "Bash":
            raison = verifier_commande(str(entree.get("command", "")), branche_courante(self.chemin))
            if raison:
                self.refus.append({"commande": str(entree.get("command", "")), "raison": raison})
                return PermissionResultDeny(message=raison)
        return PermissionResultAllow()

    def options(self) -> ClaudeAgentOptions:
        noms = ", ".join(f"{m.nom} ({m.description})" for m in self.equipe) or "aucun agent"
        return ClaudeAgentOptions(
            cwd=str(self.chemin),
            system_prompt={
                "type": "preset",
                "preset": "claude_code",
                "append": CONSIGNES_PRINCIPAL.format(equipe=noms),
            },
            agents={m.nom: m.definition() for m in self.equipe},
            permission_mode="acceptEdits",
            can_use_tool=self._autoriser,
            setting_sources=["user", "project", "local"],
        )

    async def _client(self) -> ClaudeSDKClient:
        if self.client is None:
            self.client = ClaudeSDKClient(options=self.options())
            await self.client.connect()
        return self.client

    async def envoyer(self, texte: str) -> AsyncIterator[dict[str, Any]]:
        async with self.verrou:
            client = await self._client()
            traducteur = Traducteur()
            await client.query(texte)
            async for message in client.receive_response():
                for evenement in traducteur.traduire(message):
                    yield evenement
                while self.refus:
                    yield {"type": "refus", "agent": PRINCIPAL, **self.refus.pop(0)}

    async def arreter(self) -> None:
        if self.client is not None:
            await self.client.interrupt()

    async def fermer(self) -> None:
        if self.client is not None:
            await self.client.disconnect()
            self.client = None
