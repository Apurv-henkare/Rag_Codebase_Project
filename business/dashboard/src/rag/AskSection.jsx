// "Ask the data": a question box that answers only from this project's data.
// Search runs in the page; on the published claude.ai link Claude writes the answer from the passages found,
// and the page checks every statement before it is shown. In the GameStudio Product space, a Gemini agent on the
// server searches in steps and writes the answer (agent/), checked by the same code. Elsewhere the answer is built
// from the passages directly.
import { useEffect, useMemo, useRef, useState } from "react";
import raw from "./index.json";
import "./ask.css";
import { buildIndex, search } from "./search.js";
import { buildPrompt } from "./prompt.js";
import { extractiveAnswer } from "./extractive.js";
import { LABELS, verifyAnswer } from "./verify.js";
import { stem } from "./text.js";

const SUGGESTED = [
  "What do players complain about in Stack Ball 3D?",
  "Which countries rate Helix Jump highest?",
  "How many copies has Zuma sold?",
  "Is the revenue for Bounce known?",
  "When was Geometry Dash most searched for?",
  "How accurate is the sentiment model?",
];

const KIND = {
  game: "Store listing", catalogue: "Original catalogue", figure: "Published figure", theme: "Review theme",
  game_themes: "What players say", group_themes: "Themes by group", country: "Ratings by country",
  language: "Review languages", trend: "Search interest", title: "Other ball game", model: "Model result",
  doc: "How the data was made", review: "Player review",
};

function noteFor(result) {
  if (result.label === "verified") return "Every statement below was found in the cited data.";
  if (result.label === "none") return "The data doesn't answer this, so no answer is written.";
  const why = [];
  const n = result.removed.length;
  if (n) why.push(`${n === 1 ? "one statement was" : `${n} statements were`} removed because the data doesn't back ${n === 1 ? "it" : "them"}`);
  if (result.claims.some((c) => c.status === "partial")) why.push("underlined statements are only partly backed");
  if (result.gaps.length) why.push("part of the question isn't covered by the data");
  const s = why.join("; ");
  return s.charAt(0).toUpperCase() + s.slice(1) + ".";
}

// Claude errors that mean "not available in this view": switch to search-only for the rest of the visit
const UNAVAILABLE = new Set(["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"]);
const ERROR_COPY = {
  rate_limited: "Claude is busy or your usage limit was reached. Try again in a moment.",
  session_expired: "Your claude.ai session ended. Sign in again to get written answers.",
  refused: "Claude declined this question.",
  prompt_too_large: "The passages were too long to send.",
  invalid_json: "Claude's reply couldn't be read.",
  empty_completion: "Claude returned an empty reply.",
  upstream_error: "Claude couldn't be reached.",
};

// GameStudio agent errors (gamestudio/server): codes from the server or the agent
const AGENT_OFF = new Set(["unavailable", "no_key", "bad_key"]);
const AGENT_ERROR = {
  rate_limited: "Gemini is busy or its usage limit was reached. Try again in a moment.",
  too_many: "That's a lot of questions in the last 10 minutes. Wait a few minutes, then ask again.",
  busy: "Other questions are being answered right now. Try again in a moment.",
  timeout: "Gemini took too long to answer.",
  blocked: "Gemini declined this question.",
  not_allowed: "Your GameStudio session has ended. Sign in again for written answers.",
  stale: "This page's copy of the data is older than the server's. Rebuild the dashboard (npm run build).",
  unavailable: "The Gemini agent isn't set up on this server.",
  no_key: "The Gemini agent isn't set up on this server.",
  bad_key: "The server's Gemini key was refused.",
  upstream_error: "Gemini couldn't be reached.",
};
const IN_GAMESTUDIO = typeof location !== "undefined" && location.pathname.startsWith("/workspace/dashboard/");

