"""HTML for the sign-in steps and the team spaces. Every name is escaped."""

from html import escape

FONTS = (
    "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;"
    "12..96,500;12..96,600&family=JetBrains+Mono:wght@400&display=swap"
)
FAVICON = (
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E"
    "%3Crect x='1' y='1' width='8' height='8' rx='2' fill='%23eef0f5'/%3E"
    "%3Crect x='11' y='1' width='8' height='8' rx='2' fill='%23eef0f5'/%3E"
    "%3Crect x='1' y='11' width='8' height='8' rx='2' fill='%23eef0f5'/%3E"
    "%3Crect x='11' y='11' width='8' height='8' rx='2' fill='%23f2b33d'/%3E%3C/svg%3E"
)
MARK = (
    '<svg class="mark" viewBox="0 0 20 20" aria-hidden="true">'
    '<rect x="1" y="1" width="8" height="8" rx="2"/><rect x="11" y="1" width="8" height="8" rx="2"/>'
    '<rect x="1" y="11" width="8" height="8" rx="2"/><rect class="lit" x="11" y="11" width="8" height="8" rx="2"/></svg>'
)
TEAMS = {
    "developer": {
        "title": "Developer space",
        "who": "developers",
        "soon": "Code, builds and technical notes for {project} will live here, for the developers only.",
        "missing": ("The code assistant isn’t built yet. In <code>developer/app</code>, run "
                    "<code>npm install</code> once, then <code>npm run build</code>, and reload this page."),
    },
    "product": {
        "title": "Product space",
        "who": "product team",
        "soon": "Player reviews, numbers and plans for {project} will live here, for the product team only.",
        "missing": ("The product dashboard isn’t built yet. In <code>business/dashboard</code>, run "
                    "<code>npm install</code> once, then <code>npm run build</code>, and reload this page."),
    },
}


def _shell(title, main, bar_extra="", page_class="gate-page", bar_class="bar"):
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>{escape(title)} · GameStudio</title>
  <meta name="theme-color" content="#0b0d14">
  <link rel="icon" href="{FAVICON}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="{FONTS}">
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/gate.css">
</head>
<body class="{page_class}">
  <div class="backdrop" aria-hidden="true"><img src="/assets/neon-waves.webp" alt="" width="1672" height="941"></div>

  <header class="{bar_class}">
    <div class="brand">{MARK}<span>GameStudio</span></div>{bar_extra}
  </header>

{main}
</body>
</html>
"""


def _error(message):
    return f'\n        <p class="gate-error" role="alert">{escape(message)}</p>' if message else ""


def _password_field(label):
    return f"""<label class="field">
          <span>{label}</span>
          <input type="password" name="password" autocomplete="current-password" required autofocus>
        </label>"""


def step_one(message=None):
    return _shell("Projects", f"""  <main class="gate">
    <div class="gate-card">
      <form method="post" action="/projects/enter">
        <p class="gate-step">Step 1 of 2</p>
        <h1>Projects</h1>
        <p class="gate-lead">Enter your project password. Your project’s developers and product team share it.</p>
        {_password_field("Project password")}{_error(message)}
        <button class="gate-go" type="submit">Continue</button>
      </form>
      <a class="gate-alt" href="/">Back to GameStudio</a>
    </div>
  </main>""")


def step_two(project, message=None):
    name = escape(project)
    return _shell(project, f"""  <main class="gate">
    <div class="gate-card">
      <form method="post" action="/projects/role">
        <p class="gate-step">Step 2 of 2</p>
        <h1>{name}</h1>
        <p class="gate-lead">Now enter your team password. The developers and the product team each have their own, and it opens your team’s space.</p>
        {_password_field("Team password")}{_error(message)}
        <button class="gate-go" type="submit">Open my team space</button>
      </form>
      <form method="post" action="/signout">
        <button class="gate-alt" type="submit">Not your project? Start again</button>
      </form>
    </div>
  </main>""")


def _who(label):
    return f"""
    <div class="ws-who">
      <span>{label}</span>
      <form method="post" action="/signout"><button class="ws-out" type="submit">Sign out</button></form>
    </div>"""


def workspace(project, role, missing=False):
    """A team space without its app: missing=True says how to build the app."""
    team = TEAMS[role]
    name = escape(project)
    bar = _who(f'{name} · {team["title"].split()[0]}')
    soon = team["missing"] if missing else escape(team["soon"].format(project=project))
    return _shell(f'{team["title"]} · {project}', f"""  <main class="ws ws-{role}">
    <p class="gate-step">{name}</p>
    <h1>{team["title"]}</h1>
    <p class="ws-lead">This is the private space for the {name} {team["who"]}. Only people with the {name} {role} password can open it.</p>
    <section class="ws-empty" aria-labelledby="ws-soon">
      <h2 id="ws-soon">Your team’s tools go here</h2>
      <p>{soon}</p>
    </section>
  </main>""", bar)


def product_dashboard(project):
    """The product team's space: the ball-game dashboard, under a slim GameStudio bar."""
    name = escape(project)
    return _shell(f"Product space · {project}", f"""  <main class="dash">
    <iframe class="dash-frame" src="/workspace/dashboard/" title="{name} product dashboard"></iframe>
  </main>""", _who(f"{name} · Product space"), page_class="gate-page dash-page", bar_class="bar dash-bar")


def developer_app(project):
    """The developers' space: the Inflate code assistant, under the same slim GameStudio bar."""
    name = escape(project)
    return _shell(f"Developer space · {project}", f"""  <main class="dash">
    <iframe class="dash-frame" src="/workspace/developer/" title="{name} code assistant"></iframe>
  </main>""", _who(f"{name} · Developer space"), page_class="gate-page dash-page", bar_class="bar dash-bar")


def not_found():
    return _shell("Not found", """  <main class="gate">
    <div class="gate-card">
      <p class="gate-step">404</p>
      <h1>This page isn’t here</h1>
      <p class="gate-lead">It may not be built yet.</p>
      <a class="gate-alt" href="/">Back to GameStudio</a>
    </div>
  </main>""")
