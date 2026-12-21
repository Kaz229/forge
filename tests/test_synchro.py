import subprocess

import pytest
from fastapi.testclient import TestClient

from forge import serveur, synchro
from forge.serveur import app


def git(chemin, *args):
    return subprocess.run(
        ["git", "-C", str(chemin), "-c", "user.name=t", "-c", "user.email=t@t", *args],
        check=True, capture_output=True, text=True,
    ).stdout.strip()


def commiter(chemin, fichier, texte, message):
    (chemin / fichier).write_text(texte)
    git(chemin, "add", ".")
    git(chemin, "commit", "-qm", message)


@pytest.fixture
def trio(tmp_path):
    """Un distant nu et deux clones (a et b) sur main, avec un premier commit poussé."""
    nu = tmp_path / "distant.git"
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(nu)], check=True)
    a, b = tmp_path / "depots" / "a", tmp_path / "depots" / "b"
    a.parent.mkdir()
    subprocess.run(["git", "clone", "-q", str(nu), str(a)], check=True, capture_output=True)
    git(a, "symbolic-ref", "HEAD", "refs/heads/main")
    commiter(a, "x.txt", "un\n", "init")
    git(a, "push", "-q", "-u", "origin", "main")
    subprocess.run(["git", "clone", "-q", str(nu), str(b)], check=True)
    return nu, a, b


def test_compteurs_avance_et_retard(trio):
    _, a, b = trio
    assert synchro.etat(a) == {"branche": "main", "amont": "origin/main", "distant": True,
                               "avance": 0, "retard": 0, "fetch": False, "erreur": None}
    commiter(a, "x.txt", "deux\n", "a1")
    git(a, "push", "-q")
    commiter(b, "y.txt", "b\n", "b1")
    commiter(b, "z.txt", "b\n", "b2")
    assert (synchro.etat(b)["avance"], synchro.etat(b)["retard"]) == (2, 0)  # sans fetch : retard inconnu
    e = synchro.etat(b, fetch=True)
    assert (e["avance"], e["retard"], e["fetch"], e["erreur"]) == (2, 1, True, None)


def test_branche_sans_amont_et_tete_detachee(trio):
    _, a, _ = trio
    git(a, "checkout", "-q", "-b", "neuve")
    commiter(a, "n.txt", "n\n", "n1")
    e = synchro.etat(a)
    assert (e["branche"], e["amont"], e["avance"], e["retard"]) == ("neuve", None, 1, 0)
    git(a, "checkout", "-q", "--detach")
    e = synchro.etat(a)
    assert (e["branche"], e["amont"], e["avance"], e["retard"]) == (None, None, 0, 0)
    assert not synchro.pousser(a)["ok"] and not synchro.tirer(a)["ok"]


def test_sans_distant(tmp_path):
    seul = tmp_path / "seul"
    subprocess.run(["git", "init", "-q", "-b", "main", str(seul)], check=True)
    commiter(seul, "a.txt", "a\n", "init")
    e = synchro.etat(seul, fetch=True)
    assert (e["distant"], e["amont"], e["fetch"]) == (False, None, False)
    r = synchro.pousser(seul)
    assert not r["ok"] and "distant" in r["message"]


def test_fetch_en_echec_garde_les_compteurs(trio, tmp_path):
    _, a, _ = trio
    commiter(a, "x.txt", "deux\n", "a1")
    git(a, "remote", "set-url", "origin", str(tmp_path / "disparu.git"))
    e = synchro.etat(a, fetch=True)
    assert (e["fetch"], e["avance"]) == (False, 1)
    assert e["erreur"].startswith("Mise à jour impossible")


def test_pull_en_avance_rapide(trio):
    _, a, b = trio
    commiter(a, "x.txt", "deux\n", "a1")
    git(a, "push", "-q")
    r = synchro.tirer(b)
    assert r["ok"] and "1 commit" in r["message"]
    assert (b / "x.txt").read_text() == "deux\n"
    assert (r["etat"]["avance"], r["etat"]["retard"]) == (0, 0)
    assert synchro.tirer(b)["message"] == "Déjà à jour."


def test_pull_refuse_si_divergence(trio):
    _, a, b = trio
    commiter(a, "x.txt", "deux\n", "a1")
    git(a, "push", "-q")
    commiter(b, "y.txt", "b\n", "b1")
    avant = git(b, "rev-parse", "HEAD")
    r = synchro.tirer(b)
    assert not r["ok"] and "divergentes" in r["message"]
    assert git(b, "rev-parse", "HEAD") == avant
    assert (r["etat"]["avance"], r["etat"]["retard"]) == (1, 1)


