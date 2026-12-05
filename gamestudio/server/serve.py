"""Start the GameStudio site, with the two-password sign-in behind Projects.

  python gamestudio/server/serve.py              then open http://localhost:8000
  python gamestudio/server/serve.py --port 9000

Projects and passwords are managed with manage.py.
"""

import argparse
import sys
from pathlib import Path

import agent
import gate
import manage
import rag_worker

SITE = Path(__file__).resolve().parents[1]
REPO = SITE.parent
DASHBOARD = REPO / "business" / "dashboard" / "dist"  # built with npm run build in business/dashboard
DEVELOPER_APP = REPO / "developer" / "app" / "dist"  # built with npm run build in developer/app


def main():
    parser = argparse.ArgumentParser(description="Start the GameStudio site.")
    parser.add_argument("--host", default="127.0.0.1", help="address to listen on (default: this computer only)")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    store = gate.Store(manage.DATA)
    try:
        ask = agent.Agent.for_repo(REPO)
        worker = rag_worker.RagWorker.for_repo(REPO)
        app = gate.App(SITE, store, log=True, dashboard=DASHBOARD, agent=ask, developer_app=DEVELOPER_APP, worker=worker)
        server = gate.make_server(app, args.host, args.port)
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
    status = ask.status()
    if status["agent"]:
        print(f"Ask the data: the Gemini agent answers questions ({status['model']})")
    elif ask.command is None:
        print("Ask the data: search-only. Install Node.js to turn on the Gemini agent")
    else:
        print("Ask the data: search-only. Add GEMINI_API_KEY to the .env file at the repo root to turn on the Gemini agent")
    if not (DEVELOPER_APP / "index.html").is_file():
        print("The developer code assistant isn't built yet. In developer/app run: npm install, then npm run build")
    if worker.command is None:
        print("Code assistant: developer/worker.py is missing")
    else:
        print(f"Code assistant: the RAG starts on the first developer visit, with {worker.command[0]}")
    if not store.names():
        print('No projects yet. Add one with: python gamestudio/server/manage.py add "Project 1"')
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        worker.stop()


if __name__ == "__main__":
    sys.exit(main())
