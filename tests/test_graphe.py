import subprocess

import pytest

from forge.depots import _refs, calculer_voies, detail_commit, historique_git


def c(h, *parents):
    return {"hash": h, "parents": list(parents)}


def test_ligne_droite():
    commits = [c("c", "b"), c("b", "a"), c("a")]
    calculer_voies(commits)
    assert [x["voie"] for x in commits] == [0, 0, 0]
    assert commits[0]["haut"] == [] and commits[0]["bas"] == [[0, 0]]
    assert commits[2]["bas"] == []


def test_branche_puis_fusion():
    # m fusionne b (voie 1) dans a ; b et a partent de o.
    commits = [c("m", "a", "b"), c("b", "o"), c("a", "o"), c("o")]
    calculer_voies(commits)
    m, b, a, o = commits
    assert m["voie"] == 0 and m["bas"] == [[0, 0], [0, 1]]
    assert b["voie"] == 1 and b["haut"] == [[0, 0], [1, 1]] and b["bas"] == [[1, 1], [0, 0]]
    # o est déjà attendu en voie 1 : a y rejoint par une courbe, la voie 0 s'arrête
    assert a["voie"] == 0 and a["bas"] == [[0, 1]]
    assert o["voie"] == 1 and o["haut"] == [[1, 1]] and o["bas"] == []


def test_deux_tetes_independantes():
    commits = [c("x", "o"), c("y", "o"), c("o")]
    calculer_voies(commits)
    assert [k["voie"] for k in commits] == [0, 1, 0]
    assert commits[1]["bas"] == [[1, 0]]  # y rejoint la voie où o est attendu
    assert commits[2]["haut"] == [[0, 0]]


def test_etiquettes():
    refs = _refs("HEAD -> main, origin/main, tag: v1.0, feature, refs/forge/points/abc, origin/HEAD")
    assert refs == [
        {"nom": "main", "genre": "tete"},
        {"nom": "origin/main", "genre": "distante"},
        {"nom": "v1.0", "genre": "etiquette"},
        {"nom": "feature", "genre": "locale"},
    ]


@pytest.fixture
def depot(tmp_path):
    def git(*args):
        return subprocess.run(["git", "-C", str(tmp_path), "-c", "user.name=t", "-c", "user.email=t@t", *args],
                              capture_output=True, text=True, check=True).stdout
    git("init", "-q", "-b", "main")
    (tmp_path / "a.txt").write_text("a\n")
    git("add", ".")
    git("commit", "-qm", "[Base] premier")
    git("switch", "-qc", "fonction")
    (tmp_path / "b.txt").write_text("b\n")
    git("add", ".")
    git("commit", "-qm", "feat: deuxième")
    git("switch", "-q", "main")
    git("merge", "-q", "--no-ff", "fonction", "-m", "Fusion")
    git("tag", "v1")
    git("update-ref", "refs/forge/points/abc", "HEAD")
    return tmp_path


def test_historique_d_un_vrai_depot(depot):
    h = historique_git(depot)
    assert [x["sujet"] for x in h["commits"]] == ["Fusion", "feat: deuxième", "[Base] premier"]
    assert h["branche"] == "main" and h["complet"]
    fusion = h["commits"][0]
    assert {r["nom"] for r in fusion["refs"]} == {"main", "v1"}
    assert len(fusion["parents"]) == 2
    assert historique_git(depot, tout=False)["commits"][0]["sujet"] == "Fusion"
    d = detail_commit(depot, h["commits"][1]["court"])
    assert d["message"] == "feat: deuxième" and d["fichiers"] == [{"chemin": "b.txt", "ajouts": 1, "suppressions": 0}]
    with pytest.raises(ValueError):
        detail_commit(depot, "--all")
