"""Manage GameStudio projects and their three passwords.

  python gamestudio/server/manage.py list
  python gamestudio/server/manage.py add "Project 3"      (asks for the three passwords)
  python gamestudio/server/manage.py remove "Project 3"
  python gamestudio/server/manage.py demo                 (Project 1 and 2 with new random passwords)

Each project has a project password, shared by its developers and its product
team, plus one team password for the developers and one for the product team.
Every password must be different. A running server picks up changes at once.
"""

import argparse
import getpass
import secrets
import sys
from pathlib import Path

import gate

DATA = Path(__file__).resolve().parent / "data" / "projects.json"


def new_password():
    return secrets.token_urlsafe(9)


def add_demo(store):
    """Add Project 1 and Project 2 with new random passwords, and return them."""
    made = {}
    for name in ("Project 1", "Project 2"):
        pw = {"shared": new_password(), "developer": new_password(), "product": new_password()}
        store.add(name, pw["shared"], pw["developer"], pw["product"])
        made[name] = pw
    return made


def ask(label):
    while True:
        first = getpass.getpass(f"{label}: ")
        if first == getpass.getpass(f"{label} again: "):
            return first
        print("Those didn’t match. Try again.")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Manage GameStudio projects and their passwords.")
    parser.add_argument("--data", type=Path, default=DATA, help=argparse.SUPPRESS)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("list", help="show the projects")
    sub.add_parser("add", help="add a project and set its three passwords").add_argument("name")
    sub.add_parser("remove", help="remove a project; its teams are signed out").add_argument("name")
    sub.add_parser("demo", help="add Project 1 and Project 2 with new random passwords")
    args = parser.parse_args(argv)
    store = gate.Store(args.data)

    try:
        if args.command == "list":
            names = store.names()
            print("\n".join(names) if names else "No projects yet.")
        elif args.command == "add":
            least = gate.MIN_LENGTH if gate.STRICT_PASSWORDS else 1
            print(f"Setting the passwords for {args.name}. Each needs at least {least} character(s).")
            shared = ask("Project password (shared by both teams)")
            developer = ask("Developer team password")
            product = ask("Product team password")
            store.add(args.name, shared, developer, product)
            print(f"Added {args.name}.")
        elif args.command == "remove":
            if not store.remove(args.name):
                print(f"There is no project called {args.name}.")
                return 1
            print(f"Removed {args.name}.")
        elif args.command == "demo":
            for name, pw in add_demo(store).items():
                print(f"\n{name}")
                print(f"  Project password (both teams): {pw['shared']}")
                print(f"  Developer team password:       {pw['developer']}")
                print(f"  Product team password:         {pw['product']}")
            print("\nThese are shown only once. Remove the demo projects before real use.")
    except ValueError as problem:
        print(problem)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
