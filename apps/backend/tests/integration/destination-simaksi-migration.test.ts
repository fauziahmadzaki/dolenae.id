import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  __dirname,
  "../../drizzle/0018_destination_simaksi.sql",
);

const EXPECTED_COLUMNS = [
  "simaksi_required",
  "simaksi_url",
  "simaksi_provider",
  "simaksi_fee_weekday",
  "simaksi_fee_weekend",
  "simaksi_quota_info",
  "simaksi_requirements",
  "simaksi_notes",
  "simaksi_verified_at",
];

describe("Migration 0018_destination_simaksi", () => {
  it("contains idempotent ALTER TABLE statements for all 9 SIMAKSI columns", () => {
    const sqlText = fs.readFileSync(MIGRATION_PATH, "utf8");
    for (const col of EXPECTED_COLUMNS) {
      expect(sqlText).toContain(`ADD COLUMN IF NOT EXISTS "${col}"`);
    }
  });

  it.runIf(process.env.RUN_PG_MIGRATION_TESTS === "1")(
    "verifies all 9 SIMAKSI columns exist in local PostgreSQL when DATABASE_URL is configured",
    async () => {
      dotenv.config({
        path: path.resolve(__dirname, "../../.env"),
        override: true,
      });
      const connectionString = process.env.DATABASE_URL;
      if (!connectionString) return;

      const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 2000 });
      try {
        const result = await pool.query<{ column_name: string }>(
          `SELECT column_name
           FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'destinations'
             AND column_name LIKE 'simaksi_%'`,
        );
        const found = new Set(result.rows.map((row) => row.column_name));
        for (const col of EXPECTED_COLUMNS) {
          expect(found.has(col)).toBe(true);
        }
      } finally {
        await pool.end();
      }
    },
  );
});
