import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE orchestration_v2_projection_threads
    ADD COLUMN owner_user_id TEXT NOT NULL DEFAULT 'local'`;
  yield* sql`CREATE INDEX orchestration_v2_threads_owner_idx
    ON orchestration_v2_projection_threads(owner_user_id, archived_at, deleted_at)`;
  yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN owner_user_id TEXT NOT NULL DEFAULT 'local'`;
});
