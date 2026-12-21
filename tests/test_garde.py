import pytest

from forge.garde import branche_poussee, verifier_commande


def issue(commande, branche="ma-branche", agent="principal"):
    d = verifier_commande(commande, branche, agent)
    return d.issue if d else None


@pytest.mark.parametrize("commande", [
    "git push", "git push -u origin ma-branche", "gh pr create --fill",
    "git clone https://github.com/x/y", "git reset --hard HEAD~1", "git clean -fd", "rm -rf ~",
])
def test_refuse_aux_autres_agents(commande):
    assert issue(commande, agent="codeur") == "refus"
    assert issue(commande) == "refus"


@pytest.mark.parametrize("commande", [
    "git push -u origin ma-branche", "git push", "gh pr create --fill",
    "git push --force-with-lease", "git reset --hard HEAD~1",
])
def test_agent_git_demande_accord(commande):
    assert issue(commande, agent="git") == "accord"


def test_agent_git_clone_sans_demander():
    assert issue("git clone https://github.com/x/y ~/Documents/Perso/y", agent="git") is None


@pytest.mark.parametrize("commande,branche", [
    ("git push", "main"),
    ("git push origin HEAD", "master"),
    ("git push -u origin main", "ma-branche"),
    ("git push origin ma-branche:main", "ma-branche"),
    ("git push --force", "ma-branche"),
    ("git push -f origin x", "ma-branche"),
])
def test_jamais_sur_main_ni_force(commande, branche):
    assert issue(commande, branche, agent="git") == "refus"


def test_branche_poussee():
    assert branche_poussee("git push -u origin fix", "main") == "fix"
    assert branche_poussee("git push", "fix") == "fix"
    assert branche_poussee("git push origin a:refs/heads/b && echo ok", "x") == "b"


@pytest.mark.parametrize("commande", ["git commit -m 'x'", "git merge autre", "git add . && git commit -m x"])
def test_pas_d_ecriture_sur_main(commande):
    assert issue(commande, "main", "git") == "refus"
    assert issue(commande, "ma-branche", "git") is None


@pytest.mark.parametrize("commande", [
    "git switch -c correctif && git commit -m x", "git status", "git diff main",
    "uv run pytest", "rm -rf build", "git log --oneline",
])
def test_permis_sur_main(commande):
    assert issue(commande, "main") is None
