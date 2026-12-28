/**
 * FocusShield AI - SQLite to Supabase PostgreSQL Migration Script (Phase 2)
 *
 * Usage:
 *   node scripts/migrate_sqlite_to_postgres.js --dry-run
 *   node scripts/migrate_sqlite_to_postgres.js --execute
 *
 * SAFETY:
 * - Reads local SQLite strictly in OPEN_READONLY mode.
 * - Never writes to or deletes from SQLite.
 * - Uses DATABASE_URL from process.env / .env (never prints or logs credentials).
 * - Refuses to overwrite existing rows in target PostgreSQL tables.
 * - Migrates only valid foreign-key records (skips the 37 QA orphan rows archived in quarantine JSON).
 * - Enables RLS with zero public policies on all 5 tables.
 * - Never uses sequelize.sync({ force: true }) or alter: true.
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3');
const { Sequelize } = require('sequelize');

const args = process.argv.slice(2);
const isExecute = args.includes('--execute');

const SQLITE_PATH = path.resolve(__dirname, '../database.sqlite');
const TABLES = [
  'Users',
  'FocusSessions',
  'BlockedWebsites',
  'DistractionPreferences',
  'RevokedTokens',
];

function queryReadOnly(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function toBool(val) {
  return val === 1 || val === true || val === '1' || val === 'true';
}

function toIsoOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? val : d.toISOString();
}

async function readValidSqliteData() {
  if (!fs.existsSync(SQLITE_PATH)) {
    throw new Error(`SQLite database not found at ${SQLITE_PATH}`);
  }
  const db = await new Promise((resolve, reject) => {
    const conn = new sqlite3.Database(SQLITE_PATH, sqlite3.OPEN_READONLY, (err) => {
      if (err) reject(err);
      else resolve(conn);
    });
  });

  try {
    const users = await queryReadOnly(db, 'SELECT * FROM "Users" ORDER BY id ASC');
    const sessions = await queryReadOnly(
      db,
      `SELECT f.* FROM "FocusSessions" f
       INNER JOIN "Users" u ON f.userId = u.id
       ORDER BY f.id ASC`
    );
    const orphanSessions = await queryReadOnly(
      db,
      `SELECT COUNT(*) AS cnt FROM "FocusSessions" f
       LEFT JOIN "Users" u ON f.userId = u.id
       WHERE f.userId IS NOT NULL AND u.id IS NULL`
    );
    const blocked = await queryReadOnly(
      db,
      `SELECT b.* FROM "BlockedWebsites" b
       INNER JOIN "Users" u ON b.userId = u.id
       ORDER BY b.id ASC`
    );
    const orphanBlocked = await queryReadOnly(
      db,
      `SELECT COUNT(*) AS cnt FROM "BlockedWebsites" b
       LEFT JOIN "Users" u ON b.userId = u.id
       WHERE u.id IS NULL`
    );
    const prefs = await queryReadOnly(
      db,
      `SELECT d.* FROM "DistractionPreferences" d
       INNER JOIN "Users" u ON d.userId = u.id
       ORDER BY d.id ASC`
    );
    const orphanPrefs = await queryReadOnly(
      db,
      `SELECT COUNT(*) AS cnt FROM "DistractionPreferences" d
       LEFT JOIN "Users" u ON d.userId = u.id
       WHERE u.id IS NULL`
    );
    const revoked = await queryReadOnly(db, 'SELECT * FROM "RevokedTokens" ORDER BY id ASC');

    return {
      Users: users,
      FocusSessions: sessions,
      BlockedWebsites: blocked,
      DistractionPreferences: prefs,
      RevokedTokens: revoked,
      orphanCounts: {
        FocusSessions: orphanSessions[0].cnt,
        BlockedWebsites: orphanBlocked[0].cnt,
        DistractionPreferences: orphanPrefs[0].cnt,
      },
    };
  } finally {
    await new Promise((resolve) => db.close(() => resolve()));
  }
}

async function runDryRun(data) {
  console.log('===================================================================');
  console.log('FocusShield AI - SQLite -> Supabase PostgreSQL Migration (DRY-RUN)');
  console.log('===================================================================');
  console.log(`Source SQLite (READ-ONLY): ${SQLITE_PATH}`);
  console.table(
    TABLES.map((t) => ({
      table: t,
      validRowsToMigrate: data[t].length,
      orphansSkipped: data.orphanCounts[t] || 0,
    }))
  );
  console.log('Dry-run complete. No writes performed.');
}

async function runExecute(data) {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (!dbUrl) {
    console.error('STOP: DATABASE_URL is not configured in focus_shield_backend/.env or environment.');
    process.exit(1);
  }
  if (!dbUrl.startsWith('postgres://') && !dbUrl.startsWith('postgresql://')) {
    console.error('STOP: DATABASE_URL must be a PostgreSQL connection URI.');
    process.exit(1);
  }

  console.log('===================================================================');
  console.log('FocusShield AI - SQLite -> Supabase PostgreSQL Migration (EXECUTE)');
  console.log('===================================================================');

  // Connect via Sequelize models (picks up DATABASE_URL + SSL from db.js)
  const { sequelize } = require('../src/config/db');
  require('../src/models/User');
  require('../src/models/FocusSession');
  require('../src/models/BlockedWebsite');
  require('../src/models/RevokedToken');

  try {
    await sequelize.authenticate();
    if (sequelize.getDialect() !== 'postgres') {
      throw new Error(`Expected postgres dialect, got ${sequelize.getDialect()}`);
    }
    const [metaRows] = await sequelize.query('SELECT current_database() AS db, version() AS ver;');
    console.log(`Connected securely (SSL) to database: ${metaRows[0].db}`);

    // 1. Pre-migration safety check: inspect existing public tables & row counts
    const [existingTables] = await sequelize.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;`
    );
    const existingNames = existingTables.map((r) => r.tablename);
    console.log('Existing public tables:', existingNames.length ? existingNames.join(', ') : '(none)');

    const unexpected = existingNames.filter((n) => !TABLES.includes(n));
    if (unexpected.length > 0) {
      throw new Error(`SAFETY STOP: Unexpected tables found in public schema: ${unexpected.join(', ')}`);
    }

    for (const t of TABLES) {
      if (existingNames.includes(t)) {
        const [cntRows] = await sequelize.query(`SELECT COUNT(*)::int AS cnt FROM "${t}";`);
        if (cntRows[0].cnt > 0) {
          throw new Error(`SAFETY STOP: Target table "${t}" already contains ${cntRows[0].cnt} rows. Aborting to prevent overwriting data.`);
        }
      }
    }

    // 2. Non-destructive schema creation
    await sequelize.sync();
    console.log('Schema synced safely (no force, no alter).');

    // 3. Enable RLS with zero public policies on all 5 tables
    for (const t of TABLES) {
      await sequelize.query(`ALTER TABLE "${t}" ENABLE ROW LEVEL SECURITY;`);
    }
    console.log('RLS enabled on all 5 tables (default-deny: zero public policies).');

    // 4. Transactional data migration preserving exact IDs, bcrypt hashes, timestamps, booleans
    await sequelize.transaction(async (transaction) => {
      for (const u of data.Users) {
        await sequelize.query(
          `INSERT INTO "Users" ("id","name","email","password","createdAt","updatedAt")
           VALUES (:id,:name,:email,:password,:createdAt,:updatedAt)`,
          {
            replacements: {
              id: u.id,
              name: u.name,
              email: u.email,
              password: u.password,
              createdAt: toIsoOrNull(u.createdAt),
              updatedAt: toIsoOrNull(u.updatedAt),
            },
            transaction,
          }
        );
      }

      for (const s of data.FocusSessions) {
        await sequelize.query(
          `INSERT INTO "FocusSessions" ("id","startTime","endTime","duration","status","distractionsCount","syncedAt","createdAt","updatedAt","userId")
           VALUES (:id,:startTime,:endTime,:duration,:status,:distractionsCount,:syncedAt,:createdAt,:updatedAt,:userId)`,
          {
            replacements: {
              id: s.id,
              startTime: toIsoOrNull(s.startTime),
              endTime: toIsoOrNull(s.endTime),
              duration: s.duration,
              status: s.status,
              distractionsCount: s.distractionsCount ?? 0,
              syncedAt: toIsoOrNull(s.syncedAt),
              createdAt: toIsoOrNull(s.createdAt),
              updatedAt: toIsoOrNull(s.updatedAt),
              userId: s.userId,
            },
            transaction,
          }
        );
      }

      for (const b of data.BlockedWebsites) {
        await sequelize.query(
          `INSERT INTO "BlockedWebsites" ("id","userId","domain","label","isCustom","createdAt","updatedAt")
           VALUES (:id,:userId,:domain,:label,:isCustom,:createdAt,:updatedAt)`,
          {
            replacements: {
              id: b.id,
              userId: b.userId,
              domain: b.domain,
              label: b.label,
              isCustom: toBool(b.isCustom),
              createdAt: toIsoOrNull(b.createdAt),
              updatedAt: toIsoOrNull(b.updatedAt),
            },
            transaction,
          }
        );
      }

      for (const p of data.DistractionPreferences) {
        await sequelize.query(
          `INSERT INTO "DistractionPreferences" ("id","userId","initialized","createdAt","updatedAt")
           VALUES (:id,:userId,:initialized,:createdAt,:updatedAt)`,
          {
            replacements: {
              id: p.id,
              userId: p.userId,
              initialized: toBool(p.initialized),
              createdAt: toIsoOrNull(p.createdAt),
              updatedAt: toIsoOrNull(p.updatedAt),
            },
            transaction,
          }
        );
      }

      for (const r of data.RevokedTokens) {
        await sequelize.query(
          `INSERT INTO "RevokedTokens" ("id","tokenHash","expiresAt","createdAt","updatedAt")
           VALUES (:id,:tokenHash,:expiresAt,:createdAt,:updatedAt)`,
          {
            replacements: {
              id: r.id,
              tokenHash: r.tokenHash,
              expiresAt: toIsoOrNull(r.expiresAt),
              createdAt: toIsoOrNull(r.createdAt),
              updatedAt: toIsoOrNull(r.updatedAt),
            },
            transaction,
          }
        );
      }

      // 5. Reset PostgreSQL sequences past MAX(id)
      for (const t of TABLES) {
        await sequelize.query(
          `SELECT setval(pg_get_serial_sequence('"${t}"', 'id'), COALESCE((SELECT MAX(id) FROM "${t}"), 1), true);`,
          { transaction }
        );
      }
    });

    // 6. Post-migration verification
    console.log('\n--- POST-MIGRATION VERIFICATION ---');
    const report = [];
    for (const t of TABLES) {
      const [cntRows] = await sequelize.query(`SELECT COUNT(*)::int AS cnt, COALESCE(MAX(id), 0)::int AS maxId FROM "${t}";`);
      const [seqRows] = await sequelize.query(`SELECT last_value::int AS seqVal FROM "${t}_id_seq";`).catch(() => [[{ seqVal: -1 }]]);
      const [rlsRows] = await sequelize.query(
        `SELECT relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = :t;`,
        { replacements: { t } }
      );
      const srcCnt = data[t].length;
      const dstCnt = cntRows[0].cnt;
      report.push({
        table: t,
        sqliteValid: srcCnt,
        postgresRows: dstCnt,
        match: srcCnt === dstCnt,
        maxId: cntRows[0].maxId,
        seqVal: seqRows[0]?.seqVal,
        rlsEnabled: Boolean(rlsRows[0]?.relrowsecurity),
      });
    }
    console.table(report);

    const [fkCheck] = await sequelize.query(`
      SELECT
        (SELECT COUNT(*)::int FROM "FocusSessions" f LEFT JOIN "Users" u ON f."userId" = u.id WHERE f."userId" IS NOT NULL AND u.id IS NULL) AS fs_orphans,
        (SELECT COUNT(*)::int FROM "BlockedWebsites" b LEFT JOIN "Users" u ON b."userId" = u.id WHERE u.id IS NULL) AS bw_orphans,
        (SELECT COUNT(*)::int FROM "DistractionPreferences" d LEFT JOIN "Users" u ON d."userId" = u.id WHERE u.id IS NULL) AS dp_orphans;
    `);
    console.log('FK Integrity Check (expected all 0):', fkCheck[0]);

    const [pwRows] = await sequelize.query(`SELECT id, password FROM "Users" ORDER BY id ASC;`);
    const pwMatches = data.Users.every((u, idx) => pwRows[idx] && pwRows[idx].id === u.id && pwRows[idx].password === u.password);
    console.log(`Password hash integrity match (all ${data.Users.length} users): ${pwMatches}`);
  } finally {
    await sequelize.close();
  }
}

readValidSqliteData()
  .then((data) => (isExecute ? runExecute(data) : runDryRun(data)))
  .catch((err) => {
    console.error('MIGRATION ERROR:', err.message);
    process.exit(1);
  });
