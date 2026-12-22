import asyncio
from pathlib import Path

from forge.atelier import Atelier


def test_accord_attend_la_reponse_de_l_utilisateur():
    async def scenario(ok):
        atelier = Atelier(Path("."), [])
        recus = []

        async def emettre(ev):
            recus.append(ev)
            if ev["type"] == "accord":
                asyncio.get_running_loop().call_soon(atelier.repondre_accord, ev["id"], ok)

        atelier.emettre = emettre
        sortie = await atelier._garde_bash(
            {"tool_input": {"command": "git push -u origin fix"}, "agent_type": "git"}, None, None)
        return sortie["hookSpecificOutput"]["permissionDecision"], [e["type"] for e in recus]

    assert asyncio.run(scenario(True)) == ("allow", ["accord", "accord_rendu"])
    assert asyncio.run(scenario(False)) == ("deny", ["accord", "accord_rendu"])


def test_refus_sans_demander():
    async def scenario():
        atelier = Atelier(Path("."), [])
        recus = []

        async def emettre(ev):
            recus.append(ev)

        atelier.emettre = emettre
        sortie = await atelier._garde_bash({"tool_input": {"command": "git push"}}, None, None)
        return sortie["hookSpecificOutput"]["permissionDecision"], recus

    decision, recus = asyncio.run(scenario())
    assert decision == "deny" and recus[0]["type"] == "refus" and recus[0]["agent"] == "principal"


def test_commande_ordinaire_passe():
    sortie = asyncio.run(Atelier(Path("."), [])._garde_bash({"tool_input": {"command": "ls"}}, None, None))
    assert sortie == {}


def test_mode_plan_seul_bloque_ecriture_et_delegation():
    atelier = Atelier(Path("."), [])

    def decision(outil):
        sortie = asyncio.run(atelier._garde_plan({"tool_name": outil}, None, None))
        return sortie.get("hookSpecificOutput", {}).get("permissionDecision")

    assert decision("Edit") is None
    atelier.plan_seul = True
    assert [decision(o) for o in ("Edit", "Write", "Agent", "Task")] == ["deny"] * 4
    assert decision("Read") is None and decision("mcp__forge__planifier") is None


def test_reglages_d_economie_par_defaut():
    from forge.atelier import EFFORT_DEFAUT, MODELE_DEFAUT

    o = Atelier(Path("."), []).options()
    assert (o.model, o.effort) == (MODELE_DEFAUT, EFFORT_DEFAUT) == ("sonnet", "medium")
    assert o.setting_sources == ["user", "project"]
    assert "Agent" in o.tools and "Bash" in o.tools and "TodoWrite" not in o.tools
    assert o.strict_mcp_config is True and list(o.mcp_servers) == ["forge"]
    assert isinstance(o.system_prompt, str) and "ne délègue que si ça vaut le coup" in o.system_prompt


def test_regler_modele_et_effort():
    class Faux:
        def __init__(self):
            self.modeles = []

        async def set_model(self, m):
            self.modeles.append(m)

    async def scenario():
        a = Atelier(Path("."), [])
        a.client = Faux()
        await a.regler("opus", None)
        assert (a.modele, a.client.modeles, a.perime) == ("opus", ["opus"], False)
        await a.regler("opus", None)  # inchangé : rien à refaire
        assert a.client.modeles == ["opus"]
        await a.regler("gpt-4", "énorme")  # inconnus : ignorés
        assert (a.modele, a.effort, a.perime) == ("opus", "medium", False)
        await a.regler("haiku", "low")  # l'effort change : la session repart, le modèle suivra la nouvelle connexion
        assert (a.modele, a.effort, a.perime, a.client.modeles) == ("haiku", "low", True, ["opus"])
        assert a.options().model == "haiku" and a.options().effort == "low"

    asyncio.run(scenario())


def test_equipe_livree_economique():
    from forge.equipe import charger_equipe

    modeles = {m.nom: m.modele for m in charger_equipe()}
    assert modeles == {"codeur": "sonnet", "design": "sonnet", "explorateur": "haiku",
                       "git": "haiku", "relecteur": "haiku", "testeur": "haiku"}
