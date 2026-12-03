# Projects sandbox: two-password team sign-in

Status: approved by the user on 2026-12-03 ("you understood it correctly, go on").

## Intent

The Projects box on the GameStudio landing page leads to each project's private team space. A project has two teams of its own: Project 1 has Developer 1 and Product 1, Project 2 has Developer 2 and Product 2, and so on. Neither team may see the other's space, and no team may see another project.

## The flow

1. Projects → **project password**. Both teams of a project share it. It decides which project someone is in.
2. → **team password**. The project's developers have one and its product team another. It decides which side they see.
3. → that project's Developer space or Product space.

So each project has three passwords: shared, developer, product. A team password only works inside its own project.

## Approaches considered

- **Password check in the page (demo gate):** quick and works by double-click, but anyone can read the passwords and the data in the page source. Rejected: it does not separate the teams.
- **Small server (chosen):** a Python program checks both passwords and only sends a project's space to someone signed into that project with that role. The site is started with one command.

## Decisions

- Python standard library only, no new dependencies. Bound to 127.0.0.1:8000 by default.
- Passwords are stored only on the server, salted and hashed (PBKDF2-SHA256), in `gamestudio/server/data/projects.json`, which git ignores. Projects and passwords are managed with `manage.py`.
- Each step is just a password box: there is no project list, so a team never learns which other projects exist. The project is found from the password itself, so shared passwords must differ between projects, and a project's three passwords must differ from each other.
- A wrong password says only "That password didn't work". After 5 wrong tries the person waits a minute.
- Sign-in lasts until the browser closes (session cookie, HttpOnly, SameSite=Strict) or Sign out; the server also forgets a session after 12 hours. The session token changes at each step.
- The workspace address is the same for everyone (`/workspace`); the session decides what it shows, so there is no address to guess.
- The server serves only the landing page's own files (an allowlist). Server code, tests and data are never served.
- First version: each workspace is a placeholder page ("Project 1 · Developer space") so the gate works end to end. Real tools come later. `business/` is not used or touched.
- Opened by double-click, the landing page still works; its Projects link shows a short note explaining how to start the server.

## Not in scope

The Investors page, real workspace tools, accounts for individual people, HTTPS (needed before this runs anywhere but on one computer).

## Revision 2 (2026-12-03, user request)

- The correct product team password now opens the ball-game dashboard from `business/dashboard` (its `npm run build` output in `dist/`, which git ignores). It fills the page in a frame under a slim GameStudio bar that shows "Project · Product space" and Sign out.
- The server serves the dashboard's files at `/workspace/dashboard/`, only to sessions signed in as a product team. Everyone else is redirected (step 1, step 2, or the Developer space). Only files inside the build folder are served.
- Every project's product team sees this same dashboard for now, because it is the only one. Nothing in `business/` is changed; only its build output is used.
- The server now claims its port exclusively on Windows. A second start on a busy port says so, instead of silently sharing the port with an older copy.
