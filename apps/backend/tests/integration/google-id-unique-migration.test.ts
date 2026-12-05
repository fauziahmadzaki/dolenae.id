import dotenv from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { describe, expect, it, vi } from "vitest";
import { database } from "../../src/db/DatabaseClient";
import * as schema from "../../src/db/models";
import { userRepository } from "../../src/repositories/UserRepository";

const MIGRATION_PATH = path.resolve(
  __dirname,
  "../../drizzle/0017_users_google_id_unique.sql",
);
const JOURNAL_PATH = path.resolve(
  __dirname,
  "../../drizzle/meta/_journal.json",
);

function loadStatements(): { sqlText: string; statements: string[] } {
  const sqlText = fs.readFileSync(MIGRATION_PATH, "utf8");
  const statements = sqlText
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
  return { sqlText, statements };
}

describe("Migration 0017_users_google_id_unique.sql (static checks)", () => {
  it("memuat SQL idempoten dan entri jurnal idx 17", () => {
    const { sqlText, statements } = loadStatements();
    expect(statements).toHaveLength(2);
    expect(sqlText).toContain('DROP INDEX IF EXISTS "users_google_id_idx"');
    expect(sqlText).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "users_google_id_unique" ON "users" ("google_id")',
    );

    const journal = JSON.parse(fs.readFileSync(JOURNAL_PATH, "utf8")) as {
      entries: Array<{ idx: number; tag: string; when: number }>;
    };
    const entry17 = journal.entries.find((e) => e.idx === 17);
    expect(entry17).toEqual(
      expect.objectContaining({
        idx: 17,
        tag: "0017_users_google_id_unique",
        when: 1796011504195,
      }),
    );
  });
});

