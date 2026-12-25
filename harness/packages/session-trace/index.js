import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export const name = "bloom-session-trace";
export const inject = ["sessions"];

export function apply(ctx) {
  const directory = process.env.BLOOM_TRACE_DIR;
  mkdirSync(directory, { recursive: true, mode: 0o700 });

  // Keep child sessions separate. Only the session identified by ATIF is scored.
  ctx.on("session/event", (session, event) => {
    const file = join(directory, encodeURIComponent(session.id) + ".jsonl");
    const record = JSON.stringify({ sessionId: session.id, event });
    appendFileSync(file, record + "\n", { mode: 0o600 });
  });
}
