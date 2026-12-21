import subprocess

from forge.depots import racine, racine_par_defaut, trouver_depots


def creer_depot(chemin, message="Premier"):
    chemin.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", "-b", "main", str(chemin)], check=True)
    (chemin / "a.txt").write_text("a")
    subprocess.run(["git", "-C", str(chemin), "add", "."], check=True)
    subprocess.run(
        ["git", "-C", str(chemin), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", message],
        check=True,
    )


def test_trouve_les_depots_et_ignore_le_reste(tmp_path):
    creer_depot(tmp_path / "alpha")
    creer_depot(tmp_path / "groupe" / "beta", "Init beta")
    creer_depot(tmp_path / "node_modules" / "cache")
    (tmp_path / "pas-un-depot").mkdir()

    depots = {d.id: d for d in trouver_depots(tmp_path)}

    assert set(depots) == {"alpha", "groupe/beta"}
    assert depots["groupe/beta"].dernier_commit == "Init beta"
    assert depots["alpha"].branche == "main"
    assert depots["alpha"].modifs == 0


def test_compte_les_modifications(tmp_path):
    creer_depot(tmp_path / "alpha")
    (tmp_path / "alpha" / "nouveau.txt").write_text("x")
    (tmp_path / "alpha" / "a.txt").write_text("b")

    assert trouver_depots(tmp_path)[0].modifs == 2


def test_racine_par_defaut_est_le_dossier_du_clone(tmp_path, monkeypatch):
    creer_depot(tmp_path / "forge")
    arbre = tmp_path / "forge" / ".claude" / "worktrees" / "essai"
    subprocess.run(["git", "-C", str(tmp_path / "forge"), "worktree", "add", "-q", str(arbre)], check=True)

    assert racine_par_defaut(tmp_path / "forge") == tmp_path
    assert racine_par_defaut(arbre).resolve() == tmp_path.resolve()

    monkeypatch.setenv("FORGE_RACINE", "")
    assert racine() == racine_par_defaut()
    monkeypatch.setenv("FORGE_RACINE", str(tmp_path))
    assert racine() == tmp_path
