import tempfile
import unittest
from pathlib import Path

from helpers import P1, P2, Clock, gate
import manage


class Passwords(unittest.TestCase):
    def test_hash_then_check(self):
        stored = gate.hash_password("amber-falcon")
        self.assertTrue(gate.check_password("amber-falcon", stored))
        self.assertFalse(gate.check_password("amber-falcom", stored))

    def test_hash_hides_the_password_and_is_salted(self):
        a, b = gate.hash_password("amber-falcon"), gate.hash_password("amber-falcon")
        self.assertNotIn("amber-falcon", a)
        self.assertNotEqual(a, b)

    def test_a_damaged_stored_value_never_matches(self):
        for bad in ["", "garbage", "pbkdf2_sha256$x$y$z", "pbkdf2_sha256$10$@@$@@"]:
            self.assertFalse(gate.check_password("anything", bad), bad)


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "projects.json"
        self.store = gate.Store(self.path)
        self.store.add(*P1)
        self.store.add(*P2)

    def tearDown(self):
        self.dir.cleanup()

    def test_the_shared_password_finds_its_project(self):
        self.assertEqual(self.store.find_project("p1-shared-pw")["name"], "Project 1")
        self.assertEqual(self.store.find_project("p2-shared-pw")["name"], "Project 2")
        for wrong in ["p1-developer", "p1-product", "", "P1-SHARED-PW"]:
            self.assertIsNone(self.store.find_project(wrong), wrong)

    def test_a_team_password_works_only_inside_its_own_project(self):
        p1 = self.store.find_project("p1-shared-pw")["id"]
        self.assertEqual(self.store.find_role(p1, "p1-developer"), "developer")
        self.assertEqual(self.store.find_role(p1, "p1-product"), "product")
        for wrong in ["p2-developer", "p2-product", "p1-shared-pw", ""]:
            self.assertIsNone(self.store.find_role(p1, wrong), wrong)
        self.assertIsNone(self.store.find_role("no-such-project", "p1-developer"))

    def test_the_saved_file_holds_no_plain_passwords_and_reloads(self):
        text = self.path.read_text("utf-8")
        for pw in P1[1:] + P2[1:]:
            self.assertNotIn(pw, text)
        again = gate.Store(self.path)
        self.assertEqual(again.names(), ["Project 1", "Project 2"])
        self.assertEqual(again.find_project("p2-shared-pw")["name"], "Project 2")

    def test_projects_get_unique_ids(self):
        self.store.add("Project-1", "p3-shared-pw", "p3-developer", "p3-product")
        ids = [p["id"] for p in self.store.projects]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(self.store.get(ids[0])["name"], "Project 1")

    def test_rules_for_a_new_project(self):
        bad = [
            ("Project 1", "p3-shared-pw", "p3-developer", "p3-product"),  # name taken
            ("project 1", "p3-shared-pw", "p3-developer", "p3-product"),  # name taken, other case
            ("   ", "p3-shared-pw", "p3-developer", "p3-product"),  # no name
            ("Project 3", "", "p3-developer", "p3-product"),  # empty password
        ]
        if gate.STRICT_PASSWORDS:  # off for the demo
            bad += [
                ("Project 3", "p1-shared-pw", "p3-developer", "p3-product"),  # used by Project 1
                ("Project 3", "p3-shared-pw", "p2-developer", "p3-product"),  # used by Project 2
                ("Project 3", "p3-shared-pw", "same-password", "same-password"),  # dev = product
                ("Project 3", "p3-shared-pw", "p3-shared-pw", "p3-product"),  # dev = shared
                ("Project 3", "short", "p3-developer", "p3-product"),  # under 8 characters
            ]
        for args in bad:
            with self.assertRaises(ValueError, msg=str(args)):
                self.store.add(*args)
        self.assertEqual(self.store.names(), ["Project 1", "Project 2"])

    def test_remove(self):
        self.assertTrue(self.store.remove("Project 1"))
        self.assertFalse(self.store.remove("Project 1"))
        self.assertEqual(gate.Store(self.path).names(), ["Project 2"])

    def test_a_missing_file_means_no_projects(self):
        self.assertEqual(gate.Store(Path(self.dir.name) / "none.json").names(), [])


class DemoProjects(unittest.TestCase):
    def test_demo_adds_two_projects_with_working_distinct_passwords(self):
        with tempfile.TemporaryDirectory() as d:
            store = gate.Store(Path(d) / "projects.json")
            made = manage.add_demo(store)
            self.assertEqual(store.names(), ["Project 1", "Project 2"])
            every = [pw for p in made.values() for pw in p.values()]
            self.assertEqual(len(every), 6)
            self.assertEqual(len(set(every)), 6)
            for name, pw in made.items():
                project = store.find_project(pw["shared"])
                self.assertEqual(project["name"], name)
                self.assertEqual(store.find_role(project["id"], pw["developer"]), "developer")
                self.assertEqual(store.find_role(project["id"], pw["product"]), "product")


class SessionTests(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.sessions = gate.Sessions(now=self.clock)

    def test_create_read_and_drop(self):
        token = self.sessions.create("project-1")
        self.assertGreaterEqual(len(token), 32)
        self.assertEqual(self.sessions.get(token), {"project": "project-1", "role": None, "started": self.clock.t})
        other = self.sessions.create("project-1", "developer")
        self.assertNotEqual(token, other)
        self.assertEqual(self.sessions.get(other)["role"], "developer")
        self.sessions.drop(token)
        self.assertIsNone(self.sessions.get(token))
        self.assertIsNone(self.sessions.get(None))
        self.assertIsNone(self.sessions.get("made-up"))

    def test_sessions_end_after_12_hours(self):
        token = self.sessions.create("project-1", "product")
        self.clock.t += 12 * 3600 - 1
        self.assertIsNotNone(self.sessions.get(token))
        self.clock.t += 2
        self.assertIsNone(self.sessions.get(token))


class LimiterTests(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.limiter = gate.Limiter(now=self.clock)

    def test_five_wrong_tries_then_wait_a_minute(self):
        for _ in range(4):
            self.limiter.fail("10.0.0.1")
            self.assertFalse(self.limiter.locked("10.0.0.1"))
        self.limiter.fail("10.0.0.1")
        self.assertTrue(self.limiter.locked("10.0.0.1"))
        self.assertFalse(self.limiter.locked("10.0.0.2"))
        self.clock.t += 59
        self.assertTrue(self.limiter.locked("10.0.0.1"))
        self.clock.t += 2
        self.assertFalse(self.limiter.locked("10.0.0.1"))
        self.limiter.fail("10.0.0.1")
        self.assertFalse(self.limiter.locked("10.0.0.1"), "the count starts over after the wait")

    def test_signing_in_clears_the_count(self):
        for _ in range(4):
            self.limiter.fail("10.0.0.1")
        self.limiter.clear("10.0.0.1")
        self.limiter.fail("10.0.0.1")
        self.assertFalse(self.limiter.locked("10.0.0.1"))


if __name__ == "__main__":
    unittest.main()
