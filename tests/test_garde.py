import pytest

from forge.garde import verifier_commande


@pytest.mark.parametrize("commande", [
    "git push",
    "git push origin ma-branche",
    "git -C x push --force",
    "npm test && git push",
    "git reset --hard HEAD~1",
    "git clean -fd",
    "rm -rf ~",
])
def test_toujours_refuse(commande):
    assert verifier_commande(commande, "ma-branche")


@pytest.mark.parametrize("commande", [
    "git commit -m 'x'",
    "git merge autre",
    "git add . && git commit -m x",
])
def test_pas_d_ecriture_sur_main(commande):
    assert "branche" in verifier_commande(commande, "main")
    assert verifier_commande(commande, "ma-branche") is None


@pytest.mark.parametrize("commande", [
    "git switch -c correctif && git commit -m x",
    "git status",
    "git diff main",
    "uv run pytest",
    "rm -rf build",
    "git log --oneline",
])
def test_permis_sur_main(commande):
    assert verifier_commande(commande, "main") is None
