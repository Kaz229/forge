from claude_agent_sdk import (
    AssistantMessage,
    ResultMessage,
    TextBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
)

from forge.atelier import Traducteur


def assistant(*blocs, parent=None):
    return AssistantMessage(content=list(blocs), model="m", parent_tool_use_id=parent)


def test_suit_une_delegation_de_bout_en_bout():
    t = Traducteur()
    evs = t.traduire(assistant(
        TextBlock("Je confie ça."),
        ToolUseBlock(id="d1", name="Agent", input={"subagent_type": "codeur", "description": "Corriger le bug", "prompt": "…"}),
    ))
    assert [e["type"] for e in evs] == ["texte", "delegation"]
    assert evs[1]["vers"] == "codeur" and evs[1]["consigne"] == "Corriger le bug"

    evs = t.traduire(assistant(ToolUseBlock(id="o1", name="Edit", input={"file_path": "src/a.py"}), parent="d1"))
    assert evs == [{"type": "outil", "agent": "codeur", "outil": "Edit", "detail": "src/a.py"}]

    evs = t.traduire(UserMessage(content=[ToolResultBlock(tool_use_id="d1", content="fait")]))
    assert evs == [{"type": "retour", "agent": "codeur", "erreur": False}]


def test_resultat_final():
    r = ResultMessage(subtype="success", duration_ms=4200, duration_api_ms=4000, is_error=False,
                      num_turns=3, session_id="s", total_cost_usd=0.12)
    (ev,) = Traducteur().traduire(r)
    assert ev["type"] == "fin" and ev["cout_usd"] == 0.12 and ev["tours"] == 3


def test_ignore_le_texte_vide():
    assert Traducteur().traduire(assistant(TextBlock("  "))) == []
