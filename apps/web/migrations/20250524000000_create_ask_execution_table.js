/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.schema.createTable('ask_execution', (table) => {
    table.string('id').primary();

    table.integer('project_id').notNullable();
    table
      .foreign('project_id')
      .references('id')
      .inTable('project')
      .onDelete('CASCADE');

    table.string('user_id');
    table.string('user_email');
    table.string('executor_type').notNullable();
    table.string('status').notNullable().defaultTo('CREATED');
    table.string('trace_id');

    table.string('source_type').notNullable();
    table.string('source_id').notNullable();

    table.integer('thread_id');
    table
      .foreign('thread_id')
      .references('id')
      .inTable('thread')
      .onDelete('SET NULL');

    table.integer('thread_response_id');
    table
      .foreign('thread_response_id')
      .references('id')
      .inTable('thread_response')
      .onDelete('SET NULL');

    table.string('ask_plus_session_id');
    table
      .foreign('ask_plus_session_id')
      .references('id')
      .inTable('ask_plus_session')
      .onDelete('SET NULL');

    table.string('ask_plus_message_id');
    table
      .foreign('ask_plus_message_id')
      .references('id')
      .inTable('ask_plus_message')
      .onDelete('SET NULL');

    table.jsonb('input_context').defaultTo('{}');
    table.jsonb('output_artifacts').defaultTo('{}');
    table.jsonb('error');
    table.integer('latency_ms');
    table.timestamp('started_at').notNullable().defaultTo(knex.fn.now());
    table.timestamp('finished_at');
    table.timestamps(true, true);

    table.unique(['source_type', 'source_id']);
    table.index(['project_id', 'created_at']);
    table.index(['executor_type', 'status']);
    table.index(['user_email', 'project_id', 'created_at']);
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = function (knex) {
  return knex.schema.dropTable('ask_execution');
};
