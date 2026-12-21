"""Forge : atelier local d'agents pour les dépôts git."""

import argparse
import threading
import webbrowser

__version__ = "0.4.0"


def main() -> None:
    parser = argparse.ArgumentParser(prog="forge", description="Atelier local d'agents pour tes dépôts git.")
    parser.add_argument("--port", type=int, default=8680)
    parser.add_argument("--sans-navigateur", action="store_true", help="ne pas ouvrir le navigateur")
    parser.add_argument("--version", action="version", version=f"Forge {__version__}")
    args = parser.parse_args()

    import uvicorn

    adresse = f"http://127.0.0.1:{args.port}"
    print(f"Forge {__version__} : {adresse}")
    if not args.sans_navigateur:
        threading.Timer(1.0, webbrowser.open, [adresse]).start()
    uvicorn.run("forge.serveur:app", host="127.0.0.1", port=args.port, log_level="warning")
