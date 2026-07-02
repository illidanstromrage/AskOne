/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.schema.createTable('ask_plus_runtime_event', (table) => {
    table.string('id').primary();
    table.integer('project_id').notNullable();
    table
      .foreign('project_id')
      .references('id')
      .inTable('project')
      .onDelete('CASCADE');
    table.string('user_id');
    table.string('user_email');
    table.string('session_id');
    table
      .foreign('session_id')
      .references('id')
      .inTable('ask_plus_session')
      .onDelete('SET NULL');
    table.string('runtime_key').notNullable();
    table.string('container_name');
    table.string('event_type').notNullable();
    table.string('reason');
    table.boolean('created').defaultTo(false);
    table.boolean('reused').defaultTo(false);
    table.boolean('was_prewarmed').defaultTo(false);
    table.integer('total_ms');
    table.jsonb('metrics').defaultTo('{}');
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());

    table.index(['project_id', 'created_at']);
    table.index(['user_email', 'project_id', 'created_at']);
    table.index(['runtime_key', 'created_at']);
    table.index(['event_type', 'created_at']);
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = function (knex) {
  return knex.schema.dropTable('ask_plus_runtime_event');
};
