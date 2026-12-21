import subprocess

import pytest
from fastapi.testclient import TestClient

from forge import serveur
from forge.serveur import app


def creer_depot(chemin):
    chemin.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", "-b", "main", str(chemin)], check=True)
    (chemin / "a.txt").write_text("un\ndeux\n")
    subprocess.run(["git", "-C", str(chemin), "add", "."], check=True)
    subprocess.run(["git", "-C", str(chemin), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"], check=True)


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("FORGE_RACINE", str(tmp_path / "depots"))
    monkeypatch.setenv("FORGE_AGENTS", str(tmp_path / "agents"))
    monkeypatch.setenv("FORGE_DONNEES", str(tmp_path / "donnees"))
    monkeypatch.setattr(serveur, "salles", {})
    (tmp_path / "depots").mkdir()
    return TestClient(app)


def test_etat_et_page(client):
    etat = client.get("/api/etat").json()
    assert etat["depots"] == [] and etat["equipe"] == []
    assert "Bash" in etat["outils"] and "inherit" in etat["modeles"]
    assert "Forge" in client.get("/").text
    assert client.get("/static/forge.js").status_code == 200


def test_etat_sans_dossier_de_depots(client, tmp_path, monkeypatch):
    monkeypatch.setenv("FORGE_RACINE", str(tmp_path / "absent"))
    client.post("/api/agents", json={"nom": "doc", "description": "Écrit la doc.", "consignes": "Clair."})
    r = client.get("/api/etat")
    assert r.status_code == 200
    assert r.json()["depots"] == [] and r.json()["racine_existe"] is False
    assert [m["nom"] for m in r.json()["equipe"]] == ["doc"]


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


def test_agent_ecrit_en_markdown(client):
    md = "---\ndescription: Traduit.\noutils: Read\nmodele: haiku\n---\nTraduis en anglais."
    r = client.post("/api/agents", json={"nom": "trad", "markdown": md})
    (m,) = r.json()["equipe"]
    assert (m["description"], m["outils"], m["modele"], m["consignes"]) == ("Traduit.", ["Read"], "haiku", "Traduis en anglais.")
    assert client.post("/api/agents", json={"nom": "flou", "markdown": "pas d'en-tête"}).status_code == 422


def test_agent_propre_a_un_projet(client, tmp_path):
    creer_depot(tmp_path / "depots" / "alpha")
    creer_depot(tmp_path / "depots" / "beta")
    commun = {"nom": "doc", "description": "Doc.", "consignes": "x"}
    client.post("/api/agents", json=commun)
    r = client.post("/api/agents", json={"nom": "sql", "description": "SQL.", "consignes": "y", "portee": "projet", "depot": "alpha"})
    assert [(m["nom"], m["portee"]) for m in r.json()["equipe"]] == [("doc", "commune"), ("sql", "projet")]
    assert [m["nom"] for m in client.get("/api/etat?depot=beta").json()["equipe"]] == ["doc"]
    assert (tmp_path / "agents" / "projets" / "alpha" / "sql.md").exists()
    assert client.post("/api/agents", json={**commun, "nom": "x", "portee": "projet"}).status_code == 422
    assert client.delete("/api/agents/sql?portee=projet&depot=beta").status_code == 404
    assert client.delete("/api/agents/sql?portee=projet&depot=alpha").json()["equipe"][0]["nom"] == "doc"


def test_changements_et_claude_md(client, tmp_path):
    depot = tmp_path / "depots" / "alpha"
    creer_depot(depot)
    assert client.get("/api/changements?depot=alpha").json()["fichiers"] == []
    (depot / "a.txt").write_text("un\ntrois\n")
    (depot / "b.txt").write_text("nouveau\n")
    r = client.get("/api/changements?depot=alpha").json()
    fichiers = {f["chemin"]: f for f in r["fichiers"]}
    assert (fichiers["a.txt"]["statut"], fichiers["a.txt"]["ajouts"], fichiers["a.txt"]["suppressions"]) == ("modifié", 1, 1)
    assert "-deux" in fichiers["a.txt"]["patch"] and "+trois" in fichiers["a.txt"]["patch"]
    assert (fichiers["b.txt"]["statut"], fichiers["b.txt"]["ajouts"], fichiers["b.txt"]["patch"]) == ("nouveau", 1, "+nouveau")
    assert r["branche"] == "main"
    assert client.get("/api/claude-md?depot=alpha").json()["contenu"] is None
    (depot / "CLAUDE.md").write_text("# Règles")
    assert client.get("/api/claude-md?depot=alpha").json()["contenu"] == "# Règles"
    assert client.get("/api/changements?depot=inconnu").status_code == 404


def test_simulateur_de_garde_fous(client):
    assert client.post("/api/garde", json={"commande": "git push", "agent": "codeur"}).json()["issue"] == "refus"
    r = client.post("/api/garde", json={"commande": "git push -u origin fix", "agent": "git", "branche": "fix"}).json()
    assert r["issue"] == "accord"
    assert client.post("/api/garde", json={"commande": "ls", "agent": "codeur"}).json()["issue"] == "passe"


def test_nouveau_depot(client, tmp_path):
    r = client.post("/api/depots", json={"nom": "neuf"})
    assert r.json() == {"id": "neuf"} and (tmp_path / "depots" / "neuf" / ".git").exists()
    assert client.post("/api/depots", json={"nom": "neuf"}).status_code == 422
    assert client.post("/api/depots", json={"nom": "../hors"}).status_code == 422
    assert client.post("/api/depots", json={"nom": "x", "url": "--upload-pack=touch"}).status_code == 422
    assert client.post("/api/depots", json={"nom": "", "url": "ftp://x/y.git"}).status_code == 422


def test_websocket_envoie_l_historique(client, tmp_path):
    creer_depot(tmp_path / "depots" / "alpha")
    with client.websocket_connect("/ws?depot=alpha") as ws:
        premier = ws.receive_json()
        assert premier == {"type": "historique", "evenements": [], "travaille": False}


def test_depot_inconnu_refuse(client):
    with client.websocket_connect("/ws?depot=nexiste") as ws:
        assert ws.receive_json()["type"] == "erreur"


def test_identifiant_de_depot_ne_sort_pas_de_la_racine(client, tmp_path):
    creer_depot(tmp_path / "hors-racine")
    for depot in ["../hors-racine", "", "/etc", "alpha/../../hors-racine"]:
        assert client.get("/api/changements", params={"depot": depot}).status_code == 404
