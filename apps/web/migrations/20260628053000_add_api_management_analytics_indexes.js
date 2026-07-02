/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('api_history', (table) => {
    table.index(['project_id', 'created_at'], 'api_history_project_created_idx');
    table.index(['created_at'], 'api_history_created_idx');
    table.index(
      ['project_id', 'api_type', 'created_at'],
      'api_history_project_type_created_idx',
    );
    table.index(
      ['project_id', 'status_code', 'created_at'],
      'api_history_project_status_created_idx',
    );
  });

  await knex.schema.alterTable('ask_plus_session', (table) => {
    table.index(
      ['project_id', 'last_active_at'],
      'ask_plus_session_project_last_active_idx',
    );
    table.index(
      ['user_email', 'project_id', 'last_active_at'],
      'ask_plus_session_user_project_last_active_idx',
    );
    table.index(
      ['status', 'last_active_at'],
      'ask_plus_session_status_last_active_idx',
    );
  });

  await knex.schema.alterTable('ask_plus_message', (table) => {
    table.index(['role', 'created_at'], 'ask_plus_message_role_created_idx');
    table.index(
      ['session_id', 'role', 'created_at'],
      'ask_plus_message_session_role_created_idx',
    );
  });

  await knex.schema.alterTable('tool_execution_log', (table) => {
    table.index(
      ['project_id', 'status', 'created_at'],
      'tool_execution_project_status_created_idx',
    );
    table.index(
      ['provider_id', 'tool_id', 'created_at'],
      'tool_execution_provider_tool_created_idx',
    );
  });

  await knex.schema.alterTable('artifact', (table) => {
    table.index(
      ['project_id', 'kind', 'status', 'created_at'],
      'artifact_project_kind_status_created_idx',
    );
    table.index(
      ['project_id', 'status', 'created_at'],
      'artifact_project_status_created_idx',
    );
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function (knex) {
  await knex.schema.alterTable('artifact', (table) => {
    table.dropIndex(
      ['project_id', 'kind', 'status', 'created_at'],
      'artifact_project_kind_status_created_idx',
    );
    table.dropIndex(
      ['project_id', 'status', 'created_at'],
      'artifact_project_status_created_idx',
    );
  });

  await knex.schema.alterTable('tool_execution_log', (table) => {
    table.dropIndex(
      ['project_id', 'status', 'created_at'],
      'tool_execution_project_status_created_idx',
    );
    table.dropIndex(
      ['provider_id', 'tool_id', 'created_at'],
      'tool_execution_provider_tool_created_idx',
    );
  });

  await knex.schema.alterTable('ask_plus_message', (table) => {
    table.dropIndex(['role', 'created_at'], 'ask_plus_message_role_created_idx');
    table.dropIndex(
      ['session_id', 'role', 'created_at'],
      'ask_plus_message_session_role_created_idx',
    );
  });

  await knex.schema.alterTable('ask_plus_session', (table) => {
    table.dropIndex(
      ['project_id', 'last_active_at'],
      'ask_plus_session_project_last_active_idx',
    );
    table.dropIndex(
      ['user_email', 'project_id', 'last_active_at'],
      'ask_plus_session_user_project_last_active_idx',
    );
    table.dropIndex(
      ['status', 'last_active_at'],
      'ask_plus_session_status_last_active_idx',
    );
  });

  await knex.schema.alterTable('api_history', (table) => {
    table.dropIndex(['project_id', 'created_at'], 'api_history_project_created_idx');
    table.dropIndex(['created_at'], 'api_history_created_idx');
    table.dropIndex(
      ['project_id', 'api_type', 'created_at'],
      'api_history_project_type_created_idx',
    );
    table.dropIndex(
      ['project_id', 'status_code', 'created_at'],
      'api_history_project_status_created_idx',
    );
  });
};
