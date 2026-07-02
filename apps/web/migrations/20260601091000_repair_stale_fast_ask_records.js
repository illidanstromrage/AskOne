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
    UPDATE thread_response
    SET question = split_part(question, E'\\n[AskOne 模型提示]', 1),
        updated_at = CURRENT_TIMESTAMP
    WHERE question LIKE E'%\\n[AskOne 模型提示]%'
  `);

  await knex.raw(`
    UPDATE asking_task
    SET question = split_part(question, E'\\n[AskOne 模型提示]', 1),
        updated_at = CURRENT_TIMESTAMP
    WHERE question LIKE E'%\\n[AskOne 模型提示]%'
  `);

  await knex.raw(`
    UPDATE ask_execution execution
    SET status = 'FAILED',
        finished_at = COALESCE(execution.finished_at, CURRENT_TIMESTAMP),
        updated_at = CURRENT_TIMESTAMP,
        error = jsonb_build_object(
          'shortMessage', '快速问数未完成',
          'message', '历史快速问数任务没有完成状态回写，已自动收敛为失败。'
        )
    FROM thread_response response
    WHERE execution.thread_response_id = response.id
      AND execution.executor_type = 'FAST_ASK'
      AND execution.source_type = 'thread_response'
      AND execution.status = 'RUNNING'
      AND response.sql IS NULL
      AND response.asking_task_id IS NULL
      AND execution.started_at < CURRENT_TIMESTAMP - INTERVAL '2 minutes'
  `);
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function () {};
