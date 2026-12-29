"""Une session de travail : l'agent principal sur un dépôt, avec son équipe."""

from __future__ import annotations

import asyncio
import copy
import dataclasses
import itertools
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from claude_agent_sdk import (
    AssistantMessage,
    ClaudeAgentOptions,
    ClaudeSDKClient,
    HookMatcher,
    PermissionResultAllow,
    TERMINAL_TASK_STATUSES,
    RateLimitEvent,
    ResultMessage,
    TaskNotificationMessage,
    TaskStartedMessage,
    TaskUpdatedMessage,
    TextBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
    create_sdk_mcp_server,
    tool,
)

from . import reglages
from .depots import branche_courante, racine
from .equipe import OUTILS_CONNUS, Membre, bloc_regles
from .garde import verifier_commande
from .points import creer_point, oublier_points, revenir

PRINCIPAL = "principal"
OUTILS_DELEGATION = {"Agent", "Task"}
OUTIL_PLAN = "mcp__forge__planifier"
OUTILS_MASQUES = {OUTIL_PLAN, "ToolSearch"}  # mécanique interne, sans intérêt dans le fil
OUTILS_QUI_MODIFIENT = {"Edit", "Write", "MultiEdit", "NotebookEdit"}
# Seuls les outils que les agents peuvent utiliser : chaque outil inutile alourdit chaque échange (~1 000 jetons).
OUTILS_SESSION = [*OUTILS_CONNUS, "Agent"]
MODELES_PRINCIPAL = ("haiku", "sonnet", "opus")
MODELE_DEFAUT = "sonnet"  # Opus coûte deux fois plus : on le choisit pour les grosses demandes
EFFORTS = ("low", "medium", "high")
EFFORT_DEFAUT = "medium"

PREFIXE_PLAN = """\
[Mode plan seul] N'exécute rien. Lis le code seulement si c'est nécessaire pour planifier, \
puis appelle l'outil planifier avec les tâches et l'agent de chacune. Termine par trois lignes : \
ce qui peut tourner en parallèle, ce qui demandera mon accord (push, PR…), et le volume de travail \
estimé (petit, moyen, gros). Ne délègue pas et ne modifie aucun fichier : j'enverrai « Lance le plan » \
si je suis d'accord.

Demande : """

Emettre = Callable[[dict[str, Any]], Awaitable[None]]

CONSIGNES_PRINCIPAL = """\
Tu es l'agent principal de Forge, l'atelier où l'utilisateur travaille sur ses dépôts git.
Chaque agent lancé repart d'un contexte vide et coûte cher : ne délègue que si ça vaut le coup.
Équipe (outil Agent, paramètre subagent_type) :
{equipe}

Découpage
- Demande courte (question, lecture d'un fichier, petite retouche, commande simple) : fais-la toi-même, \
sans plan ni agent.
- Demande plus grosse dont un seul agent est responsable : délègue directement, sans plan.
- Demande en plusieurs parties : appelle d'abord l'outil planifier avec la liste des tâches \
et l'agent de chacune, puis délègue chaque tâche. Lance dans le même message (en parallèle) \
les tâches indépendantes ; attends le résultat d'une tâche avant de lancer celles qui en dépendent.
- Chaque consigne donnée à un agent se suffit à elle-même : contexte, fichiers, ce qui est attendu.

Règles
- Tout ce qui touche git et GitHub (branche, commit, push, PR, conflits, clonage) va à l'agent git, \
s'il existe. Les nouveaux dépôts se clonent dans {racine}.
- Push et PR : seulement si l'utilisateur l'a demandé ; Forge lui demande son accord de toute façon.
- Réponds en français, brièvement. À la fin, dis ce qui a changé et ce qui reste à vérifier."""

# Prix en dollars par million de jetons : entrée, sortie, lecture de cache, écriture de cache.
# Ils ne servent qu'à répartir le coût total (donné exactement par Claude Code) entre les agents.
PRIX = {
    "fable": (8.0, 40.0, 0.20, 10.0),
    "opus": (4.0, 20.0, 0.20, 5.0),
    "sonnet": (2.0, 10.0, 0.10, 2.5),
    "haiku": (0.10, 0.50, 0.01, 0.125),
}


def poids_usage(modele: str, usage: dict[str, Any] | None) -> float:
    if not usage:
        return 0.0
    famille = next((f for f in PRIX if f in (modele or "")), "opus")
    entree, sortie, lecture, ecriture = PRIX[famille]
    return (
        usage.get("input_tokens", 0) * entree
        + usage.get("output_tokens", 0) * sortie
        + usage.get("cache_read_input_tokens", 0) * lecture
        + usage.get("cache_creation_input_tokens", 0) * ecriture
    ) / 1_000_000


