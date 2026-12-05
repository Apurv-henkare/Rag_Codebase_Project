// The sidebar's "This session" numbers, worked out the same way app.py did.

export const LATENCY_PERCENTILE = 95;     // p95 = 95% of answers took this long or less

// The value that p% of the values are at or below, e.g. p95 of the answer times.
export function percentile(values, p) {
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.ceil((p / 100) * ordered.length) - 1];
}

// { answers, p95, average } in seconds, rounded to 2 places; p95 and average are null before the first answer.
export function sessionStats(latencies) {
  if (!latencies.length) return { answers: 0, p95: null, average: null };
  const total = latencies.reduce((sum, s) => sum + s, 0);
  return {
    answers: latencies.length,
    p95: round2(percentile(latencies, LATENCY_PERCENTILE)),
    average: round2(total / latencies.length),
  };
}

export function round2(x) {
  return Math.round(x * 100) / 100;
}
