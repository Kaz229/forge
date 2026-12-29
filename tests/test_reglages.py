import json

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from forge import depots, reglages, serveur
from forge.garde import verifier_commande
from forge.historique import Journal, Sessions


@pytest.fixture(autouse=True)
def donnees(tmp_path, monkeypatch):
    monkeypatch.setenv("FORGE_DONNEES", str(tmp_path / "donnees"))
    monkeypatch.setenv("FORGE_AGENTS", str(tmp_path / "agents"))
    monkeypatch.delenv("FORGE_RACINE", raising=False)
    monkeypatch.setattr(serveur, "salles", {})
    monkeypatch.setattr(depots, "RACINE_PAR_DEFAUT", tmp_path / "perso")
    monkeypatch.setattr(serveur, "RACINE_PAR_DEFAUT", tmp_path / "perso")
    (tmp_path / "perso" / "alpha" / ".git").mkdir(parents=True)
    (tmp_path / "travail" / "alpha" / ".git").mkdir(parents=True)
    return tmp_path / "donnees"


@pytest.fixture
def client():
    return TestClient(serveur.app)


def test_defauts_puis_changement_garde():
    assert reglages.lire() == reglages.DEFAUTS
    reglages.modifier({"modele": "opus", "plafond": 2.5})
    assert (reglages.lire()["modele"], reglages.lire()["plafond"], reglages.lire()["effort"]) == ("opus", 2.5, "medium")


@pytest.mark.parametrize("faux", [
    {"modele": "gpt"}, {"plan_seul": "oui"}, {"inconnu": 1}, {"effacer": "passer"}, {"plafond": True},
    {"modele": ["opus"]}, {"racine": "/dossier/qui/n/existe/pas"}, {"racine": "relatif"}, {"delai_accord_min": 0},
])
def test_valeur_invalide_refusee_sans_rien_changer(faux):
    with pytest.raises(ValueError):
        reglages.modifier({"effort": "low", **faux})
    assert reglages.lire() == reglages.DEFAUTS


def test_fichier_abime_ou_modifie_a_la_main(donnees):
    donnees.mkdir()
    (donnees / "reglages.json").write_text("{pas du json")
    assert reglages.lire() == reglages.DEFAUTS
    (donnees / "reglages.json").write_text(json.dumps({"modele": "opus", "effacer": "passer", "push": {}, "vieux": 1}))
    assert reglages.lire() == {**reglages.DEFAUTS, "modele": "opus"}


def issue(commande, agent="git", branche="fix", **choix):
    d = verifier_commande(commande, branche, agent, {**reglages.DEFAUTS, **choix})
    return d.issue if d else "passe"


def test_push_simple_peut_passer():
    for c in ("git push", "git push -u origin fix", "git push origin fix 2>&1"):
        assert issue(c) == "accord"
        assert issue(c, push="passer") == "passe"
        assert issue(c, push="refuser") == "refus"


@pytest.mark.parametrize("commande", [
    "git push origin main", "git push origin fix:main", "git push --force origin fix", "git push -f", "git push origin +fix",
    "git push --all", "git push --mirror origin", "git push origin fix && git push origin main",
])
def test_regles_absolues_malgre_les_reglages(commande):
    assert issue(commande, push="passer", pr="passer") == "refus"
    assert issue("git push", agent="codeur", push="passer") == "refus"
    assert issue("git push", branche="main", push="passer") == "refus"


@pytest.mark.parametrize("commande", [
    "git push && git reset --hard HEAD~1", "git switch main && git push", "git push --force-with-lease",
    "git push origin --delete fix", "git push origin :fix", "cd ../autre && git push", "gh pr merge 3", "gh repo delete x",
    "gh pr create --fill && gh pr merge",
])
def test_ce_qui_sort_de_l_ordinaire_demande_toujours(commande):
    assert issue(commande, push="passer", pr="passer") == "accord"


def test_la_regle_la_plus_stricte_l_emporte():
    assert issue("git push && git reset --hard", push="passer", effacer="refuser") == "refus"
    assert issue("gh pr create --fill", pr="passer") == "passe"
    assert issue("gh pr merge 3", pr="refuser") == "refus"


def test_api_reglages(client):
    r = client.put("/api/reglages", json={"alerte_usage": None, "vue": "forge"})
    assert r.status_code == 200 and r.json()["reglages"]["vue"] == "forge"
    assert client.get("/api/etat").json()["reglages"]["alerte_usage"] is None
    assert client.put("/api/reglages", json={"vue": "ailleurs"}).status_code == 422


def test_changer_de_racine_separe_les_fils(client, tmp_path):
    Journal("alpha").ajouter({"type": "demande", "texte": "perso"})
    with client.websocket_connect("/ws?depot=alpha") as ws:
        assert len(ws.receive_json()["evenements"]) == 1
    r = client.put("/api/reglages", json={"racine": str(tmp_path / "travail")})
    assert r.json()["racine"] == str((tmp_path / "travail").resolve())
    with client.websocket_connect("/ws?depot=alpha") as ws:
        assert ws.receive_json()["evenements"] == []
    client.put("/api/reglages", json={"racine": ""})
    with client.websocket_connect("/ws?depot=alpha") as ws:
        assert len(ws.receive_json()["evenements"]) == 1


def test_racine_figee_pendant_le_travail(client, tmp_path):
    class Occupee:
        travaille = True

    serveur.salles["alpha"] = Occupee()
    assert client.put("/api/reglages", json={"racine": str(tmp_path / "travail")}).status_code == 409
    assert client.put("/api/reglages", json={"effort": "low"}).status_code == 200


def test_effacer_un_fil_puis_tous(client):
    for nom in ("alpha", "groupe/beta"):
        Journal(nom).ajouter({"type": "demande", "texte": "x"})
        Sessions().ecrire(nom, "s1")
    d = client.get("/api/donnees").json()
    assert {f["cle"]: f["demandes"] for f in d["fils"]} == {"alpha": 1, "groupe/beta": 1} and d["octets"] > 0
    d = client.delete("/api/donnees", params={"cle": "groupe/beta"}).json()
    assert [f["cle"] for f in d["fils"]] == ["alpha"]
    assert Sessions().lire("groupe/beta") is None and Sessions().lire("alpha") == "s1"
    assert client.delete("/api/donnees", params={"cle": "../../x"}).status_code == 404
    reglages.modifier({"modele": "opus"})
    assert client.delete("/api/donnees").json()["fils"] == []
    assert reglages.lire()["modele"] == "opus"  # les paramètres restent


def test_websocket_refuse_un_autre_site(client):
    with client.websocket_connect("/ws?depot=alpha", headers={"origin": "http://testserver"}) as ws:
        assert ws.receive_json()["type"] == "historique"
    for origine in ("https://exemple.com", "http://localhost:3000", "null"):
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect("/ws?depot=alpha", headers={"origin": origine}) as ws:
                ws.receive_json()
