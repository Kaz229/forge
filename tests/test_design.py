import pytest
from fastapi.testclient import TestClient

from forge import equipe, serveur
from forge.atelier import Atelier


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("FORGE_RACINE", str(tmp_path / "depots"))
    monkeypatch.setenv("FORGE_AGENTS", str(tmp_path / "agents"))
    monkeypatch.setenv("FORGE_DONNEES", str(tmp_path / "donnees"))
    monkeypatch.setattr(serveur, "salles", {})
    (tmp_path / "depots" / "alpha" / ".git").mkdir(parents=True)
    return TestClient(serveur.app)


def test_tous_les_agents_livres_recoivent_les_memes_regles(tmp_path):
    regles = equipe.bloc_regles()
    assert "DESIGN.md" in regles and len(regles) < 4000  # elles pèsent sur chaque agent : rester court
    membres = equipe.charger_equipe()
    assert "regles" not in [m.nom for m in membres]
    o = Atelier(tmp_path, membres).options()
    assert o.system_prompt.endswith(regles)
    assert len(o.agents) == len(membres) and all(a.prompt.endswith(regles) for a in o.agents.values())


def test_regles_absentes_ou_vides(client, tmp_path):
    assert equipe.bloc_regles() == ""
    m = equipe.Membre("doc", "Doc.", "Sois clair.", None, None)
    assert m.definition(equipe.bloc_regles()).prompt == "Sois clair."


def test_changer_les_regles_communes(client, tmp_path):
    salle = serveur._salle("alpha")
    salle.atelier.perime = False
    r = client.put("/api/design", json={"portee": "communes", "texte": "Du {violet} partout.\n"})
    assert r.json() == {"communes": "Du {violet} partout.", "projet": None}
    assert salle.atelier.perime  # la session reprendra avec les nouvelles règles
    assert "Du {violet} partout." in salle.atelier.options().system_prompt
    assert client.put("/api/design", json={"portee": "communes", "texte": "x" * 20_000}).status_code == 422


def test_charte_du_depot(client, tmp_path):
    envoyer = lambda texte, depot="alpha": client.put("/api/design", json={"portee": "projet", "depot": depot, "texte": texte})
    assert client.get("/api/design?depot=alpha").json()["projet"] is None
    assert envoyer("# Charte").json()["projet"] == "# Charte\n"
    assert (tmp_path / "depots" / "alpha" / "DESIGN.md").read_text() == "# Charte\n"
    assert envoyer("  ").status_code == 422
    assert envoyer("x", "../ailleurs").status_code == 404
    assert client.put("/api/design", json={"portee": "autre", "texte": "x"}).status_code == 422


def test_charte_ni_par_un_lien_ni_pendant_le_travail(client, tmp_path):
    ailleurs = tmp_path / "ailleurs.md"
    ailleurs.write_text("intact")
    (tmp_path / "depots" / "alpha" / "DESIGN.md").symlink_to(ailleurs)
    corps = {"portee": "projet", "depot": "alpha", "texte": "écrasé"}
    assert client.put("/api/design", json=corps).status_code == 422
    assert ailleurs.read_text() == "intact"

    class Occupee:
        travaille = True

    serveur.salles["alpha"] = Occupee()
    assert client.put("/api/design", json=corps).status_code == 409
