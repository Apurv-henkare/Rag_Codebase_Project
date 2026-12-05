// The Inflate Code Assistant: the developer space's chat page. It shows everything the old
// Streamlit page (app.py) showed; the answers themselves still come from the RAG in developer/.
import { useCallback, useEffect, useRef, useState } from "react";
import Markdown, { CodeBlock, Inline } from "./Markdown.jsx";
import { ask, getStatus, problemText, runInGame } from "./api.js";
import { LATENCY_PERCENTILE, round2, sessionStats } from "./stats.js";

const EXAMPLES = [
  "What happens when the ball hits a wall?",
  "Add a bounce sound when the ball hits a wall.",
  "What arguments does love.keypressed receive?",
];
const STATUS_EVERY = 60_000;    // the index check, at most once a minute (as in app.py)

// An empty tab that says the game is being built. null if the browser blocks it anyway;
// then the "Open the game" link under the answer is the way in.
function openWaitingTab() {
  const tab = window.open("", "_blank");
  if (!tab) return null;
  tab.opener = null;             // the game page can't reach back into this page
  tab.document.title = "Building the game…";
  tab.document.body.style.cssText = "margin:0;display:grid;place-items:center;height:100vh;background:#111;color:#ddd;font:18px system-ui,sans-serif";
  tab.document.body.textContent = "Building the game with the new code…";
  return tab;
}

export default function App() {
  const [messages, setMessages] = useState([]);
  const [latencies, setLatencies] = useState([]);
  const [apiCalls, setApiCalls] = useState(0);
  const [pending, setPending] = useState(null);       // the question being answered
  const [status, setStatus] = useState(null);
  const [draft, setDraft] = useState("");
  const end = useRef(null);

  const refreshStatus = useCallback(() => {
    getStatus().then(setStatus);
  }, []);

  useEffect(() => {
    refreshStatus();
    const timer = setInterval(refreshStatus, STATUS_EVERY);
    return () => clearInterval(timer);
  }, [refreshStatus]);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pending]);

  async function send(question) {
    question = question.trim();
    if (!question || pending) return;
    setDraft("");
    setPending(question);
    setMessages((m) => [...m, { role: "user", content: question }]);
    const reply = await ask(question);
    setApiCalls((n) => n + (reply.calls ?? reply.message?.calls ?? 0));
    if (reply.ok) {
      setMessages((m) => [...m, { role: "assistant", ...reply.message }]);
      setLatencies((l) => [...l, reply.message.seconds]);
    } else {
      setMessages((m) => [...m, { role: "error", content: problemText(reply) }]);
    }
    setPending(null);
    refreshStatus();
  }

  function update(id, change) {
    setMessages((m) => m.map((msg) => (msg.id === id ? { ...msg, ...change(msg) } : msg)));
  }

  async function run(message) {
    // Open the tab now, during the click. Browsers block a tab opened later (the build takes
    // ~15 s), so the game is loaded into this tab once it is built.
    const tab = openWaitingTab();
    // Forget the result of an older click, as app.py did.
    update(message.id, () => ({ running: true, run: undefined, fixed: undefined, fixed_run: undefined, runProblem: undefined }));
    const reply = await runInGame(message.id);
    setApiCalls((n) => n + (reply.calls ?? 0));
    if (reply.ok) {
      update(message.id, () => ({ running: false, run: reply.run, fixed: reply.fixed, fixed_run: reply.fixed_run }));
    } else {
      update(message.id, () => ({ running: false, runProblem: problemText(reply) }));
    }
    // browser mode: show the built game in the tab. No game (failed build, or "window" mode,
    // where LÖVE opens its own window): close the tab. The "Open the game" link still works too.
    const url = reply.ok ? reply.run?.play_url : null;
    if (tab && url) tab.location.href = url;
    else tab?.close();
  }

  const busy = pending !== null || messages.some((m) => m.running);

  return (
    <div className="layout">
      <Sidebar status={status} latencies={latencies} apiCalls={apiCalls}
               onClear={() => setMessages([])} clearDisabled={busy} />
      <main className="chat">
        <header className="intro">
          <h1><span aria-hidden="true">🎈 </span>Inflate Code Assistant</h1>
          <p>Ask about the <strong>Inflate game code</strong> or the <strong>engine docs</strong>.
            Every answer cites its sources, and Python checks it before you see it.</p>
        </header>

        {messages.length === 0 && !pending && (
          <section className="examples" aria-label="Example questions">
            <p><strong>Try one of these:</strong></p>
            <div className="example-row">
              {EXAMPLES.map((q) => <button key={q} type="button" onClick={() => send(q)}>{q}</button>)}
            </div>
          </section>
        )}

        <ol className="messages" aria-live="polite">
          {messages.map((m, i) => (
            <li key={m.id ?? `m${i}`} className={`message ${m.role}`}>
              <span className="avatar" aria-hidden="true">{m.role === "user" ? "🧑" : "🎈"}</span>
              <div className="bubble">
                {m.role === "user" && <Markdown text={m.content} />}
                {m.role === "error" && <p className="alert error" role="alert">{m.content}</p>}
                {m.role === "assistant" && <Answer message={m} onRun={() => run(m)} busy={busy} />}
              </div>
            </li>
          ))}
          {pending && (
            <li className="message assistant">
              <span className="avatar" aria-hidden="true">🎈</span>
              <div className="bubble"><Spinner text="Searching and checking..." /></div>
            </li>
          )}
        </ol>
        <div ref={end} />

        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          <label className="sr-only" htmlFor="question">Your question</label>
          <textarea id="question" rows={1} value={draft} placeholder="Ask about the game code or the engine docs"
                    onChange={(e) => setDraft(e.target.value)} maxLength={4000}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        send(draft);
                      }
                    }} />
          <button type="submit" disabled={!draft.trim() || pending !== null} aria-label="Send">➤</button>
        </form>
      </main>
    </div>
  );
}

