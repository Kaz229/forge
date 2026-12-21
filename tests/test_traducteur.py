import pytest
from claude_agent_sdk import (
    AssistantMessage, RateLimitEvent, RateLimitInfo, ResultMessage, TextBlock, ToolResultBlock, ToolUseBlock, UserMessage,
)

from forge.atelier import Traducteur, poids_usage


def assistant(*blocs, parent=None, mid=None, usage=None, modele="claude-opus-5-5"):
    return AssistantMessage(content=list(blocs), model=modele, parent_tool_use_id=parent, message_id=mid, usage=usage)


def deleguer(i, agent, desc="faire"):
    return ToolUseBlock(id=i, name="Agent", input={"subagent_type": agent, "description": desc, "prompt": "…"})


def test_suit_une_delegation_de_bout_en_bout():
    t = Traducteur()
    evs = t.traduire(assistant(TextBlock("Je confie ça."), deleguer("d1", "codeur", "Corriger le bug")))
    assert [e["type"] for e in evs] == ["texte", "delegation"]
    assert evs[1]["vers"] == "codeur" and evs[1]["consigne"] == "Corriger le bug"

    evs = t.traduire(assistant(ToolUseBlock(id="o1", name="Edit", input={"file_path": "src/a.py"}), parent="d1"))
    assert evs == [{"type": "outil", "agent": "codeur", "outil": "Edit", "detail": "src/a.py"}]

    evs = t.traduire(UserMessage(content=[ToolResultBlock(tool_use_id="d1", content="fait")]))
    assert evs == [{"type": "retour", "agent": "codeur", "erreur": False}]


def test_plan_suivi_par_les_delegations():
    t = Traducteur()
    plan = t.poser_plan([{"agent": "codeur", "tache": "A"}, {"agent": "testeur", "tache": "B"}, {"agent": "codeur", "tache": "C"}])
    assert [x["etat"] for x in plan["taches"]] == ["a_faire"] * 3

    evs = t.traduire(assistant(deleguer("d1", "codeur"), deleguer("d2", "codeur")))
    assert [e for e in evs if e["type"] == "tache"] == [
        {"type": "tache", "id": 1, "etat": "en_cours"}, {"type": "tache", "id": 3, "etat": "en_cours"}]

    evs = t.traduire(UserMessage(content=[ToolResultBlock(tool_use_id="d2", content="x", is_error=True)]))
    assert evs[-1] == {"type": "tache", "id": 3, "etat": "echec"}
    assert [x["etat"] for x in t.plan] == ["en_cours", "a_faire", "echec"]


def test_outil_planifier_cache_dans_le_fil():
    evs = Traducteur().traduire(assistant(ToolUseBlock(id="p", name="mcp__forge__planifier", input={"taches": []})))
    assert evs == []


def test_cout_reparti_par_agent_sans_double_compte():
    t = Traducteur()
    u_principal = {"input_tokens": 1000, "output_tokens": 100}
    u_codeur = {"input_tokens": 3000, "output_tokens": 300}
    t.traduire(assistant(deleguer("d1", "codeur"), mid="m1", usage=u_principal))
    t.traduire(assistant(TextBlock("suite du même message"), mid="m1", usage=u_principal))
    t.traduire(assistant(TextBlock("je code"), parent="d1", mid="m2", usage=u_codeur))
    (fin,) = t.traduire(ResultMessage(subtype="success", duration_ms=1, duration_api_ms=1, is_error=False,
                                      num_turns=2, session_id="s", total_cost_usd=0.40))
    parts = fin["par_agent"]
    assert parts["principal"]["cout_usd"] == pytest.approx(0.10)
    assert parts["codeur"]["cout_usd"] == pytest.approx(0.30)
    assert parts["codeur"]["jetons"] == 3300
    assert t.session_id == "s"


