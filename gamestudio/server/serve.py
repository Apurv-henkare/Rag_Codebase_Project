"""Start the GameStudio site, with the two-password sign-in behind Projects.

  python gamestudio/server/serve.py              then open http://localhost:8000
  python gamestudio/server/serve.py --port 9000

Projects and passwords are managed with manage.py.
"""

import argparse
import sys
from pathlib import Path

import gate
import manage

SITE = Path(__file__).resolve().parents[1]
DASHBOARD = SITE.parent / "business" / "dashboard" / "dist"  # built with npm run build in business/dashboard


def main():
    parser = argparse.ArgumentParser(description="Start the GameStudio site.")
    parser.add_argument("--host", default="127.0.0.1", help="address to listen on (default: this computer only)")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    store = gate.Store(manage.DATA)
    try:
        server = gate.make_server(gate.App(SITE, store, log=True, dashboard=DASHBOARD), args.host, args.port)
    except OSError:
        print(f"Port {args.port} is already in use. GameStudio may already be running in another window:")
        print("stop it there with Ctrl+C, or start this one on another port, e.g. --port 9000")
        return 1
    shown = "localhost" if args.host == "127.0.0.1" else args.host
    print(f"GameStudio is running at http://{shown}:{server.server_address[1]}")
    if args.host != "127.0.0.1":
        print("Other computers can reach it. Put it behind HTTPS before real passwords are used.")
    if not (DASHBOARD / "index.html").is_file():
        print("The product dashboard isn't built yet. In business/dashboard run: npm install, then npm run build")
    if not store.names():
        print('No projects yet. Add one with: python gamestudio/server/manage.py add "Project 1"')
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    sys.exit(main())
