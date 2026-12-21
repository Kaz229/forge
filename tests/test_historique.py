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
