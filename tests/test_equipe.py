import pytest

from forge.equipe import charger_equipe, lire_membre


def test_equipe_livree_avec_forge():
    noms = [m.nom for m in charger_equipe()]
    assert noms == ["codeur", "explorateur", "relecteur", "testeur"]


def test_lit_un_agent(tmp_path):
    f = tmp_path / "docteur.md"
    f.write_text("---\ndescription: Soigne le code.\noutils: Read, Grep\nmodele: sonnet\n---\nSois doux.\n")
    m = lire_membre(f)
    d = m.definition()
    assert (m.nom, d.description, d.tools, d.model, d.prompt) == (
        "docteur", "Soigne le code.", ["Read", "Grep"], "sonnet", "Sois doux."
    )


def test_outils_facultatifs(tmp_path):
    f = tmp_path / "libre.md"
    f.write_text("---\ndescription: Fait tout.\n---\nVas-y.")
    assert lire_membre(f).outils is None


def test_description_obligatoire(tmp_path):
    f = tmp_path / "flou.md"
    f.write_text("Pas d'en-tête.")
    with pytest.raises(ValueError, match="description"):
        lire_membre(f)
