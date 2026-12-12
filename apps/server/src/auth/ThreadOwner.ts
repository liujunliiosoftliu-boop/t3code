import { canAssignPairingUser, pairedUserId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

// Internal workers process every owner's events. Client boundaries always supply an owner.
export class Current extends Context.Reference<string | null>("t3/auth/ThreadOwner", {
  defaultValue: () => null,
}) {}

export function forSession(session: { readonly subject: string; readonly sessionId: string }) {
  if (canAssignPairingUser(session.subject)) return "local";
  if (pairedUserId(session.subject) !== undefined) return session.subject;
  return `device:${session.sessionId}`;
}

export const lookup = Effect.fn("ThreadOwner.lookup")(function* (
  sql: SqlClient.SqlClient,
  id: string,
) {
  const rows = yield* sql<{ owner_user_id: string }>`
    SELECT owner_user_id FROM orchestration_v2_projection_threads WHERE thread_id = ${id}
  `;
  return rows[0]?.owner_user_id;
});

export const visible = Effect.fn("ThreadOwner.visible")(function* (
  sql: SqlClient.SqlClient,
  ids: ReadonlyArray<string>,
) {
  const owner = yield* Current;
  if (owner === null || ids.length === 0) return new Set(ids);
  const rows = yield* sql<{ thread_id: string }>`
    SELECT thread_id FROM orchestration_v2_projection_threads
    WHERE thread_id IN ${sql.in(ids)} AND owner_user_id = ${owner}
  `;
  return new Set(rows.map((row) => row.thread_id));
});

// A command can reference multiple conversations, including a fork source or an attached plan.
export function referencedThreads(payload: unknown) {
  const ids = new Set<string>();
  function visit(value: unknown, key: string) {
    if (typeof value === "string") {
      if (
        /^(?:thread|(?:source|target|parent|root|sender|child|app|startupPhase)Thread)Ids?$/.test(
          key,
        )
      )
        ids.add(value);
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item, key);
    } else if (value !== null && typeof value === "object") {
      for (const [name, child] of Object.entries(value)) visit(child, name);
    }
  }
  visit(payload, "");
  return [...ids];
}
