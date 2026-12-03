"""GameStudio team sign-in: two passwords lead to one project's team space.

Step 1, the project password, is shared by a project's developers and its
product team, and decides which project someone is in. Step 2, the team
password, is the developers' or the product team's own, and decides which
side of that project they see. Passwords are stored only here, salted and
hashed, and the pages behind them are only sent to a signed-in session.
"""

import base64
import binascii
import hashlib
import hmac
import json
import os
import re
import secrets
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import pages

ITERATIONS = 240_000
MIN_LENGTH = 8
ROLES = ("developer", "product")
COOKIE = "gs_session"
SESSION_HOURS = 12
MAX_TRIES = 5
WAIT_SECONDS = 60
MAX_FORM_BYTES = 4096

# The landing page's own files: the only things served as plain files.
PUBLIC = {"index.html", "styles.css", "covers.js", "main.js", "gate.css", "assets"}
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".json": "application/json",
    ".woff2": "font/woff2",
}
MESSAGES = {
    "wrong": "That password didn’t work",
    "wait": "Too many tries. Wait a minute, then try again",
}
PAGE_POLICY = (
    "default-src 'none'; style-src 'self' https://fonts.googleapis.com; "
    "font-src https://fonts.gstatic.com; img-src 'self' data:; "
    "frame-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
)


# ---------- passwords ----------

def _b64(raw):
    return base64.b64encode(raw).decode("ascii")


def hash_password(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, ITERATIONS)
    return f"pbkdf2_sha256${ITERATIONS}${_b64(salt)}${_b64(digest)}"


def check_password(password, stored):
    try:
        scheme, rounds, salt, digest = stored.split("$")
        rounds = int(rounds)
        salt = base64.b64decode(salt, validate=True)
        digest = base64.b64decode(digest, validate=True)
    except (ValueError, binascii.Error):
        return False
    if scheme != "pbkdf2_sha256" or rounds <= 0 or not digest:
        return False
    given = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, rounds)
    return hmac.compare_digest(given, digest)


# ---------- projects ----------

class Store:
    """Projects and their hashed passwords, kept in one JSON file.

    The file is read again whenever it changes, so projects added or removed
    with manage.py take effect without restarting the server.
    """

    def __init__(self, path):
        self.path = Path(path)
        self.lock = threading.RLock()
        self.projects = []
        self._stamp = None
        self._refresh()

    def _refresh(self):
        with self.lock:
            stamp = self.path.stat().st_mtime_ns if self.path.exists() else None
            if stamp != self._stamp:
                self.projects = json.loads(self.path.read_text("utf-8"))["projects"] if stamp else []
                self._stamp = stamp

    def _save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"projects": self.projects}, indent=2), "utf-8")
        os.replace(tmp, self.path)
        self._stamp = self.path.stat().st_mtime_ns

    def names(self):
        self._refresh()
        return [p["name"] for p in self.projects]

    def get(self, project_id):
        self._refresh()
        return next((p for p in self.projects if p["id"] == project_id), None)

    def find_project(self, password):
        """The project whose shared password this is, or None."""
        self._refresh()
        if not password:
            return None
        return next((p for p in self.projects if check_password(password, p["password"])), None)

    def find_role(self, project_id, password):
        """'developer' or 'product' if this is one of that project's team passwords."""
        project = self.get(project_id)
        if not project or not password:
            return None
        return next((r for r in ROLES if check_password(password, project["roles"][r])), None)

    def add(self, name, shared, developer, product):
        with self.lock:
            self._refresh()
            name = " ".join(name.split())
            if not name:
                raise ValueError("Give the project a name.")
            if name.casefold() in (n.casefold() for n in self.names()):
                raise ValueError(f"There is already a project called {name}.")
            new = [shared, developer, product]
            if any(len(pw) < MIN_LENGTH for pw in new):
                raise ValueError(f"Each password needs at least {MIN_LENGTH} characters.")
            if len(set(new)) < 3:
                raise ValueError("The three passwords must all be different.")
            for project in self.projects:
                for stored in [project["password"], *project["roles"].values()]:
                    if any(check_password(pw, stored) for pw in new):
                        raise ValueError("One of these passwords is already in use. Every password must be different.")
            project = {
                "id": self._new_id(name),
                "name": name,
                "password": hash_password(shared),
                "roles": {"developer": hash_password(developer), "product": hash_password(product)},
            }
            self.projects.append(project)
            self._save()
            return project

    def remove(self, name):
        with self.lock:
            self._refresh()
            keep = [p for p in self.projects if p["name"].casefold() != " ".join(name.split()).casefold()]
            if len(keep) == len(self.projects):
                return False
            self.projects = keep
            self._save()
            return True

    def _new_id(self, name):
        base = re.sub(r"[^a-z0-9]+", "-", name.casefold()).strip("-") or "project"
        taken = {p["id"] for p in self.projects}
        candidate, n = base, 2
        while candidate in taken:
            candidate, n = f"{base}-{n}", n + 1
        return candidate


