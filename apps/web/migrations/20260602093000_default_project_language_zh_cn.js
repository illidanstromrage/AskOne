/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function (knex) {
  await knex('project')
    .whereNull('language')
    .orWhere('language', 'EN')
    .update({ language: 'ZH_CN' });

  const client = knex.client.config.client;
  if (client === 'pg') {
    await knex.raw("ALTER TABLE project ALTER COLUMN language SET DEFAULT 'ZH_CN'");
    return;
  }

  if (client === 'sqlite3' || client === 'better-sqlite3') {
    await knex.schema.alterTable('project', (table) => {
      table.string('language').defaultTo('ZH_CN').alter();
    });
  }
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function (knex) {
  const client = knex.client.config.client;
  if (client === 'pg') {
    await knex.raw("ALTER TABLE project ALTER COLUMN language SET DEFAULT 'EN'");
    return;
  }

  if (client === 'sqlite3' || client === 'better-sqlite3') {
    await knex.schema.alterTable('project', (table) => {
      table.string('language').defaultTo('EN').alter();
    });
  }
};
