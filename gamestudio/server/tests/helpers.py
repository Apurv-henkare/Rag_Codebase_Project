"""Shared test setup: import the server modules and make hashing fast."""
import sys
from pathlib import Path

SERVER = Path(__file__).resolve().parents[1]
SITE = SERVER.parent
sys.path.insert(0, str(SERVER))

import gate  # noqa: E402

gate.ITERATIONS = 2_000  # real hashes use far more; tests only need them to work

P1 = ("Project 1", "p1-shared-pw", "p1-developer", "p1-product")
P2 = ("Project 2", "p2-shared-pw", "p2-developer", "p2-product")


class Clock:
    """A clock the tests can move forward."""

    def __init__(self):
        self.t = 1_000_000.0

    def __call__(self):
        return self.t