# ---------- sessions and wrong tries ----------

class Sessions:
    def __init__(self, now=time.time, hours=SESSION_HOURS):
        self.now = now
        self.ttl = hours * 3600
        self.items = {}
        self.lock = threading.Lock()

    def create(self, project, role=None):
        token = secrets.token_urlsafe(32)
        with self.lock:
            now = self.now()
            for old in [t for t, s in self.items.items() if now - s["started"] > self.ttl]:
                del self.items[old]
            self.items[token] = {"project": project, "role": role, "started": now}
        return token

    def get(self, token):
        if not token:
            return None
        with self.lock:
            session = self.items.get(token)
            if session and self.now() - session["started"] > self.ttl:
                del self.items[token]
                session = None
            return dict(session) if session else None

    def drop(self, token):
        with self.lock:
            self.items.pop(token, None)


class Limiter:
    """After MAX_TRIES wrong passwords, a client waits WAIT_SECONDS."""

    def __init__(self, now=time.time, tries=MAX_TRIES, wait=WAIT_SECONDS):
        self.now, self.tries, self.wait = now, tries, wait
        self.fails, self.until = {}, {}
        self.lock = threading.Lock()

    def locked(self, key):
        with self.lock:
            until = self.until.get(key)
            if until is None:
                return False
            if self.now() < until:
                return True
            del self.until[key]
            return False

    def fail(self, key):
        with self.lock:
            count = self.fails.get(key, 0) + 1
            if count >= self.tries:
                self.until[key] = self.now() + self.wait
                count = 0
            self.fails[key] = count

    def clear(self, key):
        with self.lock:
            self.fails.pop(key, None)


# ---------- the website ----------

def safe_file(root, parts):
    """The file at root/parts, or None if any part could step outside root or it is not a file we serve."""
    for part in parts:
        if part in ("", ".", "..") or part.startswith(".") or any(c in part for c in "\\:\x00"):
            return None
    root = Path(root).resolve()
    try:
        file = root.joinpath(*parts).resolve(strict=True)
    except OSError:
        return None
    if root not in file.parents or not file.is_file() or file.suffix.lower() not in TYPES:
        return None
    return file


class App:
    """site: the landing page folder. dashboard: the built product dashboard (a folder with index.html), or None."""

    def __init__(self, site, store, now=time.time, log=False, dashboard=None):
        self.site = Path(site).resolve()
        self.dashboard = Path(dashboard) if dashboard else None
        self.store = store
        self.sessions = Sessions(now=now)
        self.limiter = Limiter(now=now)
        self.log = log