def test_poids_selon_le_modele():
    u = {"input_tokens": 1_000_000}
    assert poids_usage("claude-opus-5-5", u) == 4.0
    assert poids_usage("claude-sonnet-5-5", u) == 2.0
    assert poids_usage("claude-haiku-5-5", u) == pytest.approx(0.10)


def test_usage_claude_par_fenetre():
    raw = {"unifiedWindows": {"five_hour": {"utilization": 0.29, "resetsAt": 10, "status": "allowed"},
                              "seven_day": {"utilization": 0.08, "resetsAt": 20, "status": "allowed"}}}
    info = RateLimitInfo(status="allowed", rate_limit_type="five_hour", raw=raw)
    evs = Traducteur().traduire(RateLimitEvent(rate_limit_info=info, uuid="u", session_id="s"))
    assert [(e["fenetre"], e["utilisation"], e["reinitialisation"]) for e in evs] == [("five_hour", 0.29, 10), ("seven_day", 0.08, 20)]


def test_usage_claude():
    info = RateLimitInfo(status="allowed_warning", resets_at=123, rate_limit_type="five_hour", utilization=0.82)
    (ev,) = Traducteur().traduire(RateLimitEvent(rate_limit_info=info, uuid="u", session_id="s"))
    assert ev == {"type": "usage", "fenetre": "five_hour", "statut": "allowed_warning", "utilisation": 0.82, "reinitialisation": 123}


def test_ignore_le_texte_vide():
    assert Traducteur().traduire(assistant(TextBlock("  "))) == []


def test_agent_en_arriere_plan_rendu_a_la_fin_de_sa_tache():
    from claude_agent_sdk import TaskNotificationMessage, TaskStartedMessage

    t = Traducteur()
    t.poser_plan([{"agent": "git", "tache": "état"}])
    t.traduire(assistant(deleguer("d1", "git")))
    t.traduire(TaskStartedMessage(subtype="task_started", data={}, task_id="k1", description="x",
                                  uuid="u", session_id="s", tool_use_id="d1"))
    # Le « lancé » immédiat de l'outil Agent ne compte pas comme un retour.
    assert t.traduire(UserMessage(content=[ToolResultBlock(tool_use_id="d1", content="lancé")])) == []
    evs = t.traduire(TaskNotificationMessage(subtype="task_notification", data={}, task_id="k1", status="completed",
                                             output_file="", summary="", uuid="u2", session_id="s", tool_use_id="d1"))
    assert evs == [{"type": "retour", "agent": "git", "erreur": False}, {"type": "tache", "id": 1, "etat": "fait"}]
    assert t.traduire(TaskNotificationMessage(subtype="task_notification", data={}, task_id="k1", status="completed",
                                              output_file="", summary="", uuid="u3", session_id="s")) == []


def test_calibrage_du_cout_estime():
    from pathlib import Path

    from forge.atelier import Atelier

    a = Atelier(Path("."), [])
    a.calibrer(0.47, 0.16)
    assert a.calibrage == pytest.approx(0.47 / 0.16)
    a.calibrer(0.20, 0.10)
    assert a.calibrage == pytest.approx((0.47 / 0.16 + 2.0) / 2)
    a.calibrer(5.0, 0.0001)  # trop petit pour apprendre quoi que ce soit
    assert a.calibrage == pytest.approx((0.47 / 0.16 + 2.0) / 2)


def test_plan_propose_en_mode_plan_seul():
    t = Traducteur()
    t.propose = True
    assert t.poser_plan([{"agent": "codeur", "tache": "A"}])["propose"] is True


def test_estimation_cumulee():
    t = Traducteur()
    t.traduire(assistant(TextBlock("a"), mid="m1", usage={"output_tokens": 1_000_000}))
    t.traduire(ResultMessage(subtype="success", duration_ms=1, duration_api_ms=1, is_error=False,
                             num_turns=1, session_id="s", total_cost_usd=20))
    t.traduire(assistant(TextBlock("b"), mid="m2", usage={"output_tokens": 1_000_000}))
    assert t.estime == pytest.approx(40.0)
