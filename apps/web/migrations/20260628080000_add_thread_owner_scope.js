/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function (knex) {
  const hasOwnerUserId = await knex.schema.hasColumn('thread', 'owner_user_id');
  const hasOwnerUserEmail = await knex.schema.hasColumn(
    'thread',
    'owner_user_email',
  );

  await knex.schema.alterTable('thread', (table) => {
    if (!hasOwnerUserId) table.string('owner_user_id');
    if (!hasOwnerUserEmail) table.string('owner_user_email');
  });

  const fallbackUserId = process.env.BOOTSTRAP_ADMIN_USER_ID || 'local-admin';
  const fallbackUserEmail =
    process.env.BOOTSTRAP_ADMIN_USERNAME ||
    process.env.BOOTSTRAP_ADMIN_EMAIL ||
    'admin';

  if (!hasOwnerUserId) {
    await knex('thread').whereNull('owner_user_id').update({
      owner_user_id: fallbackUserId,
    });
  }
  if (!hasOwnerUserEmail) {
    await knex('thread').whereNull('owner_user_email').update({
      owner_user_email: fallbackUserEmail,
    });
  }

  await knex.schema.alterTable('thread', (table) => {
    table.index(['project_id', 'owner_user_email'], 'thread_project_owner_idx');
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function (knex) {
  await knex.schema.alterTable('thread', (table) => {
    table.dropIndex(
      ['project_id', 'owner_user_email'],
      'thread_project_owner_idx',
    );
    table.dropColumn('owner_user_id');
    table.dropColumn('owner_user_email');
  });
};
