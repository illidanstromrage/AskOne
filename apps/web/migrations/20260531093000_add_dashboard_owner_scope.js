/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function (knex) {
  const hasUserId = await knex.schema.hasColumn('dashboard', 'owner_user_id');
  const hasUserEmail = await knex.schema.hasColumn(
    'dashboard',
    'owner_user_email',
  );

  await knex.schema.alterTable('dashboard', (table) => {
    if (!hasUserId) {
      table
        .string('owner_user_id')
        .nullable()
        .comment('Dashboard owner user id');
    }
    if (!hasUserEmail) {
      table
        .string('owner_user_email')
        .nullable()
        .comment('Dashboard owner user email');
    }
  });

  await knex('dashboard')
    .whereNull('owner_user_id')
    .update({
      owner_user_id: process.env.BOOTSTRAP_ADMIN_USER_ID || 'local-admin',
      owner_user_email: process.env.BOOTSTRAP_ADMIN_USERNAME || process.env.BOOTSTRAP_ADMIN_EMAIL || 'admin',
    });

  await knex.schema.alterTable('dashboard', (table) => {
    table.index(['project_id', 'owner_user_id']);
    table.index(['project_id', 'owner_user_email']);
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function (knex) {
  await knex.schema.alterTable('dashboard', (table) => {
    table.dropIndex(['project_id', 'owner_user_id']);
    table.dropIndex(['project_id', 'owner_user_email']);
    table.dropColumn('owner_user_id');
    table.dropColumn('owner_user_email');
  });
};
