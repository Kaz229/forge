import subprocess

import pytest

from forge.points import creer_point, oublier_points, revenir


def git(chemin, *args):
    return subprocess.run(["git", "-C", str(chemin), *args], capture_output=True, text=True, check=True).stdout


@pytest.fixture
def depot(tmp_path):
    subprocess.run(["git", "init", "-q", "-b", "main", str(tmp_path)], check=True)
    (tmp_path / ".gitignore").write_text("cache/\n")
    (tmp_path / "a.txt").write_text("v1\n")
    git(tmp_path, "add", ".")
    git(tmp_path, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init")
    return tmp_path


def test_revenir_annule_modifs_creations_et_suppressions(depot):
    (depot / "brouillon.txt").write_text("à moi\n")  # non suivi, existait avant la demande
    git(depot, "add", "a.txt")
    index_avant = git(depot, "diff", "--cached", "--name-only")
    point = creer_point(depot, "fais des choses")
    assert git(depot, "status", "--porcelain") == "?? brouillon.txt\n"  # la photo ne touche à rien

    (depot / "a.txt").write_text("v2\n")
    (depot / "nouveau.py").write_text("x\n")
    (depot / "sous").mkdir()
    (depot / "sous" / "b.txt").write_text("b\n")
    (depot / "brouillon.txt").unlink()
    (depot / "cache").mkdir()
    (depot / "cache" / "x.bin").write_text("ignoré\n")

    changes = revenir(depot, point)
    assert sorted(changes) == ["a.txt", "brouillon.txt", "nouveau.py", "sous/b.txt"]
    assert (depot / "a.txt").read_text() == "v1\n"
    assert (depot / "brouillon.txt").read_text() == "à moi\n"
    assert not (depot / "nouveau.py").exists() and not (depot / "sous" / "b.txt").exists()
    assert (depot / "cache" / "x.bin").exists()  # ignoré par git : on n'y touche pas
    assert git(depot, "diff", "--cached", "--name-only") == index_avant
    assert git(depot, "log", "--oneline").count("\n") == 1  # l'historique n'a pas bougé


def test_depot_sans_commit(tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / "a.txt").write_text("v1\n")
    point = creer_point(tmp_path)
    (tmp_path / "a.txt").write_text("v2\n")
    (tmp_path / "b.txt").write_text("b\n")
    revenir(tmp_path, point)
    assert (tmp_path / "a.txt").read_text() == "v1\n" and not (tmp_path / "b.txt").exists()


def test_refuse_un_point_inconnu(depot):
    with pytest.raises(ValueError):
        revenir(depot, "../HEAD")
    with pytest.raises(RuntimeError):
        revenir(depot, "0" * 40)
    head = git(depot, "rev-parse", "HEAD").strip()
    with pytest.raises(RuntimeError):
        revenir(depot, head)  # un vrai commit, mais pas un point de Forge


def test_oublier_points(depot):
    creer_point(depot)
    creer_point(depot)
    oublier_points(depot)
    assert git(depot, "for-each-ref", "refs/forge/") == ""