def jetons(usage: dict[str, Any] | None) -> int:
    if not usage:
        return 0
    return sum(usage.get(c, 0) for c in (
        "input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"
    ))


def resumer_entree(entree: dict[str, Any]) -> str:
    """Une ligne lisible pour un appel d'outil."""
    for cle in ("command", "file_path", "path", "pattern", "url", "query", "description"):
        if entree.get(cle):
            valeur = str(entree[cle]).replace("\n", " ")
            return valeur if len(valeur) <= 140 else valeur[:139] + "…"
    return ""


def usage_claude(info: Any) -> list[dict[str, Any]]:
    """Usage de l'abonnement Claude, une entrée par fenêtre (5 h, semaine…)."""
    fenetres = (info.raw or {}).get("unifiedWindows") or {}
    if fenetres:
        return [
            {
                "type": "usage",
                "fenetre": nom,
                "statut": f.get("status", info.status),
                "utilisation": f.get("utilization"),
                "reinitialisation": f.get("resetsAt"),
            }
            for nom, f in fenetres.items()
        ]
    return [{
        "type": "usage",
        "fenetre": info.rate_limit_type or "inconnue",
        "statut": info.status,
        "utilisation": info.utilization,
        "reinitialisation": info.resets_at,
    }]


class Traducteur:
    """Traduit les messages du SDK en événements simples pour la page, pour un échange."""

    def __init__(self) -> None:
        self.delegations: dict[str, str] = {}  # id de l'appel Agent → nom de l'agent
        self.plan: list[dict[str, Any]] = []
        self.tache_de: dict[str, int] = {}  # id de l'appel Agent → id de la tâche du plan
        self.poids: dict[str, float] = {}
        self.jetons: dict[str, int] = {}
        self.vus: set[str] = set()  # messages déjà comptés (un message peut arriver en plusieurs morceaux)
        self.taches_sdk: dict[str, str] = {}  # id de tâche du SDK → id de l'appel Agent (agents en arrière-plan)
        self.rendus: set[str] = set()  # délégations déjà rendues
        self.session_id: str | None = None
        self.estime = 0.0  # coût estimé de l'échange en cours, pour le plafond
        self.propose = False  # mode plan seul : le plan attend le feu vert de l'utilisateur

    def agent_de(self, parent: str | None) -> str:
        return self.delegations.get(parent or "", PRINCIPAL)

    def poser_plan(self, taches: list[dict[str, str]]) -> dict[str, Any]:
        self.plan = [
            {"id": i, "agent": str(t.get("agent", "")), "tache": str(t.get("tache", "")), "etat": "a_faire"}
            for i, t in enumerate(taches, 1)
        ]
        return {"type": "plan", "taches": self.plan, "propose": self.propose}

    def _tache(self, id_appel: str, agent: str, etat: str) -> dict[str, Any] | None:
        if etat == "en_cours":
            tache = next((t for t in self.plan if t["agent"] == agent and t["etat"] == "a_faire"), None)
            if tache is None:
                return None
            self.tache_de[id_appel] = tache["id"]
        else:
            numero = self.tache_de.get(id_appel)
            tache = next((t for t in self.plan if t["id"] == numero), None)
            if tache is None:
                return None
        tache["etat"] = etat
        return {"type": "tache", "id": tache["id"], "etat": etat}

    def _compter(self, agent: str, message: AssistantMessage) -> None:
        cle = message.message_id or message.uuid
        if cle and cle in self.vus:
            return
        if cle:
            self.vus.add(cle)
        poids = poids_usage(message.model, message.usage)
        self.estime += poids
        self.poids[agent] = self.poids.get(agent, 0.0) + poids
        self.jetons[agent] = self.jetons.get(agent, 0) + jetons(message.usage)

    def repartir(self, total: float | None) -> dict[str, dict[str, float]]:
        """Répartit le coût d'un tour entre les agents, puis repart de zéro pour le tour suivant."""
        somme = sum(self.poids.values())
        agents = set(self.poids) | set(self.jetons)
        parts = {
            a: {
                "cout_usd": (total or 0) * (self.poids.get(a, 0) / somme) if somme else 0.0,
                "jetons": self.jetons.get(a, 0),
            }
            for a in agents
        }
        self.poids, self.jetons = {}, {}
        return parts

    def _rendre(self, id_appel: str, erreur: bool) -> list[dict[str, Any]]:
        if id_appel not in self.delegations or id_appel in self.rendus:
            return []
        self.rendus.add(id_appel)
        evenements = [{"type": "retour", "agent": self.delegations[id_appel], "erreur": erreur}]
        if maj := self._tache(id_appel, "", "echec" if erreur else "fait"):
            evenements.append(maj)
        return evenements

    def traduire(self, message: Any) -> list[dict[str, Any]]:
        evenements: list[dict[str, Any]] = []
        if isinstance(message, AssistantMessage):
            agent = self.agent_de(message.parent_tool_use_id)
            self._compter(agent, message)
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
                    if maj := self._tache(bloc.id, membre, "en_cours"):
                        evenements.append(maj)
                elif isinstance(bloc, ToolUseBlock) and bloc.name not in OUTILS_MASQUES:
                    evenements.append({
                        "type": "outil",
                        "agent": agent,
                        "outil": bloc.name,
                        "detail": resumer_entree(bloc.input),
                    })
        elif isinstance(message, UserMessage) and isinstance(message.content, list):
            for bloc in message.content:
                # Un agent en arrière-plan répond tout de suite « lancé » : on attend la fin de sa tâche.
                if isinstance(bloc, ToolResultBlock) and bloc.tool_use_id not in self.taches_sdk.values():
                    evenements += self._rendre(bloc.tool_use_id, bool(bloc.is_error))
        elif isinstance(message, TaskStartedMessage):
            if message.tool_use_id:
                self.taches_sdk[message.task_id] = message.tool_use_id
        elif isinstance(message, TaskNotificationMessage):
            id_appel = message.tool_use_id or self.taches_sdk.get(message.task_id, "")
            evenements += self._rendre(id_appel, message.status != "completed")
        elif isinstance(message, TaskUpdatedMessage):
            statut = message.status or message.patch.get("status")
            if statut in TERMINAL_TASK_STATUSES:
                evenements += self._rendre(self.taches_sdk.get(message.task_id, ""), statut != "completed")
        elif isinstance(message, RateLimitEvent):
            evenements += usage_claude(message.rate_limit_info)
        elif isinstance(message, ResultMessage):
            self.session_id = message.session_id
            evenements.append({
                "type": "fin",
                "duree_ms": message.duration_ms,
                "cout_usd": message.total_cost_usd,
                "tours": message.num_turns,
                "erreur": message.is_error,
                "raison": message.terminal_reason,
                "par_agent": self.repartir(message.total_cost_usd),
            })
        return evenements


