"""Lance les tests node du moteur markdown (tests/web/*.mjs) ; ignoré si node est absent."""

import shutil
import subprocess
from pathlib import Path

import pytest

DOSSIER = Path(__file__).parent / "web"


@pytest.mark.skipif(shutil.which("node") is None, reason="node absent")
def test_markdown_node():
    fichiers = sorted(str(f) for f in DOSSIER.glob("test_*.mjs"))
    assert fichiers
    r = subprocess.run(["node", "--test", *fichiers], capture_output=True, text=True, timeout=300)
    assert r.returncode == 0, r.stdout[-6000:] + r.stderr[-2000:]
