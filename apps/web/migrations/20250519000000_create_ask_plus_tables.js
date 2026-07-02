/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.schema
    .createTable('ask_plus_session', (table) => {
      table.string('id').primary();
      table.string('user_id').notNullable();
      table.string('user_email').notNullable();
      table.integer('project_id').notNullable();
      table
        .foreign('project_id')
        .references('id')
        .inTable('project')
        .onDelete('CASCADE');
      table.string('title').notNullable();
      table.string('status').notNullable().defaultTo('ACTIVE');
      table.string('runtime_status').notNullable().defaultTo('STATIC_GATEWAY');
      table.string('container_name');
      table.string('llm_profile').notNullable().defaultTo('default_generation');
      table.timestamp('last_active_at').notNullable().defaultTo(knex.fn.now());
      table.timestamps(true, true);
      table.index(['user_email', 'project_id', 'status']);
    })
    .createTable('ask_plus_message', (table) => {
      table.string('id').primary();
      table.string('session_id').notNullable();
      table
        .foreign('session_id')
        .references('id')
        .inTable('ask_plus_session')
        .onDelete('CASCADE');
      table.string('role').notNullable();
      table.text('content').notNullable();
      table.jsonb('artifacts');
      table.timestamps(true, true);
      table.index(['session_id', 'created_at']);
    });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = function (knex) {
  return knex.schema.dropTable('ask_plus_message').dropTable('ask_plus_session');
};
