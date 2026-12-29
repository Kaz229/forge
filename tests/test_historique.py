from forge.historique import Journal, Sessions


def test_journal_garde_le_fil_entre_deux_lancements(tmp_path):
    j = Journal("groupe/alpha", tmp_path)
    j.ajouter({"type": "demande", "texte": "Bonjour"})
    j.ajouter({"type": "estimation", "usd": 0.1})  # éphémère : pas gardé
    j.ajouter({"type": "texte", "agent": "principal", "texte": "Salut"})
    assert (tmp_path / "journaux" / "groupe__alpha.jsonl").exists()
    relu = Journal("groupe/alpha", tmp_path)
    assert [e["type"] for e in relu.evenements] == ["demande", "texte"]
    relu.vider()
    assert Journal("groupe/alpha", tmp_path).evenements == []


def test_sessions(tmp_path):
    s = Sessions(tmp_path)
    assert s.lire("alpha") is None
    s.ecrire("alpha", "sess-1")
    assert Sessions(tmp_path).lire("alpha") == "sess-1"
    s.ecrire("alpha", None)
    assert s.lire("alpha") is None


def test_anciens_couts_cumules_ramenes_au_tour():
    from forge.historique import corriger_cumuls

    evs = [
        {"type": "fin", "cout_usd": 0.4, "par_agent": {"principal": {"cout_usd": 0.4, "jetons": 1}}},
        {"type": "texte"},
        {"type": "fin", "cout_usd": 1.0, "par_agent": {"principal": {"cout_usd": 0.25, "jetons": 1}, "codeur": {"cout_usd": 0.75, "jetons": 1}}},
        {"type": "fin", "cout_usd": 0.1, "cumul_usd": 1.1, "par_agent": {}},  # nouveau format : intact
        {"type": "fin", "cout_usd": 0.3, "par_agent": {}},  # plus petit que le cumul : session repartie
    ]
    assert corriger_cumuls(evs) == 0.3
    assert [round(e["cout_usd"], 6) for e in evs if e["type"] == "fin"] == [0.4, 0.6, 0.1, 0.3]
    assert round(evs[2]["par_agent"]["codeur"]["cout_usd"], 6) == 0.45
    avant = [dict(e) for e in evs]
    corriger_cumuls(evs)  # relancer ne change plus rien
    assert evs == avant


def test_cout_du_tour():
    from pathlib import Path

    from forge.atelier import Atelier

    a = Atelier(Path("."), [])
    a.cumul = 11.07  # repris du journal après un redémarrage
    assert round(a.cout_du_tour(11.12), 6) == 0.05
    assert a.cout_du_tour(11.12) == 0
    assert a.cout_du_tour(0.2) == 0.2 and a.cumul == 0.2
    assert a.cout_du_tour(None) == 0
