"""Forge : atelier local d'agents pour les dépôts git."""

import argparse
import socket
import sys
import threading
import webbrowser

__version__ = "0.4.0"


def port_occupe(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", port)) == 0


def main() -> None:
    parser = argparse.ArgumentParser(prog="forge", description="Atelier local d'agents pour tes dépôts git.")
    parser.add_argument("--port", type=int, default=8680)
    parser.add_argument("--sans-navigateur", action="store_true", help="ne pas ouvrir le navigateur")
    parser.add_argument("--version", action="version", version=f"Forge {__version__}")
    args = parser.parse_args()

    import uvicorn

    adresse = f"http://127.0.0.1:{args.port}"
    if port_occupe(args.port):  # sinon le navigateur s'ouvrirait sur l'ancien Forge, avec ses anciens réglages
        sys.exit(
            f"Le port {args.port} est déjà pris, sans doute par un Forge encore ouvert.\n"
            f"Arrête-le (Ctrl+C dans son terminal) puis relance, ou choisis un autre port : "
            f"uv run forge --port {args.port + 1}"
        )

    from forge.depots import racine

    print(f"Forge {__version__} : {adresse}")
    print(f"Dépôts cherchés dans : {racine()}")
    if not args.sans_navigateur:
        threading.Timer(1.0, webbrowser.open, [adresse]).start()
    uvicorn.run("forge.serveur:app", host="127.0.0.1", port=args.port, log_level="warning")
