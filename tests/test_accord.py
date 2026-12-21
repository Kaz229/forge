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