class Handler(BaseHTTPRequestHandler):
    app = None
    server_version = "GameStudio"
    sys_version = ""

    def log_message(self, fmt, *args):
        if self.app.log:
            super().log_message(fmt, *args)

    # ----- routes -----
    def do_GET(self):
        parts = urlsplit(self.path)
        message = MESSAGES.get(parse_qs(parts.query).get("e", [""])[0])
        if parts.path == "/projects.html":
            return self.step_one(message)
        if parts.path == "/projects/role":
            return self.step_two(message)
        if parts.path == "/workspace":
            return self.workspace()
        if parts.path == "/workspace/dashboard":
            return self.redirect("/workspace/dashboard/")
        if parts.path.startswith("/workspace/dashboard/"):
            return self.dashboard_file(parts.path[len("/workspace/dashboard/"):])
        return self.static(parts.path)

    def do_POST(self):
        route = {
            "/projects/enter": self.enter,
            "/projects/role": self.choose_team,
            "/signout": self.sign_out,
        }.get(urlsplit(self.path).path)
        if route is None:
            return self.not_found()
        form = self.read_form()
        if form is not None:
            route(form.get("password", [""])[0])

    def step_one(self, message):
        _, session = self.current()
        if session:
            return self.redirect("/workspace" if session["role"] else "/projects/role")
        self.page(pages.step_one(message))

    def enter(self, password):
        client = self.client_address[0]
        if self.app.limiter.locked(client):
            return self.redirect("/projects.html?e=wait")
        project = self.app.store.find_project(password)
        if not project:
            self.app.limiter.fail(client)
            return self.redirect("/projects.html?e=wrong")
        old, _ = self.current()
        self.app.sessions.drop(old)
        self.redirect("/projects/role", token=self.app.sessions.create(project["id"]))

    def step_two(self, message):
        _, session = self.current()
        if not session:
            return self.redirect("/projects.html")
        if session["role"]:
            return self.redirect("/workspace")
        self.page(pages.step_two(self.app.store.get(session["project"])["name"], message))

    def choose_team(self, password):
        token, session = self.current()
        if not session:
            return self.redirect("/projects.html")
        if session["role"]:
            return self.redirect("/workspace")
        client = self.client_address[0]
        if self.app.limiter.locked(client):
            return self.redirect("/projects/role?e=wait")
        role = self.app.store.find_role(session["project"], password)
        if not role:
            self.app.limiter.fail(client)
            return self.redirect("/projects/role?e=wrong")
        self.app.limiter.clear(client)
        self.app.sessions.drop(token)
        self.redirect("/workspace", token=self.app.sessions.create(session["project"], role))

    def workspace(self):
        _, session = self.current()
        if not session:
            return self.redirect("/projects.html")
        if not session["role"]:
            return self.redirect("/projects/role")
        name = self.app.store.get(session["project"])["name"]
        if session["role"] == "product" and self.dashboard_built():
            return self.page(pages.product_dashboard(name))
        self.page(pages.workspace(name, session["role"], dashboard_missing=session["role"] == "product"))

    def dashboard_built(self):
        return self.app.dashboard is not None and (self.app.dashboard / "index.html").is_file()

    def dashboard_file(self, rel):
        """The product dashboard's files, for product sessions only."""
        _, session = self.current()
        if not session:
            return self.redirect("/projects.html")
        if not session["role"]:
            return self.redirect("/projects/role")
        if session["role"] != "product":
            return self.redirect("/workspace")
        try:
            rel = unquote(rel, errors="strict")
        except UnicodeDecodeError:
            return self.not_found()
        file = safe_file(self.app.dashboard, rel.split("/") if rel else ["index.html"]) if self.dashboard_built() else None
        if not file:
            return self.not_found()
        self.send_file(file, cache="no-store", frames="SAMEORIGIN")

    def sign_out(self, _password):
        token, _ = self.current()
        self.app.sessions.drop(token)
        self.redirect("/projects.html", token="")

    def static(self, path):
        try:
            rel = unquote(path, errors="strict")
        except UnicodeDecodeError:
            return self.not_found()
        if rel == "/":
            rel = "/index.html"
        parts = rel.split("/")[1:]
        file = safe_file(self.app.site, parts) if parts and parts[0] in PUBLIC else None
        if not file:
            return self.not_found()
        self.send_file(file, cache="no-cache")

    def send_file(self, file, cache, frames="DENY"):
        body = file.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", TYPES[file.suffix.lower()])
        self.send_header("Cache-Control", cache)
        if frames == "SAMEORIGIN":
            self.send_header("Content-Security-Policy", "frame-ancestors 'self'")
        self.finish_headers(body, frames)

    # ----- helpers -----
    def current(self):
        """(token, session) from the cookie; session is None when not signed in."""
        token = None
        for item in self.headers.get("Cookie", "").split(";"):
            key, _, value = item.strip().partition("=")
            if key == COOKIE:
                token = value
        session = self.app.sessions.get(token)
        if session and not self.app.store.get(session["project"]):
            self.app.sessions.drop(token)  # the project was removed
            session = None
        return token, session

    def read_form(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        if length < 0 or length > MAX_FORM_BYTES:
            # Read what was sent (up to 1 MB) before refusing, so the reply is not
            # lost to a reset connection; anything bigger is cut off.
            left = min(length, 1 << 20)
            while left > 0:
                chunk = self.rfile.read(min(left, 65536))
                if not chunk:
                    break
                left -= len(chunk)
            self.close_connection = True
            self.send_response(413 if length > 0 else 400)
            self.finish_headers(b"")
            return None
        return parse_qs(self.rfile.read(length).decode("utf-8", "replace"))

    def page(self, html, status=200):
        body = html.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", PAGE_POLICY)
        self.finish_headers(body)

    def redirect(self, location, token=None):
        self.send_response(303)
        self.send_header("Location", location)
        self.send_header("Cache-Control", "no-store")
        if token:
            self.send_header("Set-Cookie", f"{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict")
        elif token == "":
            self.send_header("Set-Cookie", f"{COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict")
        self.finish_headers(b"")

    def not_found(self):
        self.page(pages.not_found(), status=404)

    def finish_headers(self, body, frames="DENY"):
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", frames)
        self.send_header("Referrer-Policy", "same-origin")
        self.end_headers()
        self.wfile.write(body)


class Server(ThreadingHTTPServer):
    # On Windows, address reuse lets a second server share a busy port without any error, and
    # requests then reach whichever one Windows picks. Ask for the port exclusively instead.
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def make_server(app, host="127.0.0.1", port=8000):
    """Raises OSError if the port is already in use."""
    handler = type("SiteHandler", (Handler,), {"app": app})
    return Server((host, port), handler)