function stepText(s) {
  if (s.tool === "search_data") return `searched “${s.query}”`;
  if (s.tool === "previous_answer") return "used the passages the previous answer cited";
  if (s.tool === "classify") return "sorted it as not about this data";
  if (s.tool === "second_try") return `not fully verified, so wrote it again from keyword search (${s.tries.map((t) => `${t.search === "bm25" ? "keyword" : "hybrid"}: ${t.label}`).join(", ")}); kept the ${s.kept === "bm25" ? "keyword" : "hybrid"} answer`;
  const a = s.args || {};
  return `ranked games by ${String(a.by).replace(/_/g, " ")}${a.store ? ` on ${a.store}` : ""}${a.category ? ` (${a.category})` : ""}`;
}

const TYPE_TEXT = { answer: "an answer", show_sources: "a request to see where the data comes from", out_of_scope: "not about this data" };

/** The card ids a finished turn rests on: the ones its answer cited, or the ones whose rows it showed. */
function turnIds(t) {
  const hits = t?.retrieval?.hits || [];
  if (t?.type === "show_sources") return hits.map((h) => h.chunk.id);
  const r = t?.result;
  if (!r) return [];
  const sids = new Set([...r.claims, ...(r.why || [])].flatMap((c) => c.sources));
  return [...sids].map((s) => hits[Number(s.slice(1)) - 1]?.chunk.id).filter(Boolean);
}

let turnSeq = 0;

