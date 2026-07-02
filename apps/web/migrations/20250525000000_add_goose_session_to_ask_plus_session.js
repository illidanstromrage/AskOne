/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function (knex) {
  const hasGooseSessionId = await knex.schema.hasColumn(
    'ask_plus_session',
    'goose_session_id',
  );
  const hasGooseRuntimeKey = await knex.schema.hasColumn(
    'ask_plus_session',
    'goose_runtime_key',
  );

  await knex.schema.alterTable('ask_plus_session', (table) => {
    if (!hasGooseSessionId) {
      table.string('goose_session_id');
    }
    if (!hasGooseRuntimeKey) {
      table.string('goose_runtime_key');
    }
  });

  if (!hasGooseSessionId) {
    const sessions = await knex('ask_plus_session')
      .whereNull('goose_session_id')
      .select('id');
    await Promise.all(
      sessions.map((item) =>
        knex('ask_plus_session')
          .where({ id: item.id })
          .update({ goose_session_id: `goose_${item.id}` }),
      ),
    );
    await knex.schema.alterTable('ask_plus_session', (table) => {
      table.unique(['goose_session_id']);
    });
  }
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function (knex) {
  await knex.schema.alterTable('ask_plus_session', (table) => {
    table.dropUnique(['goose_session_id']);
    table.dropColumn('goose_runtime_key');
    table.dropColumn('goose_session_id');
  });
};
