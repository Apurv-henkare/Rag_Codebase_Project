// Requests to the GameStudio server, which passes them to the RAG worker in developer/worker.py.

const BASE = "/workspace/developer";

// What the page says for each failure code from the server.
export const PROBLEMS = {
  busy: "The assistant is busy with another request. Try again in a moment.",
  timeout: "The assistant took too long and was restarted. Try again.",
  unavailable: "The code assistant isn't available: the server couldn't start developer/worker.py.",
  worker_failed: "The code assistant stopped unexpectedly. It starts again on the next request.",
  too_many: "Too many requests in ten minutes. Wait a little, then try again.",
  not_allowed: "Your session has ended. Reload the page to sign in again.",
  unknown_answer: "This answer is too old to run. Ask the question again.",
  bad_input: "The question is empty or too long.",
  network: "Couldn't reach the GameStudio server.",
};

// The text to show for a failed reply: "Something went wrong: ..." for the RAG's own errors, as in app.py.
export function problemText(reply) {
  if (reply?.error === "failed") return "Something went wrong: " + String(reply.detail ?? "").slice(0, 300);
  return PROBLEMS[reply?.error] ?? "Something went wrong (" + (reply?.error ?? "unknown") + ").";
}

async function call(path, body) {
  let response;
  try {
    response = await fetch(BASE + path, body === undefined ? { cache: "no-store" } : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: "network" };
  }
  try {
    return await response.json();
  } catch {
    return { ok: false, error: response.status === 404 ? "unknown_answer" : "worker_failed" };
  }
}

export const getStatus = () => call("/status");
export const ask = (question) => call("/ask", { question });
export const runInGame = (id) => call("/run", { id });
