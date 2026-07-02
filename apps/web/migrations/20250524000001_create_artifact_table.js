/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.schema.createTable('artifact', (table) => {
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

    table.string('execution_id');
    table
      .foreign('execution_id')
      .references('id')
      .inTable('ask_execution')
      .onDelete('SET NULL');

    table.string('message_id');
    table
      .foreign('message_id')
      .references('id')
      .inTable('ask_plus_message')
      .onDelete('SET NULL');

    table.string('kind').notNullable();
    table.string('filename').notNullable();
    table.string('mime_type').notNullable();
    table.integer('size').notNullable().defaultTo(0);
    table.string('storage_backend').notNullable().defaultTo('local-fs');
    table.text('storage_key').notNullable();
    table.string('visibility').notNullable().defaultTo('project');
    table.string('status').notNullable().defaultTo('READY');
    table.jsonb('metadata').defaultTo('{}');
    table.timestamp('expires_at');
    table.timestamps(true, true);

    table.index(['project_id', 'created_at']);
    table.index(['session_id', 'created_at']);
    table.index(['execution_id', 'created_at']);
    table.index(['status', 'expires_at']);
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = function (knex) {
  return knex.schema.dropTable('artifact');
};
