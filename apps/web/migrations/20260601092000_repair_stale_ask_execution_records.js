exports.up = async function up(knex) {
  if (knex.client.config.client !== 'pg') return;

  await knex.raw(`
    update ask_execution
    set
      status = 'SUCCEEDED',
      updated_at = CURRENT_TIMESTAMP
    where status = 'RUNNING'
      and finished_at is not null
  `);

  await knex.raw(`
    update ask_execution
    set
      status = 'FAILED',
      finished_at = coalesce(finished_at, updated_at, CURRENT_TIMESTAMP),
      latency_ms = coalesce(
        latency_ms,
        greatest(0, floor(extract(epoch from (coalesce(updated_at, CURRENT_TIMESTAMP) - started_at)) * 1000))::int
      ),
      error = coalesce(
        error,
        jsonb_build_object(
          'message',
          '历史执行记录长时间未完成，已自动收敛为失败状态；请重新提问。'
        )
      ),
      updated_at = CURRENT_TIMESTAMP
    where status = 'RUNNING'
      and started_at < CURRENT_TIMESTAMP - interval '10 minutes'
  `);
};

exports.down = async function down() {};