export default function AskSection() {
  const [index, setIndex] = useState(null);
  const [mode, setMode] = useState("checking"); // checking | claude | agent | search
  const [turns, setTurns] = useState([]);
  const [input, setInput] = useState("");
  const [activeId, setActiveId] = useState(null);
  const [lit, setLit] = useState(null);
  const sampleRef = useRef(null);
  const agentRef = useRef(false);
  const ctlRef = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);

  // build the search index after first paint, so opening the section stays instant
  useEffect(() => {
    const id = setTimeout(() => setIndex(buildIndex(raw)), 30);
    return () => clearTimeout(id);
  }, []);

  const byId = useMemo(() => (index ? new Map(index.chunks.map((c) => [c.id, c])) : null), [index]);

  // Claude is only reachable inside a claude.ai viewer; the Gemini agent only in the GameStudio Product space
  useEffect(() => {
    let live = true;
    (async () => {
      const s = typeof window !== "undefined" && window.claude?.use ? await window.claude.use("sample").catch(() => null) : null;
      let agent = false;
      if (!s && IN_GAMESTUDIO) {
        const info = await fetch("/workspace/ask", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        agent = Boolean(info?.agent);
      }
      if (!live) return;
      sampleRef.current = s;
      agentRef.current = agent;
      setMode(s ? "claude" : agent ? "agent" : "search");
    })();
    return () => { live = false; ctlRef.current?.abort(); };
  }, []);

  const busy = turns.some((t) => t.status === "searching" || t.status === "thinking");
  const active = turns.find((t) => t.id === activeId) || turns[turns.length - 1];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [turns.length]);

  const update = (id, patch) => setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  async function ask(question) {
    const q = String(question || "").trim();
    if (!q || busy || !index) return;
    const id = ++turnSeq;
    const prev = [...turns].reverse().find((t) => t.retrieval?.entities?.length);
    setTurns((ts) => [...ts, { id, q, status: "searching" }]);
    setActiveId(id);
    setInput("");

    await new Promise((r) => setTimeout(r, 0)); // let "Searching…" paint
    const retrieval = search(index, q, { prevEntities: prev?.retrieval.entities || [] });
    const offline = (note) => {
      const result = verifyAnswer(extractiveAnswer(q, retrieval, index), retrieval.hits, retrieval, index);
      update(id, { status: "done", retrieval, result, writer: "search", note });
    };
    // the agent can search again with other words, so it is asked even when this first search finds too little
    if (agentRef.current) return askAgent(id, q, retrieval, prev, offline);
    if (!retrieval.enough) return update(id, { status: "done", retrieval, result: verifyAnswer(null, retrieval.hits, retrieval, index), writer: "search" });
    const sample = sampleRef.current;
    if (!sample) return offline(null);

    update(id, { status: "thinking", retrieval });
    const ctl = new AbortController();
    ctlRef.current = ctl;
    const history = turns.filter((t) => t.result).slice(-2).map((t) => ({ q: t.q, answer: t.result.claims.map((c) => c.text).join(" ") }));
    try {
      const reply = await sample.json(buildPrompt(q, retrieval.hits, history), { signal: ctl.signal });
      update(id, { status: "done", retrieval, result: verifyAnswer(reply, retrieval.hits, retrieval, index), writer: "claude" });
    } catch (e) {
      if (e?.code === "cancelled") return update(id, { status: "stopped", retrieval });
      if (UNAVAILABLE.has(e?.code)) {
        sampleRef.current = null;
        setMode("search");
        return offline("Claude isn't available here, so this shows the matching facts directly.");
      }
      offline(`${ERROR_COPY[e?.code] || ERROR_COPY.upstream_error} Showing the matching facts instead.`);
    } finally {
      if (ctlRef.current === ctl) ctlRef.current = null;
    }
  }

  async function askAgent(id, q, retrieval, prev, offline) {
    update(id, { status: "thinking", retrieval, pendingBy: "gemini" });
    const ctl = new AbortController();
    ctlRef.current = ctl;
    const history = turns.filter((t) => t.result).slice(-2).map((t) => ({ q: t.q, answer: t.result.claims.map((c) => c.text).join(" ") }));
    const prevIds = turnIds([...turns].reverse().find((t) => t.status === "done"));
    try {
      const res = await fetch("/workspace/ask", {
        method: "POST", credentials: "same-origin", signal: ctl.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q, history, prevEntities: prev?.retrieval.entities || [], prevIds }),
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) throw Object.assign(new Error("agent"), { code: data?.error || "upstream_error" });
      const hits = data.ids.map((cid) => ({ chunk: byId.get(cid) })).filter((h) => h.chunk);
      if (hits.length !== data.ids.length) throw Object.assign(new Error("agent"), { code: "stale" });
      update(id, {
        status: "done", writer: "gemini", steps: data.steps, result: data.result, type: data.type || "answer", plan: data.plan,
        sources: data.sources || [], why: data.why,
        retrieval: { ...retrieval, hits, entities: data.entities, enough: data.enough },
      });
    } catch (e) {
      if (e?.name === "AbortError") return update(id, { status: "stopped", retrieval });
      if (AGENT_OFF.has(e?.code)) { agentRef.current = false; setMode("search"); }
      offline(`${AGENT_ERROR[e?.code] || AGENT_ERROR.upstream_error} Showing the matching facts instead.`);
    } finally {
      if (ctlRef.current === ctl) ctlRef.current = null;
    }
  }

  const onSubmit = (e) => { e.preventDefault(); ask(input); };

  return (
    <div className="ask">
      <div className="ask-main">
        <div className="ask-mode" role="status">
          <span className={`ask-mode-dot ${mode}`} aria-hidden="true" />
          {mode === "checking" && "Getting ready…"}
          {mode === "claude" && "Claude writes each answer from the data found; this page checks every statement before showing it."}
          {mode === "agent" && "Gemini answers in steps: it searches the data, searches again with other words when it finds too little, and writes the answer. This page checks every statement before showing it."}
          {mode === "search" && "Search-only: Claude isn't available here, so answers show the matching facts directly. On the published claude.ai link, Claude writes them."}
        </div>

        {!turns.length && (
          <div className="ask-empty">
            <p>Ask about games, players, money, trends or how this data was made. Answers come only from this project&apos;s data, and say when the data has no answer.</p>
            <div className="chips" aria-label="Example questions">
              {SUGGESTED.map((s) => (
                <button key={s} type="button" className="chip sm" onClick={() => ask(s)} disabled={!index}>{s}</button>
              ))}
            </div>
          </div>
        )}

        <ol className="ask-thread" aria-live="polite">
          {turns.map((t) => (
            <li key={t.id} className={`turn${t.id === active?.id ? " is-active" : ""}`}>
              <p className="turn-q"><span className="sr-only">You asked: </span>{t.q}</p>
              <Answer turn={t} index={index} lit={t.id === active?.id ? lit : null} onLight={(sid) => { setActiveId(t.id); setLit(sid); }}
                onFocusTurn={() => setActiveId(t.id)} onAsk={ask} />
            </li>
          ))}
        </ol>
        <div ref={endRef} />

        <form className="ask-form" onSubmit={onSubmit}>
          <label className="sr-only" htmlFor="ask-input">Your question</label>
          <input id="ask-input" ref={inputRef} type="text" autoComplete="off" maxLength={400}
            placeholder={index ? "Ask a question about the data…" : "Loading the data…"}
            value={input} onChange={(e) => setInput(e.target.value)} disabled={!index} />
          {busy && (mode === "claude" || mode === "agent") ? (
            <button type="button" className="ask-btn stop" onClick={() => ctlRef.current?.abort()}>Stop</button>
          ) : (
            <button type="submit" className="ask-btn" disabled={!index || busy || !input.trim()}>Ask</button>
          )}
        </form>
        {index && <p className="ask-foot muted">Searches {index.N.toLocaleString("en-US")} passages built from the store listings, reviews, model results and method notes on {index.meta?.built}.</p>}
      </div>

      <Sources turn={active} lit={lit} setLit={setLit} />
    </div>
  );
}