async def _rien(_evenement: dict[str, Any]) -> None:
    return None


class Atelier:
    def __init__(self, chemin: Path, equipe: list[Membre]) -> None:
        self.chemin = chemin
        self.equipe = equipe
        self.client: ClaudeSDKClient | None = None
        self.session_id: str | None = None  # pour reprendre la conversation après un rechargement
        self.verrou = asyncio.Lock()
        self.emettre: Emettre = _rien
        self.traducteur = Traducteur()
        self.accords: dict[str, asyncio.Future[bool]] = {}
        self._numeros = itertools.count(1)
        self.perime = False  # l'équipe a changé : la session repartira au prochain message
        self.plan_seul = False
        self.modele = MODELE_DEFAUT
        self.effort = EFFORT_DEFAUT
        self.plan_propose: list[dict[str, Any]] | None = None  # plan en attente du feu vert
        self.calibrage = 1.0  # coût réel / coût estimé, appris au fil des échanges
        self.cumul = 0.0  # coût de toute la conversation, tel que Claude le compte (il survit à `resume`)

    # ——— Garde-fous ———
    async def _garde_bash(self, entree: dict[str, Any], _id: str | None, _ctx: Any) -> dict[str, Any]:
        commande = str(entree.get("tool_input", {}).get("command", ""))
        agent = entree.get("agent_type") or PRINCIPAL
        decision = verifier_commande(commande, branche_courante(self.chemin), agent, reglages.lire())
        if decision is None:
            return {}
        if decision.issue == "accord":
            if await self.demander_accord(agent, commande, decision.raison):
                return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "allow"}}
            raison = "L'utilisateur a refusé."
        else:
            raison = decision.raison
            await self.emettre({"type": "refus", "agent": agent, "commande": commande, "raison": raison})
        return {"hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": raison,
        }}

    async def demander_accord(self, agent: str, commande: str, raison: str) -> bool:
        identifiant = f"a{next(self._numeros)}"
        attente: asyncio.Future[bool] = asyncio.get_running_loop().create_future()
        self.accords[identifiant] = attente
        await self.emettre({"type": "accord", "id": identifiant, "agent": agent, "commande": commande, "raison": raison})
        try:
            ok = await asyncio.wait_for(attente, reglages.lire()["delai_accord_min"] * 60)
        except TimeoutError:
            ok = False
        finally:
            self.accords.pop(identifiant, None)
        await self.emettre({"type": "accord_rendu", "id": identifiant, "ok": ok})
        return ok

    def repondre_accord(self, identifiant: str, ok: bool) -> None:
        attente = self.accords.get(identifiant)
        if attente and not attente.done():
            attente.set_result(ok)

    async def _garde_plan(self, entree: dict[str, Any], _id: str | None, _ctx: Any) -> dict[str, Any]:
        """En mode plan seul, rien ne se délègue et rien ne s'écrit."""
        outil = entree.get("tool_name", "")
        if self.plan_seul and (outil in OUTILS_QUI_MODIFIENT or outil in OUTILS_DELEGATION):
            return {"hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": "Mode plan seul : propose le plan avec l'outil planifier, sans l'exécuter.",
            }}
        return {}

    async def _autoriser(self, _outil: str, _entree: dict[str, Any], _contexte: Any):
        return PermissionResultAllow()  # les refus passent par les hooks PreToolUse

    # ——— Outil de plan ———
    def _serveur_forge(self):
        @tool(
            "planifier",
            "Affiche à l'utilisateur le découpage de sa demande en tâches, chacune confiée à un agent. "
            "À appeler avant de déléguer quand la demande a plusieurs parties.",
            {
                "type": "object",
                "properties": {
                    "taches": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "agent": {"type": "string", "description": "Nom de l'agent de l'équipe"},
                                "tache": {"type": "string", "description": "La tâche, en une phrase"},
                            },
                            "required": ["agent", "tache"],
                        },
                    }
                },
                "required": ["taches"],
            },
        )
        async def planifier(args: dict[str, Any]) -> dict[str, Any]:
            await self.emettre(self.traducteur.poser_plan(args.get("taches") or []))
            return {"content": [{"type": "text", "text": "Plan affiché. Délègue maintenant chaque tâche."}]}

        return create_sdk_mcp_server("forge", tools=[planifier])

    # ——— Session ———
    def options(self) -> ClaudeAgentOptions:
        equipe = "\n".join(f"- {m.nom} : {m.description}" for m in self.equipe) or "- (aucun agent)"
        regles = bloc_regles()
        return ClaudeAgentOptions(
            cwd=str(self.chemin),
            system_prompt=f"{CONSIGNES_PRINCIPAL.format(equipe=equipe, racine=racine())}\n\n{regles}".strip(),
            model=self.modele,
            effort=self.effort,
            tools=OUTILS_SESSION,
            strict_mcp_config=True,  # pas de connecteurs personnels (Slack, Gmail…) : lourds, et sans rapport avec le code
            agents={m.nom: m.definition(regles) for m in self.equipe},
            mcp_servers={"forge": self._serveur_forge()},
            permission_mode="acceptEdits",
            can_use_tool=self._autoriser,
            hooks={"PreToolUse": [
                HookMatcher(matcher=None, hooks=[self._garde_plan]),
                HookMatcher(matcher="Bash", hooks=[self._garde_bash], timeout=(reglages.DELAI_MAX_MIN + 1) * 60),
            ]},
            # Les réglages du dépôt, et ceux de l'utilisateur (leurs hooks de sécurité s'appliquent aux agents).
            setting_sources=["user", "project"],
            forward_subagent_text=True,
            wait_for_background_agents=True,
            resume=self.session_id,
        )

    async def _client(self) -> ClaudeSDKClient:
        if self.perime and self.client is not None:
            await self.client.disconnect()
            self.client = None
        self.perime = False
        if self.client is None:
            self.client = ClaudeSDKClient(options=self.options())
            await self.client.connect()
        return self.client

    async def regler(self, modele: str | None, effort: str | None) -> None:
        """Modèle et effort de l'agent principal pour cet échange (valeurs inconnues : ignorées)."""
        if effort in EFFORTS and effort != self.effort:
            self.effort = effort
            self.perime = True  # l'effort se fixe à la connexion : la session repart, conversation gardée
        if modele in MODELES_PRINCIPAL and modele != self.modele:
            self.modele = modele
            if self.client is not None and not self.perime:
                await self.client.set_model(modele)

    async def envoyer(
        self, texte: str, plan_seul: bool = False, plafond: float | None = None,
        modele: str | None = None, effort: str | None = None,
    ) -> None:
        """Un échange complet. `plafond` (en dollars, estimé) coupe l'échange s'il est dépassé."""
        async with self.verrou:
            await self.regler(modele, effort)
            try:
                point = await asyncio.to_thread(creer_point, self.chemin, texte)
                await self.emettre({"type": "point", "id": point, "texte": texte[:160]})
            except Exception as erreur:  # sans point, on travaille quand même, en le disant
                await self.emettre({"type": "erreur", "message": f"Point de retour impossible : {erreur}"})
            client = await self._client()
            self.traducteur = Traducteur()
            self.traducteur.propose = self.plan_seul = plan_seul
            if not plan_seul and self.plan_propose:
                # Le plan proposé au tour précédent est lancé : on suit ses tâches.
                self.traducteur.plan = copy.deepcopy(self.plan_propose)
            coupe = False
            depense = 0.0  # coût réel des tours déjà finis dans cet échange
            estime_compte = 0.0  # part de l'estimation déjà couverte par un coût réel
            try:
                await client.query(PREFIXE_PLAN + texte if plan_seul else texte)
                async for message in client.receive_response():
                    if isinstance(message, ResultMessage):
                        message = dataclasses.replace(message, total_cost_usd=self.cout_du_tour(message.total_cost_usd))
                    for evenement in self.traducteur.traduire(message):
                        if evenement["type"] == "fin":
                            evenement["cumul_usd"] = self.cumul
                        await self.emettre(evenement)
                    if isinstance(message, ResultMessage) and message.total_cost_usd:
                        depense += message.total_cost_usd
                        self.calibrer(message.total_cost_usd, self.traducteur.estime - estime_compte)
                        estime_compte = self.traducteur.estime
                    if isinstance(message, AssistantMessage | ResultMessage):
                        cout = depense + (self.traducteur.estime - estime_compte) * self.calibrage
                        await self.emettre({"type": "estimation", "usd": cout, "plafond": plafond})
                        if plafond and not coupe and cout > plafond:
                            coupe = True
                            await self.emettre({"type": "plafond", "usd": cout, "plafond": plafond})
                            await self.arreter()
            finally:
                self.plan_seul = False
                self.plan_propose = copy.deepcopy(self.traducteur.plan) if plan_seul and self.traducteur.plan else None
            self.session_id = self.traducteur.session_id or self.session_id
            await self.emettre({"type": "repos"})

    def cout_du_tour(self, total: float | None) -> float:
        """Claude donne le coût cumulé de la conversation : le tour vaut la différence avec le précédent."""
        if total is None:
            return 0.0
        tour = total - self.cumul if total >= self.cumul else total  # plus petit : le compteur est reparti
        self.cumul = total
        return tour

    def calibrer(self, reel: float, estime: float) -> None:
        """Ajuste le rapport coût réel / coût estimé avec le dernier tour (moyenne glissante)."""
        if estime > 0.001:
            rapport = min(10.0, max(0.5, reel / estime))
            self.calibrage = rapport if self.calibrage == 1.0 else 0.5 * self.calibrage + 0.5 * rapport

    async def rembobiner(self, point: str) -> list[str]:
        """Remet le dossier dans l'état d'avant une demande. Renvoie les fichiers changés."""
        if self.verrou.locked():
            raise RuntimeError("L'atelier travaille : arrête-le avant de revenir en arrière.")
        return await asyncio.to_thread(revenir, self.chemin, point)

    async def arreter(self) -> None:
        for identifiant in list(self.accords):
            self.repondre_accord(identifiant, False)
        if self.client is not None:
            await self.client.interrupt()

    async def recharger(self, equipe: list[Membre]) -> None:
        """Nouvelle équipe : la session repart au prochain message, en gardant la conversation."""
        self.equipe = equipe
        self.perime = True

    async def fermer(self) -> None:
        self.session_id = None
        self.cumul = 0.0
        self.plan_propose = None
        try:
            await asyncio.to_thread(oublier_points, self.chemin)
        except Exception:
            pass  # pas grave : les points restent, inutilisés
        await self.deconnecter()

    async def deconnecter(self) -> None:
        if self.client is not None:
            await self.client.disconnect()
            self.client = None
