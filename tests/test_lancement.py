import socket
import sys

import pytest

import forge


def test_port_deja_pris(monkeypatch):
    with socket.create_server(("127.0.0.1", 0)) as s:
        port = s.getsockname()[1]
        monkeypatch.setattr(sys, "argv", ["forge", "--port", str(port), "--sans-navigateur"])
        with pytest.raises(SystemExit, match="déjà pris"):
            forge.main()
