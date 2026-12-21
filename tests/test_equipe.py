import pytest

from forge.equipe import charger_equipe, enregistrer, lire_membre, supprimer, valider


def test_equipe_livree_avec_forge():
    noms = [m.nom for m in charger_equipe()]
    assert noms == ["codeur", "design", "explorateur", "git", "relecteur", "testeur"]


def test_lit_un_agent(tmp_path):
    f = tmp_path / "docteur.md"
    f.write_text("---\ndescription: Soigne le code.\noutils: Read, Grep\nmodele: sonnet\n---\nSois doux.\n")
    d = lire_membre(f).definition()
    assert (d.description, d.tools, d.model, d.prompt) == ("Soigne le code.", ["Read", "Grep"], "sonnet", "Sois doux.")


def test_aller_retour_fichier(tmp_path):
    m = valider({"nom": "doc", "description": "Écrit la doc.\nPropre.", "consignes": "Sois clair.",
                 "outils": ["Read", "Inconnu", "Write"], "modele": "haiku"})
    enregistrer(m, tmp_path)
    relu = lire_membre(tmp_path / "doc.md")
    assert relu == m
    assert relu.description == "Écrit la doc. Propre."
    assert relu.outils == ["Read", "Write"]
    assert supprimer("doc", tmp_path) and not (tmp_path / "doc.md").exists()
    assert not supprimer("doc", tmp_path)


def test_modele_herite_et_outils_vides(tmp_path):
    m = valider({"nom": "libre", "description": "Tout.", "consignes": "Vas-y.", "outils": []})
    enregistrer(m, tmp_path)
    assert "outils" not in (tmp_path / "libre.md").read_text()
    assert lire_membre(tmp_path / "libre.md").outils is None


@pytest.mark.parametrize("donnees,message", [
    ({"nom": "A b", "description": "x", "consignes": "y"}, "Nom"),
    ({"nom": "principal", "description": "x", "consignes": "y"}, "réservé"),
    ({"nom": "ok", "description": " ", "consignes": "y"}, "description"),
    ({"nom": "ok", "description": "x", "consignes": ""}, "consignes"),
    ({"nom": "ok", "description": "x", "consignes": "y", "modele": "gpt"}, "Modèle"),
    ({"nom": "../x", "description": "x", "consignes": "y"}, "Nom"),
])
def test_validation(donnees, message):
    with pytest.raises(ValueError, match=message):
        valider(donnees)
