import { describe, expect, it, vi } from "vitest";
import { database } from "../../src/db/DatabaseClient";
import { userRepository } from "../../src/repositories/UserRepository";

function makeFakeRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: "user-1",
    name: "Google User",
    email: "guser@dolenae.id",
    passwordHash: null,
    role: "wisatawan",
    provider: "google",
    googleId: "sub-1",
    avatarUrl: null,
    phone: null,
    city: null,
    bio: null,
    emailVerifiedAt: now,
    lastLoginAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function mockTransactionDb(options: {
  selectQueue: unknown[][];
  updateQueue?: unknown[][];
  insertQueue?: unknown[][];
}) {
  const tx = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => options.selectQueue.shift() ?? []),
        })),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(async () => options.updateQueue?.shift() ?? []),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        onConflictDoNothing: vi.fn(() => ({
          returning: vi.fn(async () => options.insertQueue?.shift() ?? []),
        })),
      })),
    })),
  };

  return vi.spyOn(database, "getDb").mockReturnValue({
    transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
  } as never);
}

describe("UserRepository.findOrCreateGoogleUser (deterministic)", () => {
  it("treats READ COMMITTED same-subject visible in byEmail as ok and refreshes lastLoginAt", async () => {
    const existing = makeFakeRow({ googleId: "sub-same" });
    const updated = makeFakeRow({
      googleId: "sub-same",
      lastLoginAt: new Date("2026-01-01T01:00:00.000Z"),
    });
    const spy = mockTransactionDb({
      // 1st select (byGoogleId) misses before concurrent commit; 2nd select (byEmail) sees committed row.
      selectQueue: [[], [existing]],
      updateQueue: [[updated]],
    });

    try {
      const res = await userRepository.findOrCreateGoogleUser({
        googleId: "sub-same",
        email: "guser@dolenae.id",
        name: "Google User",
        avatarUrl: null,
      });
      expect(res).toEqual({ status: "ok", user: updated });
    } finally {
      spy.mockRestore();
    }
  });

  it("returns google_subject_mismatch when byEmail has a different googleId", async () => {
    const existing = makeFakeRow({ googleId: "sub-other" });
    const spy = mockTransactionDb({
      selectQueue: [[], [existing]],
    });

    try {
      const res = await userRepository.findOrCreateGoogleUser({
        googleId: "sub-new",
        email: "guser@dolenae.id",
        name: "Google User",
        avatarUrl: null,
      });
      expect(res).toEqual({
        status: "conflict",
        reason: "google_subject_mismatch",
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("returns local_account_exists when byEmail has null googleId", async () => {
    const existing = makeFakeRow({ provider: "local", googleId: null });
    const spy = mockTransactionDb({
      selectQueue: [[], [existing]],
    });

    try {
      const res = await userRepository.findOrCreateGoogleUser({
        googleId: "sub-new",
        email: "guser@dolenae.id",
        name: "Google User",
        avatarUrl: null,
      });
      expect(res).toEqual({
        status: "conflict",
        reason: "local_account_exists",
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("returns missing when row is deleted between SELECT and UPDATE", async () => {
    const existing = makeFakeRow({ googleId: "sub-1" });
    const spy = mockTransactionDb({
      selectQueue: [[existing]],
      updateQueue: [[]],
    });

    try {
      const res = await userRepository.findOrCreateGoogleUser({
        googleId: "sub-1",
        email: "guser@dolenae.id",
        name: "Google User",
        avatarUrl: null,
      });
      expect(res).toEqual({ status: "missing" });
    } finally {
      spy.mockRestore();
    }
  });
});
