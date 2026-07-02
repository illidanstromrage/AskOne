/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function (knex) {
  const client = knex.client.config.client;
  if (!['pg', 'postgres', 'postgresql'].includes(client)) {
    return;
  }

  await knex.raw(`
    WITH ranked AS (
      SELECT
        id,
        FIRST_VALUE(id) OVER (
          PARTITION BY thread_id, asking_task_id
          ORDER BY id ASC
        ) AS keep_id,
        ROW_NUMBER() OVER (
          PARTITION BY thread_id, asking_task_id
          ORDER BY id ASC
        ) AS rn
      FROM thread_response
      WHERE thread_id IS NOT NULL
        AND asking_task_id IS NOT NULL
    )
    UPDATE asking_task task
    SET thread_response_id = ranked.keep_id,
        updated_at = CURRENT_TIMESTAMP
    FROM ranked
    WHERE ranked.rn > 1
      AND task.thread_response_id = ranked.id
  `);

  await knex.raw(`
    WITH ranked AS (
      SELECT
        id,
        ROW_NUMBER() OVER (
          PARTITION BY thread_id, asking_task_id
          ORDER BY id ASC
        ) AS rn
      FROM thread_response
      WHERE thread_id IS NOT NULL
        AND asking_task_id IS NOT NULL
    )
    DELETE FROM ask_execution execution
    USING ranked
    WHERE ranked.rn > 1
      AND execution.source_type = 'thread_response'
      AND execution.source_id = ranked.id::text
  `);

  await knex.raw(`
    WITH ranked AS (
      SELECT
        id,
        ROW_NUMBER() OVER (
          PARTITION BY thread_id, asking_task_id
          ORDER BY id ASC
        ) AS rn
      FROM thread_response
      WHERE thread_id IS NOT NULL
        AND asking_task_id IS NOT NULL
    )
    DELETE FROM thread_response response
    USING ranked
    WHERE response.id = ranked.id
      AND ranked.rn > 1
  `);

  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS thread_response_thread_asking_task_unique
    ON thread_response(thread_id, asking_task_id)
    WHERE asking_task_id IS NOT NULL
      AND thread_id IS NOT NULL
  `);
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function (knex) {
  const client = knex.client.config.client;
  if (!['pg', 'postgres', 'postgresql'].includes(client)) {
    return;
  }

  await knex.raw(`
    DROP INDEX IF EXISTS thread_response_thread_asking_task_unique
  `);
};
