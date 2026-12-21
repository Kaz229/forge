from fastapi.testclient import TestClient

from forge.serveur import app


def test_etat_et_page(tmp_path, monkeypatch):
    monkeypatch.setenv("FORGE_RACINE", str(tmp_path))
    client = TestClient(app)
    etat = client.get("/api/etat").json()
    assert etat["depots"] == [] and len(etat["equipe"]) == 4
    assert "Forge" in client.get("/").text
    assert client.get("/static/forge.js").status_code == 200


def test_depot_inconnu_refuse(tmp_path, monkeypatch):
    monkeypatch.setenv("FORGE_RACINE", str(tmp_path))
    with TestClient(app).websocket_connect("/ws?depot=nexiste") as ws:
        assert ws.receive_json()["type"] == "erreur"