function StatusBadge({ label }) {
  return (
    <span className={`verdict ${label}`}>
      <VerdictIcon label={label} />
      <span>{LABELS[label]}</span>
    </span>
  );
}

function VerdictIcon({ label }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="verdict-icon">
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      {label === "verified" && <path d="M5 8.2l2 2 4-4.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />}
      {label === "partial" && <path d="M8 1.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" />}
      {label === "none" && <path d="M3.6 12.4l8.8-8.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />}
    </svg>
  );
}

function Cite({ sid, lit, onLight }) {
  return (
    <button type="button" className={`cite${lit === sid ? " lit" : ""}`} aria-label={`Source ${sid.slice(1)}`}
      onMouseEnter={() => onLight(sid)} onFocus={() => onLight(sid)}
      onClick={() => { onLight(sid); document.getElementById(`src-${sid}`)?.scrollIntoView({ block: "nearest" }); }}>
      {sid.slice(1)}
    </button>
  );
}

function Answer({ turn, lit, onLight, onFocusTurn, onAsk }) {
  if (turn.status === "searching") return <div className="answer pending">Searching the data…</div>;
  if (turn.status === "thinking") {
    return <div className="answer pending">{turn.pendingBy === "gemini" ? "Gemini is searching the data and writing an answer…" : `Found ${turn.retrieval.hits.length} passages. Claude is writing an answer from them…`}</div>;
  }
  if (turn.status === "stopped") return <div className="answer pending">Stopped. Ask again when you&apos;re ready.</div>;
  if (turn.type === "show_sources") return <SourceRows turn={turn} onFocusTurn={onFocusTurn} />;
  const { result, retrieval, writer, note, steps } = turn;
  const hits = retrieval.hits;
  const caveats = [...new Set(result.claims.flatMap((c) => c.sources).map((s) => hits[Number(s.slice(1)) - 1]?.chunk.caveatText).filter(Boolean))];

  return (
    <div className={`answer ${result.label}`} onMouseEnter={onFocusTurn}>
      <div className="answer-head">
        <StatusBadge label={result.label} />
        <span className="answer-by muted">
          {result.label === "none" ? "No answer written" : writer === "claude" ? "Written by Claude from the data, checked by this page"
            : writer === "gemini" ? "Written by Gemini from the data, checked by this page" : "Matching facts from the data"}
        </span>
      </div>
      <p className="answer-note">{noteFor(result)}</p>
      {note && <p className="answer-warn">{note}</p>}
      {steps?.length > 0 && <p className="answer-steps muted">How Gemini looked: {steps.map(stepText).join(" · ")}</p>}
      {turn.plan && <PlanLine plan={turn.plan} />}

      {result.label === "none" ? (
        <NoEvidence result={result} lit={lit} onLight={onLight} />
      ) : (
        <div className="claims">
          {result.claims.map((c, i) => (
            <p key={i} className={`claim ${c.status}`}>
              <span className="claim-text" title={c.status === "partial" ? "Only partly backed: some of the wording isn't in the cited passages" : undefined}>{c.text}</span>
              {c.status === "partial" && <span className="sr-only"> (only partly backed)</span>}
              {" "}{c.sources.map((s) => <Cite key={s} sid={s} lit={lit} onLight={onLight} />)}
            </p>
          ))}
        </div>
      )}

      {result.gaps.length > 0 && (
        <div className="gaps"><strong>Not covered by the data:</strong> {result.gaps.join("; ")}</div>
      )}
      {caveats.length > 0 && (
        <ul className="caveats">{caveats.map((c) => <li key={c}>{c}</li>)}</ul>
      )}

      {(result.claims.length > 0 || result.removed.length > 0) && (
        <details className="checks">
          <summary>How this was checked ({result.claims.filter((c) => c.status === "backed").length} of {result.claims.length + result.removed.length} statements fully backed)</summary>
          <ul>
            {[...result.claims, ...result.removed].map((c, i) => (
              <li key={i} className={c.status}>
                <span className="check-state">{c.status === "backed" ? "Backed" : c.status === "partial" ? "Partly backed" : "Removed"}</span>
                <span className="check-text">{c.text}</span>
                <span className="check-why muted">
                  {c.reason}
                  {c.checks.numbers.length > 0 && <> · numbers: {c.checks.numbers.map((n) => `${n.raw} ${n.ok ? "found" : "not found"}`).join(", ")}</>}
                  {c.checks.cited > 0 && <> · words found: {Math.round(c.checks.overlap * 100)}%</>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {result.followups.length > 0 && (
        <div className="chips followups" aria-label="Follow-up questions">
          {result.followups.map((f) => <button key={f} type="button" className="chip sm" onClick={() => onAsk(f)}>{f}</button>)}
        </div>
      )}
    </div>
  );
}

function PlanLine({ plan }) {
  if (!plan?.question_type || plan.by === "unavailable") return null;
  return (
    <p className="answer-steps muted">
      Sorted as {TYPE_TEXT[plan.question_type] || plan.question_type} ({plan.by === "gemini" ? "by Gemini, checked against a fixed schema" : "by word rules"}).
    </p>
  );
}

// A show_sources reply: for each card, the file and the exact rows it was built from, read from disk by the
// server (business/ask/sources.py) and copied here as the file writes them; no AI writes any of it.
function SourceRows({ turn, onFocusTurn }) {
  const list = turn.sources || [];
  return (
    <div className="answer source-rows" onMouseEnter={onFocusTurn}>
      <div className="answer-head">
        <span className="verdict verified"><span>Where the data comes from</span></span>
        <span className="answer-by muted">Rows copied from the data files on the server; nothing here is written by AI</span>
      </div>
      {turn.steps?.length > 0 && <p className="answer-steps muted">How it looked: {turn.steps.map(stepText).join(" · ")}</p>}
      {turn.plan && <PlanLine plan={turn.plan} />}
      {!list.length && <p className="muted">{turn.why || "Nothing in the data matches this."}</p>}
      {list.map((s, i) => (
        <section key={s.id || i} className="rows-card">
          <p className="rows-title"><span className="src-n">{i + 1}</span> {s.title}</p>
          {s.error ? (
            <p className="answer-warn">{ROW_ERROR[s.error] || "The rows behind this passage couldn't be read."} Reference: {s.ref}</p>
          ) : (
            <>
              <p className="rows-file"><code>{s.file}</code> · {s.picked} · {s.total.toLocaleString("en-US")} {s.total === 1 ? "row" : "rows"}{s.total > s.rows.length ? `, first ${s.rows.length} shown` : ""}</p>
              {s.numbers?.checked > 0 && (
                <p className={`rows-check ${s.numbers.found === s.numbers.checked ? "ok" : "partial"}`}>
                  {s.numbers.found === s.numbers.checked
                    ? `All ${s.numbers.checked} numbers in this passage are in these rows.`
                    : `${s.numbers.found} of ${s.numbers.checked} numbers in this passage are in these rows; the others (${s.numbers.missing.join(", ")}) are worked out from several rows, or the file changed since the index was built.`}
                </p>
              )}
              <div className="rows-scroll">
                {s.rows.map((r) => (
                  <details key={r.row} className="row" open={s.rows.length <= 2}>
                    <summary>Row {r.row.toLocaleString("en-US")}</summary>
                    <dl>{Object.entries(r.values).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
                  </details>
                ))}
              </div>
            </>
          )}
        </section>
      ))}
    </div>
  );
}

const ROW_ERROR = {
  file_missing: "The file behind this passage isn't on the server.",
  no_rows: "The file no longer has the rows this passage was built from: it changed since the index was built.",
  unreadable: "The rows behind this passage couldn't be read.",
  unsupported: "This kind of passage has no rows to show.",
};

function NoEvidence({ result, lit, onLight }) {
  return (
    <div className="none-body">
      {result.why.length > 0 && (
        <>
          <p className="muted">What the data says about this:</p>
          {result.why.slice(0, 3).map((c, i) => (
            <p key={i} className="claim backed"><span className="claim-text">{c.text}</span>{" "}{c.sources.map((s) => <Cite key={s} sid={s} lit={lit} onLight={onLight} />)}</p>
          ))}
        </>
      )}
      {!result.why.length && <p className="muted">{result.note}</p>}
    </div>
  );
}

function Sources({ turn, lit, setLit }) {
  const [showAll, setShowAll] = useState(false);
  useEffect(() => setShowAll(false), [turn?.id]);
  const hits = turn?.retrieval?.hits || [];
  const r = turn?.result;
  const cited = useMemo(() => {
    if (turn?.type === "show_sources") return new Set(hits.map((_, i) => `S${i + 1}`));
    if (!r) return new Set();
    return new Set([...r.claims, ...(r.why || [])].flatMap((c) => c.sources));
  }, [r, turn?.type, hits]);
  const terms = useMemo(() => new Set([...(turn?.retrieval?.terms || [])]), [turn]);
  const list = hits.map((h, i) => ({ h, sid: `S${i + 1}` })).filter(({ sid }) => showAll || cited.has(sid));

  return (
    <aside className="ask-sources" aria-label="Sources">
      <div className="src-head">
        <h3>Sources</h3>
        {turn && <span className="muted">{cited.size ? `${cited.size} cited of ${hits.length} found` : `${hits.length} found`}</span>}
      </div>
      {!turn && <p className="muted">The passages behind each answer appear here, with the words that matched your question marked.</p>}
      {turn && !hits.length && turn.status === "done" && <p className="muted">No passage matched this question.</p>}
      {turn && hits.length > 0 && !cited.size && !showAll && <p className="muted">No passage answers this question.</p>}
      <ol className="src-list">
        {list.map(({ h, sid }) => (
          <li key={sid} id={`src-${sid}`} className={`src${lit === sid ? " lit" : ""}${cited.has(sid) ? " cited" : ""}`}
            onMouseEnter={() => setLit(sid)} onMouseLeave={() => setLit(null)}>
            <div className="src-top">
              <span className="src-n" aria-label={`Source ${sid.slice(1)}`}>{sid.slice(1)}</span>
              <span className="src-kind">{KIND[h.chunk.kind] || h.chunk.kind}</span>
            </div>
            <p className="src-title">{h.chunk.title}</p>
            <SourceText text={h.chunk.text} terms={terms} />
            <p className="src-ref">{h.chunk.ref}</p>
          </li>
        ))}
      </ol>
      {hits.length > cited.size && (
        <button type="button" className="link-btn" onClick={() => setShowAll((v) => !v)}>
          {showAll ? (cited.size ? "Show only cited passages" : "Hide passages searched") : `Show all ${hits.length} passages searched`}
        </button>
      )}
    </aside>
  );
}

function SourceText({ text, terms }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 420;
  const shown = long && !open ? text.slice(0, 400).replace(/\s+\S*$/, "") + "…" : text;
  const parts = shown.split(/([\p{L}\p{N}]+)/u);
  return (
    <p className="src-text">
      {parts.map((p, i) => (i % 2 === 1 && terms.has(stem(p.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase())) ? <mark key={i}>{p}</mark> : p))}
      {long && <> <button type="button" className="inline-link" onClick={() => setOpen((v) => !v)}>{open ? "Show less" : "Show all"}</button></>}
    </p>
  );
}