function Spinner({ text }) {
  return <p className="spinner" role="status"><span className="dot" aria-hidden="true" />{text}</p>;
}

function Details({ summary, children }) {
  return <details className="expander"><summary>{summary}</summary><div className="expander-body">{children}</div></details>;
}

// Sources, real names used, exact code from disk, and the numbers for one answer (show_details in app.py).
export function Answer({ message, onRun, busy }) {
  const steps = message.agent_steps ?? [];
  const problems = message.problems ?? [];
  return (
    <>
      <Markdown text={message.content} />
      {steps.length > 0 && (
        <Details summary={`🔎 How the agent searched the code (${steps.length} steps)`}>
          <ol className="steps">{steps.map((s, i) => <li key={i}><code>{s}</code></li>)}</ol>
        </Details>
      )}
      {problems.length > 0 && (
        <Details summary="⚠️ Why it couldn't answer (failed checks)">
          <ul>{problems.map((p, i) => <li key={i}><Inline text={p} /></li>)}</ul>
        </Details>
      )}
      {message.sources.length > 0 && (
        <section className="block">
          <p><strong>Sources</strong></p>
          <ul>{message.sources.map((s, i) => <li key={i}><Inline text={s} /></li>)}</ul>
        </section>
      )}
      {message.uses.length > 0 && (
        <section className="block">
          <p><strong>Uses</strong> (real game names in the new code)</p>
          <ul>{message.uses.map((s, i) => <li key={i}><Inline text={s} /></li>)}</ul>
        </section>
      )}
      {message.snippets.length > 0 && <p className="block"><strong>What the sources say</strong> (click to open)</p>}
      {message.snippets.map((s, i) => (
        <Details key={i} summary={(s.language === "lua" ? "📄 " : "📘 ") + s.label}>
          <CodeBlock text={s.text} language={s.language} />
        </Details>
      ))}
      <p className="caption">
        {message.type} · searched: {message.search_in} · API calls: {message.calls} · {round2(message.seconds)} s
      </p>
      {message.can_run && <RunPanel message={message} onRun={onRun} busy={busy} />}
    </>
  );
}

