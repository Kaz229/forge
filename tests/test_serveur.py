import pytest
from fastapi.testclient import TestClient

from forge.serveur import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("FORGE_RACINE", str(tmp_path / "depots"))
    monkeypatch.setenv("FORGE_AGENTS", str(tmp_path / "agents"))
    (tmp_path / "depots").mkdir()
    return TestClient(app)


def test_etat_et_page(client):
    etat = client.get("/api/etat").json()
    assert etat["depots"] == [] and etat["equipe"] == []
    assert "Bash" in etat["outils"] and "inherit" in etat["modeles"]
    assert "Forge" in client.get("/").text
    assert client.get("/static/forge.js").status_code == 200


def test_gestion_des_agents(client):
    agent = {"nom": "doc", "description": "Écrit la doc.", "consignes": "Clair.", "outils": ["Read"], "modele": "sonnet"}
    r = client.post("/api/agents", json=agent)
    assert r.status_code == 200 and r.json()["equipe"][0]["nom"] == "doc"
    assert client.post("/api/agents", json=agent).status_code == 409

    r = client.put("/api/agents/doc", json={**agent, "description": "Écrit le README."})
    assert r.json()["equipe"][0]["description"] == "Écrit le README."
    assert client.put("/api/agents/inconnu", json=agent).status_code == 404
    assert client.post("/api/agents", json={**agent, "nom": "Mauvais Nom"}).status_code == 422

    assert client.delete("/api/agents/doc").json()["equipe"] == []
    assert client.delete("/api/agents/doc").status_code == 404


def test_depot_inconnu_refuse(client):
    with client.websocket_connect("/ws?depot=nexiste") as ws:
        assert ws.receive_json()["type"] == "erreur"