describe.runIf(process.env.RUN_PG_MIGRATION_TESTS === "1")(
  "Migration 0017_users_google_id_unique.sql (live PostgreSQL)",
  () => {
    dotenv.config({
      path: path.resolve(__dirname, "../../.env"),
      override: true,
    });

    it("idempoten di skema terisolasi dan menolak duplikat google_id non-null sambil mengizinkan multiple NULL", async () => {
      const { statements } = loadStatements();
      const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      const schemaName = `_test_mig_0017_${crypto.randomUUID().replace(/-/g, "")}`;
      const client = await pool.connect();

      try {
        await client.query(`CREATE SCHEMA ${schemaName}`);
        await client.query(`SET search_path TO ${schemaName}`);
        await client.query(`
          CREATE TABLE users (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            email varchar(255) NOT NULL UNIQUE,
            google_id varchar(255)
          );
          CREATE INDEX users_google_id_idx ON users (google_id);
        `);

        for (const stmt of statements) {
          await client.query(stmt);
        }
        // Jalankan ulang untuk memastikan idempoten.
        for (const stmt of statements) {
          await client.query(stmt);
        }

        const idxRes = await client.query<{
          indexname: string;
          indexdef: string;
        }>(
          `SELECT indexname, indexdef FROM pg_indexes
           WHERE schemaname = $1 AND tablename = 'users' AND indexname IN ('users_google_id_idx', 'users_google_id_unique')`,
          [schemaName],
        );
        expect(idxRes.rows).toHaveLength(1);
        expect(idxRes.rows[0]?.indexname).toBe("users_google_id_unique");
        expect(idxRes.rows[0]?.indexdef).toContain("UNIQUE INDEX");

        // Multiple NULL google_id tetap diperbolehkan.
        await client.query(
          "INSERT INTO users (email, google_id) VALUES ('a@example.com', NULL), ('b@example.com', NULL)",
        );
        await client.query(
          "INSERT INTO users (email, google_id) VALUES ('g1@example.com', 'sub-1')",
        );
        await expect(
          client.query(
            "INSERT INTO users (email, google_id) VALUES ('g2@example.com', 'sub-1')",
          ),
        ).rejects.toThrow();
      } finally {
        await client.query("SET search_path TO public").catch(() => {});
        await client.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`).catch(() => {});
        client.release();
        await pool.end();
      }
    });

    it("indeks unik users_google_id_unique aktif di skema public", async () => {
      const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      try {
        const res = await pool.query<{ indexname: string; indexdef: string }>(
          `SELECT indexname, indexdef FROM pg_indexes
           WHERE schemaname = 'public' AND tablename = 'users' AND indexname = 'users_google_id_unique'`,
        );
        expect(res.rows).toHaveLength(1);
        expect(res.rows[0]?.indexdef).toContain("UNIQUE INDEX");
      } finally {
        await pool.end();
      }
    });

    it("userRepository.findOrCreateGoogleUser interleave nyata di PostgreSQL READ COMMITTED menghasilkan 1 user tanpa 409", async () => {
      const schemaName = `_test_rc_repo_${crypto.randomUUID().replace(/-/g, "")}`;
      const adminPool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      const pool1 = new pg.Pool({
        connectionString: process.env.DATABASE_URL,
        options: `-c search_path=${schemaName}`,
      });
      const pool2 = new pg.Pool({
        connectionString: process.env.DATABASE_URL,
        options: `-c search_path=${schemaName}`,
      });

      const db1 = drizzle(pool1, { schema });
      const db2 = drizzle(pool2, { schema });

      try {
        await adminPool.query(`CREATE SCHEMA ${schemaName}`);
        await adminPool.query(`
          CREATE TYPE ${schemaName}.user_role AS ENUM ('wisatawan', 'merchant', 'admin');
          CREATE TYPE ${schemaName}.auth_provider AS ENUM ('local', 'google');
          CREATE TABLE ${schemaName}.users (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            name varchar(120) NOT NULL,
            email varchar(255) NOT NULL UNIQUE,
            password_hash text,
            role ${schemaName}.user_role NOT NULL DEFAULT 'wisatawan',
            provider ${schemaName}.auth_provider NOT NULL DEFAULT 'local',
            google_id varchar(255),
            avatar_url text,
            phone varchar(30),
            city varchar(80),
            bio text,
            email_verified_at timestamptz,
            last_login_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now()
          );
          CREATE UNIQUE INDEX users_google_id_unique ON ${schemaName}.users (google_id);
        `);

        let tx2Promise: Promise<
          Awaited<ReturnType<typeof userRepository.findOrCreateGoogleUser>>
        > | null = null;
        let getDbCall = 0;

        const origTx1 = db1.transaction.bind(db1);
        const wrappedDb1 = Object.assign(Object.create(Object.getPrototypeOf(db1)), db1, {
          transaction: (
            cb: Parameters<typeof db1.transaction>[0],
            config?: Parameters<typeof db1.transaction>[1],
          ) =>
            origTx1(async (tx) => {
              let selectCount = 0;
              const origSelect = tx.select.bind(tx);
              const wrappedTx = new Proxy(tx, {
                get(target, prop, receiver) {
                  if (prop === "select") {
                    return (...args: Parameters<typeof origSelect>) => {
                      selectCount++;
                      const chain = origSelect(...args);
                      if (selectCount === 1) {
                        return new Proxy(chain, {
                          get(cTarget, cProp, cReceiver) {
                            if (cProp === "from") {
                              return (...fArgs: unknown[]) => {
                                const fromChain = (cTarget.from as (...a: unknown[]) => unknown)(...fArgs);
                                return new Proxy(fromChain as object, {
                                  get(wTarget, wProp, wReceiver) {
                                    if (wProp === "where") {
                                      return (...wArgs: unknown[]) => {
                                        const whereChain = (wTarget as { where: (...a: unknown[]) => unknown }).where(...wArgs);
                                        return new Proxy(whereChain as object, {
                                          get(lTarget, lProp, lReceiver) {
                                            if (lProp === "limit") {
                                              return async (...lArgs: unknown[]) => {
                                                const rows = await (lTarget as { limit: (...a: unknown[]) => Promise<unknown[]> }).limit(...lArgs);
                                                // Tepat setelah SELECT pertama (byGoogleId kosong), jalankan Tx2 sampai COMMIT.
                                                tx2Promise = userRepository.findOrCreateGoogleUser({
                                                  googleId: "sub-rc-real",
                                                  email: "rcreal@dolenae.id",
                                                  name: "RC Real",
                                                  avatarUrl: null,
                                                });
                                                await tx2Promise;
                                                return rows;
                                              };
                                            }
                                            return Reflect.get(lTarget, lProp, lReceiver);
                                          },
                                        });
                                      };
                                    }
                                    return Reflect.get(wTarget, wProp, wReceiver);
                                  },
                                });
                              };
                            }
                            return Reflect.get(cTarget, cProp, cReceiver);
                          },
                        });
                      }
                      return chain;
                    };
                  }
                  return Reflect.get(target, prop, receiver);
                },
              });
              return cb(wrappedTx);
            }, config),
        });

        const getDbSpy = vi.spyOn(database, "getDb").mockImplementation(() => {
          getDbCall++;
          return (getDbCall === 1 ? wrappedDb1 : db2) as never;
        });

        try {
          const tx1Result = await userRepository.findOrCreateGoogleUser({
            googleId: "sub-rc-real",
            email: "rcreal@dolenae.id",
            name: "RC Real",
            avatarUrl: null,
          });
          const tx2Result = await tx2Promise!;

          expect(tx1Result.status).toBe("ok");
          expect(tx2Result.status).toBe("ok");
          if (tx1Result.status === "ok" && tx2Result.status === "ok") {
            expect(tx1Result.user.id).toBe(tx2Result.user.id);
          }

          const countRes = await adminPool.query<{ total: string }>(
            `SELECT count(*)::text AS total FROM ${schemaName}.users`,
          );
          expect(countRes.rows[0]?.total).toBe("1");
        } finally {
          getDbSpy.mockRestore();
        }
      } finally {
        await adminPool.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`).catch(() => {});
        await pool1.end();
        await pool2.end();
        await adminPool.end();
      }
    });
  },
);