// The Run in game button, the result of the run, and the self-repair (show_run in app.py).
function RunPanel({ message, onRun, busy }) {
  return (
    <div className="run">
      <button type="button" className="run-button" onClick={onRun} disabled={busy}>
        ▶ Run in game (a copy - your real game is not changed)
      </button>
      {message.running && (
        <Spinner text="Running the new code: the game opens in its own window (close it to come back here), or is built and opens in a new browser tab." />
      )}
      {message.runProblem && <p className="alert error" role="alert">{message.runProblem}</p>}
      {message.run && <RunResult run={message.run} />}
      {message.run && message.fixed !== undefined && (
        <section className="repair">
          <h3>🔧 Self-repair: the error was sent back to Gemini</h3>
          {message.fixed === ""
            ? <p className="alert warning">The fixed code failed the Python checks, so it was not run.</p>
            : <><Markdown text={message.fixed} />{message.fixed_run && <RunResult run={message.fixed_run} />}</>}
        </section>
      )}
    </div>
  );
}

function RunResult({ run }) {
  return (
    <div className="run-result">
      {run.changes.length > 0 && <ul>{run.changes.map((c, i) => <li key={i}><Inline text={c} /></li>)}</ul>}
      {run.status === "ok" && <p className="alert success">✅ {run.message}</p>}
      {run.status === "built" && (
        <p className="alert success">
          ✅ {run.message}{" "}
          <a href={run.play_url} target="_blank" rel="noopener noreferrer">▶ Open the game</a>
        </p>
      )}
      {run.status === "build_failed" && run.output && <CodeBlock text={run.output.slice(0, 1500)} language="text" />}
      {run.status === "crash" && (
        <>
          <p className="alert error">❌ {run.message}</p>
          <CodeBlock text={run.output.slice(0, 1500)} language="text" />
        </>
      )}
      {run.status !== "ok" && run.status !== "crash" && run.status !== "built" && <p className="alert warning">⚠️ {run.message}</p>}
    </div>
  );
}

export function Sidebar({ status, latencies, apiCalls, onClear, clearDisabled }) {
  const stats = sessionStats(latencies);
  return (
    <aside className="sidebar">
      <h2>Inflate Code Assistant</h2>
      <p>Ask how the Inflate game works, where something is, to see code, or to write new code.
        Answers cite their sources and are checked by Python.</p>
      <IndexStatus status={status} />

      <h3>This session</h3>
      <dl className="metrics">
        <Metric label="Answers" value={stats.answers} />
        <Metric label="Gemini API calls" value={apiCalls} />
        {stats.p95 !== null && <Metric label={`p${LATENCY_PERCENTILE} latency`} value={`${stats.p95} s`} />}
        {stats.average !== null && <Metric label="Average latency" value={`${stats.average} s`} />}
      </dl>
      <p className="caption">API calls: 0 means the answer came from the cache.</p>
      <button type="button" className="clear" onClick={onClear} disabled={clearDisabled}>🗑️ Clear chat</button>
    </aside>
  );
}

function Metric({ label, value }) {
  return <div className="metric"><dt>{label}</dt><dd>{value}</dd></div>;
}

function IndexStatus({ status }) {
  if (status === null) return <p className="alert info">Checking the index...</p>;
  if (!status.worker) {
    return <p className="alert error">{problemText({ error: status.error ?? "unavailable" })}</p>;
  }
  const changed = status.changed ?? [];
  return (
    <>
      {!status.key && (
        <p className="alert warning">No Gemini key: add <code>GEMINI_API_KEY</code> to the <code>.env</code> file at the repo root.</p>
      )}
      {changed.length > 0 ? (
        <div className="alert warning">
          Index out of date: {changed.length} file(s) changed. Run <code>python rebuild.py</code> in <code>developer/</code>.
          <Details summary="Changed files"><ul>{changed.map((name) => <li key={name}>{name}</li>)}</ul></Details>
        </div>
      ) : (
        <p className="alert success">Index up to date</p>
      )}
      {!status.love && (
        <p className="alert info">Run in game can't start the game: in <code>config.py</code>, <code>RUN_MODE</code> "window" needs LÖVE at <code>LOVE_EXE</code>, and "browser" needs love.js and <code>developer/game/</code>.</p>
      )}
    </>
  );
}
