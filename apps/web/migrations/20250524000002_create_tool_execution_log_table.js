/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.schema.createTable('tool_execution_log', (table) => {
    table.string('id').primary();

    table.string('execution_id').notNullable();
    table
      .foreign('execution_id')
      .references('id')
      .inTable('ask_execution')
      .onDelete('CASCADE');

    table.integer('project_id').notNullable();
    table
      .foreign('project_id')
      .references('id')
      .inTable('project')
      .onDelete('CASCADE');

    table.string('user_id');
    table.string('user_email');
    table.string('tool_id').notNullable();
    table.string('tool_name').notNullable();
    table.string('provider_id');
    table.string('provider_version');
    table.string('status').notNullable();
    table.integer('latency_ms');
    table.jsonb('arguments_summary').defaultTo('{}');
    table.jsonb('output_artifact_ids').defaultTo('[]');
    table.jsonb('error');
    table.timestamps(true, true);

    table.index(['execution_id', 'created_at']);
    table.index(['project_id', 'created_at']);
    table.index(['tool_id', 'status']);
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = function (knex) {
  return knex.schema.dropTable('tool_execution_log');
};
