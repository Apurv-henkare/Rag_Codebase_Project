import http.client
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.parse import urlencode

from helpers import P1, P2, SITE, Clock, gate

ODD = ("Tom & Jerry's <Game>", "odd-shared-pw", "odd-developer", "odd-product")


class Site(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.store = gate.Store(Path(cls.dir.name) / "projects.json")
        for p in (P1, P2, ODD):
            cls.store.add(*p)
        cls.clock = Clock()
        cls.dash = Path(cls.dir.name) / "dashboard"
        (cls.dash / "assets").mkdir(parents=True)
        (cls.dash / "index.html").write_text("<!doctype html><title>Ball games dashboard</title><div id=root></div>", "utf-8")
        (cls.dash / "assets" / "app.js").write_text("console.log('dashboard')", "utf-8")
        cls.app = gate.App(SITE, cls.store, now=cls.clock, dashboard=cls.dash)
        cls.server = gate.make_server(cls.app, "127.0.0.1", 0)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.dir.cleanup()

    def setUp(self):
        self.app.sessions = gate.Sessions(now=self.clock)
        self.app.limiter = gate.Limiter(now=self.clock)

    # ---------- helpers ----------
    def req(self, method, path, body=None, cookie=None, raw_path=False):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {}
        if cookie:
            headers["Cookie"] = f"gs_session={cookie}"
        if body is not None:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        conn.request(method, path, body=body, headers=headers)
        r = conn.getresponse()
        out = r.status, {k.lower(): v for k, v in r.getheaders()}, r.read().decode("utf-8", "replace")
        conn.close()
        return out

    def post(self, path, password, cookie=None):
        return self.req("POST", path, urlencode({"password": password}), cookie)

    def token(self, headers):
        c = headers.get("set-cookie", "")
        self.assertTrue(c.startswith("gs_session="), c)
        return c.split(";")[0].split("=", 1)[1]

    def sign_in(self, shared, team=None):
        status, h, _ = self.post("/projects/enter", shared)
        self.assertEqual((status, h["location"]), (303, "/projects/role"))
        token = self.token(h)
        if team is None:
            return token
        status, h, _ = self.post("/projects/role", team, token)
        self.assertEqual((status, h["location"]), (303, "/workspace"))
        return self.token(h)

    # ---------- the landing page ----------
    def test_the_landing_page_and_its_files_are_served(self):
        status, h, body = self.req("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("One studio, every kind of game", body)
        for path, kind in [("/styles.css", "text/css"), ("/covers.js", "javascript"),
                           ("/assets/neon-waves.webp", "image/webp"), ("/gate.css", "text/css")]:
            status, h, _ = self.req("GET", path)
            self.assertEqual(status, 200, path)
            self.assertIn(kind, h["content-type"], path)

    def test_server_code_tests_data_and_unknown_files_are_never_served(self):
        for path in ["/server/gate.py", "/server/data/projects.json", "/server/tests/helpers.py",
                     "/test/page.test.cjs", "/../README.md", "/%2e%2e/gamestudio/index.html",
                     "/assets/..%2f..%2fserver%2fgate.py", "/assets%5c..%5cserver%5cgate.py",
                     "/assets/%5c..%5c..%5cserver%5cgate.py", "/.git/config", "/assets/",
                     "/investors/", "/investors/../server/gate.py", "/C:/Windows/win.ini", "/assets/C:%5cWindows%5cwin.ini"]:
            status, _, body = self.req("GET", path)
            self.assertEqual(status, 404, path)
            self.assertNotIn("def ", body, path)

    def test_the_investors_page_and_its_data_are_public(self):
        status, h, body = self.req("GET", "/investors.html")
        self.assertEqual(status, 200)
        self.assertIn("See what a budget can build", body)
        for path, kind in [("/investors/investors.css", "text/css"), ("/investors/investors.js", "javascript"),
                           ("/investors/data/games.json", "application/json")]:
            status, h, _ = self.req("GET", path)
            self.assertEqual(status, 200, path)
            self.assertIn(kind, h["content-type"], path)

    # ---------- step 1 ----------
    def test_projects_asks_for_the_project_password(self):
        status, h, body = self.req("GET", "/projects.html")
        self.assertEqual(status, 200)
        self.assertIn('name="password"', body)
        self.assertIn('action="/projects/enter"', body)
        self.assertIn("Step 1 of 2", body)
        self.assertNotIn("Project 1", body, "no list of projects")
        self.assertNotIn("serve.py", body, "the server page, not the file-only note")
        self.assertEqual(h["cache-control"], "no-store")
        self.assertIn("frame-ancestors 'none'", h["content-security-policy"])

    def test_a_wrong_project_password(self):
        status, h, _ = self.post("/projects/enter", "not-a-password")
        self.assertEqual((status, h["location"]), (303, "/projects.html?e=wrong"))
        self.assertNotIn("set-cookie", h)
        _, _, body = self.req("GET", "/projects.html?e=wrong")
        self.assertIn("That password didn’t work", body)

    def test_only_known_messages_are_shown(self):
        _, _, body = self.req("GET", "/projects.html?e=%3Cscript%3Ealert(1)%3C/script%3E")
        self.assertNotIn("<script>alert", body)
        self.assertNotIn("didn’t work", body)

    def test_the_project_password_leads_to_the_team_step(self):
        status, h, _ = self.post("/projects/enter", "p1-shared-pw")
        self.assertEqual((status, h["location"]), (303, "/projects/role"))
        cookie = h["set-cookie"]
        for part in ["Path=/", "HttpOnly", "SameSite=Strict"]:
            self.assertIn(part, cookie)
        self.assertNotIn("Max-Age", cookie, "ends when the browser closes")
        status, h, body = self.req("GET", "/projects/role", cookie=self.token(h))
        self.assertEqual(status, 200)
        self.assertIn("Project 1", body)
        self.assertIn("Step 2 of 2", body)
        self.assertIn('action="/projects/role"', body)
        self.assertNotIn("Project 2", body)

    # ---------- step 2 ----------
    def test_a_team_password_from_another_project_does_not_work(self):
        token = self.sign_in("p1-shared-pw")
        for wrong in ["p2-developer", "p2-product", "p1-shared-pw", "nope"]:
            status, h, _ = self.post("/projects/role", wrong, token)
            self.assertEqual((status, h["location"]), (303, "/projects/role?e=wrong"), wrong)
            self.assertNotIn("set-cookie", h)
        status, h, _ = self.req("GET", "/workspace", cookie=token)
        self.assertEqual((status, h["location"]), (303, "/projects/role"))
        _, _, body = self.req("GET", "/projects/role?e=wrong", cookie=token)
        self.assertIn("That password didn’t work", body)

    def test_each_team_sees_only_its_own_space(self):
        cases = [("p1-shared-pw", "p1-developer", "Project 1", "Developer space", ["Product space", "Project 2"]),
                 ("p1-shared-pw", "p1-product", "Project 1", "Product space", ["Developer space", "Project 2"]),
                 ("p2-shared-pw", "p2-developer", "Project 2", "Developer space", ["Product space", "Project 1"]),
                 ("p2-shared-pw", "p2-product", "Project 2", "Product space", ["Developer space", "Project 1"])]
        for shared, team, project, space, absent in cases:
            token = self.sign_in(shared, team)
            status, h, body = self.req("GET", "/workspace", cookie=token)
            self.assertEqual(status, 200, team)
            self.assertIn(project, body, team)
            self.assertIn(space, body, team)
            for text in absent:
                self.assertNotIn(text, body, team)
            self.assertEqual(h["cache-control"], "no-store")

    def test_names_are_shown_safely(self):
        token = self.sign_in("odd-shared-pw")
        _, _, body = self.req("GET", "/projects/role", cookie=token)
        self.assertIn("Tom &amp; Jerry&#x27;s &lt;Game&gt;", body)
        self.assertNotIn("<Game>", body)

    # ---------- sessions ----------
    def test_without_signing_in_everything_leads_back_to_step_1(self):
        for method, path in [("GET", "/workspace"), ("GET", "/projects/role"), ("POST", "/projects/role")]:
            for cookie in [None, "forged-token"]:
                body = urlencode({"password": "p1-developer"}) if method == "POST" else None
                status, h, _ = self.req(method, path, body, cookie)
                self.assertEqual((status, h["location"]), (303, "/projects.html"), (method, path, cookie))

    def test_the_session_changes_at_each_step(self):
        first = self.sign_in("p1-shared-pw")
        status, h, _ = self.post("/projects/role", "p1-developer", first)
        second = self.token(h)
        self.assertNotEqual(first, second)
        status, h, _ = self.req("GET", "/projects/role", cookie=first)
        self.assertEqual((status, h["location"]), (303, "/projects.html"), "the old token is gone")

    def test_projects_takes_a_signed_in_person_to_where_they_left_off(self):
        half = self.sign_in("p1-shared-pw")
        self.assertEqual(self.req("GET", "/projects.html", cookie=half)[1]["location"], "/projects/role")
        full = self.sign_in("p1-shared-pw", "p1-product")
        self.assertEqual(self.req("GET", "/projects.html", cookie=full)[1]["location"], "/workspace")
        self.assertEqual(self.req("GET", "/projects/role", cookie=full)[1]["location"], "/workspace")

    def test_sign_out(self):
        token = self.sign_in("p1-shared-pw", "p1-developer")
        status, h, _ = self.req("POST", "/signout", "", token)
        self.assertEqual((status, h["location"]), (303, "/projects.html"))
        self.assertIn("Max-Age=0", h["set-cookie"])
        self.assertEqual(self.req("GET", "/workspace", cookie=token)[1]["location"], "/projects.html")

    def test_a_session_ends_after_12_hours(self):
        token = self.sign_in("p1-shared-pw", "p1-developer")
        self.clock.t += 12 * 3600 + 1
        self.assertEqual(self.req("GET", "/workspace", cookie=token)[1]["location"], "/projects.html")

    # ---------- abuse ----------
    def test_five_wrong_tries_then_wait_a_minute(self):
        for _ in range(3):
            self.post("/projects/enter", "guess-guess")
        token = self.sign_in("p1-shared-pw")
        self.post("/projects/role", "guess-guess", token)
        self.post("/projects/role", "guess-guess", token)  # 5th wrong try, across both steps
        status, h, _ = self.post("/projects/role", "p1-developer", token)
        self.assertEqual((status, h["location"]), (303, "/projects/role?e=wait"), "even the right password waits")
        status, h, _ = self.post("/projects/enter", "p2-shared-pw")
        self.assertEqual((status, h["location"]), (303, "/projects.html?e=wait"))
        self.assertNotIn("set-cookie", h)
        _, _, body = self.req("GET", "/projects.html?e=wait")
        self.assertIn("Wait a minute", body)
        self.clock.t += 61
        self.sign_in("p2-shared-pw", "p2-product")

    def test_an_oversized_form_is_refused(self):
        status, _, _ = self.req("POST", "/projects/enter", "password=" + "x" * 10_000)
        self.assertEqual(status, 413)

    def test_unknown_addresses(self):
        self.assertEqual(self.req("GET", "/workspace/project-2")[0], 404)
        self.assertEqual(self.req("POST", "/index.html", "")[0], 404)

    # ---------- the product dashboard ----------
    def test_the_product_space_opens_the_dashboard(self):
        token = self.sign_in("p1-shared-pw", "p1-product")
        status, h, body = self.req("GET", "/workspace", cookie=token)
        self.assertEqual(status, 200)
        self.assertIn('<iframe class="dash-frame" src="/workspace/dashboard/"', body)
        self.assertIn("Project 1 · Product space", body)
        self.assertIn('action="/signout"', body)
        self.assertIn("frame-src 'self'", h["content-security-policy"])
        status, h, body = self.req("GET", "/workspace/dashboard/", cookie=token)
        self.assertEqual(status, 200)
        self.assertIn("Ball games dashboard", body)
        self.assertEqual(h["x-frame-options"], "SAMEORIGIN")
        self.assertEqual(h["cache-control"], "no-store")
        status, h, body = self.req("GET", "/workspace/dashboard/assets/app.js", cookie=token)
        self.assertEqual(status, 200)
        self.assertIn("javascript", h["content-type"])
        self.assertEqual(self.req("GET", "/workspace/dashboard", cookie=token)[1]["location"], "/workspace/dashboard/")

    def test_only_product_sessions_get_the_dashboard(self):
        developer = self.sign_in("p1-shared-pw", "p1-developer")
        half = self.sign_in("p2-shared-pw")
        for path in ["/workspace/dashboard/", "/workspace/dashboard/assets/app.js"]:
            for cookie, where in [(None, "/projects.html"), ("forged-token", "/projects.html"),
                                  (half, "/projects/role"), (developer, "/workspace")]:
                status, h, body = self.req("GET", path, cookie=cookie)
                self.assertEqual((status, h.get("location")), (303, where), (path, where))
                self.assertNotIn("dashboard", body)
        _, _, body = self.req("GET", "/workspace", cookie=developer)
        self.assertNotIn("iframe", body)

    def test_the_dashboard_serves_nothing_outside_its_folder(self):
        token = self.sign_in("p1-shared-pw", "p1-product")
        for path in ["/workspace/dashboard/../../server/gate.py", "/workspace/dashboard/%2e%2e/projects.json",
                     "/workspace/dashboard/assets/..%2f..%2fprojects.json", "/workspace/dashboard/%5c..%5cprojects.json",
                     "/workspace/dashboard/.hidden", "/workspace/dashboard/assets/", "/workspace/dashboard/missing.js",
                     "/workspace/dashboard/C:%5cWindows%5cwin.ini"]:
            status, _, body = self.req("GET", path, cookie=token)
            self.assertEqual(status, 404, path)
            self.assertNotIn("pbkdf2", body, path)

    def test_without_a_built_dashboard_the_product_space_says_how_to_build_it(self):
        self.app.dashboard = Path(self.dir.name) / "not-built"
        try:
            token = self.sign_in("p1-shared-pw", "p1-product")
            status, _, body = self.req("GET", "/workspace", cookie=token)
            self.assertEqual(status, 200)
            self.assertIn("Product space", body)
            self.assertIn("npm run build", body)
            self.assertNotIn("iframe", body)
            self.assertEqual(self.req("GET", "/workspace/dashboard/", cookie=token)[0], 404)
        finally:
            self.app.dashboard = self.dash


if __name__ == "__main__":
    unittest.main()


class PortInUse(unittest.TestCase):
    def test_a_second_server_on_a_busy_port_fails_instead_of_sharing_it(self):
        with tempfile.TemporaryDirectory() as d:
            app = gate.App(SITE, gate.Store(Path(d) / "projects.json"))
            first = gate.make_server(app, "127.0.0.1", 0)
            try:
                with self.assertRaises(OSError):
                    gate.make_server(app, "127.0.0.1", first.server_address[1]).server_close()
            finally:
                first.server_close()