def test_pull_refuse_si_changements_genants(trio):
    _, a, b = trio
    commiter(a, "x.txt", "deux\n", "a1")
    git(a, "push", "-q")
    (b / "x.txt").write_text("local\n")
    r = synchro.tirer(b)
    assert not r["ok"] and "non commités" in r["message"]
    assert (b / "x.txt").read_text() == "local\n"


def test_push_de_la_branche_courante_seule(trio):
    nu, a, _ = trio
    git(a, "branch", "autre")
    git(a, "tag", "v1")
    git(a, "update-ref", "refs/forge/points/42", "HEAD")
    git(a, "checkout", "-q", "-b", "fonction")
    commiter(a, "f.txt", "f\n", "f1")
    r = synchro.pousser(a)
    assert r["ok"], r["message"]
    assert (r["etat"]["amont"], r["etat"]["avance"]) == ("origin/fonction", 0)
    refs = git(nu, "for-each-ref", "--format=%(refname)").split()
    assert sorted(refs) == ["refs/heads/fonction", "refs/heads/main"]


def test_push_refuse_si_le_distant_a_avance(trio):
    _, a, b = trio
    commiter(a, "x.txt", "deux\n", "a1")
    git(a, "push", "-q")
    commiter(b, "y.txt", "b\n", "b1")
    r = synchro.pousser(b)
    assert not r["ok"] and "Pull" in r["message"]


@pytest.fixture
def client(trio, tmp_path, monkeypatch):
    monkeypatch.setenv("FORGE_RACINE", str(tmp_path / "depots"))
    monkeypatch.setenv("FORGE_AGENTS", str(tmp_path / "agents"))
    monkeypatch.setenv("FORGE_DONNEES", str(tmp_path / "donnees"))
    monkeypatch.setattr(serveur, "salles", {})
    return TestClient(app)


def test_routes_de_synchro(client, trio):
    _, a, _ = trio
    commiter(a, "x.txt", "deux\n", "a1")
    e = client.get("/api/synchro?depot=a&fetch=1").json()
    assert (e["branche"], e["amont"], e["avance"], e["fetch"]) == ("main", "origin/main", 1, True)
    r = client.post("/api/synchro/push", json={"depot": "a"}).json()
    assert r["ok"] and r["etat"]["avance"] == 0
    r = client.post("/api/synchro/pull", json={"depot": "b"}).json()
    assert r["ok"] and r["etat"]["retard"] == 0
    assert client.get("/api/synchro?depot=inconnu").status_code == 404
    assert client.post("/api/synchro/push", json={"depot": "../distant.git"}).status_code == 404


def test_push_sans_etiquettes_meme_avec_follow_tags(trio):
    nu, a, _ = trio
    git(a, "config", "push.followTags", "true")
    commiter(a, "x.txt", "deux\n", "a1")
    git(a, "tag", "-a", "v2", "-m", "annotée")  # une étiquette annotée suivrait le push avec followTags
    git(a, "update-ref", "refs/forge/points/test", "HEAD")
    r = synchro.pousser(a)
    assert r["ok"], r["message"]
    assert git(nu, "for-each-ref", "--format=%(refname)").split() == ["refs/heads/main"]


def test_push_d_une_branche_qui_suit_main_va_sur_main(trio):
    """Une branche locale créée depuis origin/main la suit : le Push l'envoie sur main (comportement git `upstream`)."""
    nu, a, _ = trio
    git(a, "checkout", "-q", "-b", "perso", "--track", "origin/main")
    commiter(a, "p.txt", "p\n", "p1")
    e = synchro.etat(a)
    assert (e["branche"], e["amont"], e["avance"]) == ("perso", "origin/main", 1)
    r = synchro.pousser(a)
    assert r["ok"] and "origin/main" in r["message"]
    assert git(nu, "rev-parse", "main") == git(a, "rev-parse", "HEAD")
    assert git(nu, "for-each-ref", "--format=%(refname)").split() == ["refs/heads/main"]


def test_route_sans_distant(client, tmp_path):
    seul = tmp_path / "depots" / "seul"
    subprocess.run(["git", "init", "-q", "-b", "main", str(seul)], check=True)
    commiter(seul, "a.txt", "a\n", "init")
    e = client.get("/api/synchro?depot=seul&fetch=1").json()
    assert (e["distant"], e["amont"], e["fetch"], e["erreur"]) == (False, None, False, None)
    r = client.post("/api/synchro/pull", json={"depot": "seul"}).json()
    assert not r["ok"] and "distant" in r["message"]
