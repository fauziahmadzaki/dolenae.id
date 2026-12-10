import { and, asc, count, desc, eq, ilike } from "drizzle-orm";
import { database } from "../db/DatabaseClient";
import { testimonials, type TestimonialRow } from "../db/models";
import type {
  TestimonialListParams,
  TestimonialPatch,
} from "../types/testimonial";

class TestimonialRepository {
  private get db() {
    return database.getDb();
  }

  async findById(id: string): Promise<TestimonialRow | undefined> {
    const [row] = await this.db
      .select()
      .from(testimonials)
      .where(eq(testimonials.id, id))
      .limit(1);
    return row;
  }

  async create(data: {
    name: string;
    email?: string | null;
    role?: string | null;
    category?: string | null;
    message: string;
    rating?: number | null;
    status?: TestimonialRow["status"];
    source?: TestimonialRow["source"];
  }): Promise<TestimonialRow> {
    const [row] = await this.db
      .insert(testimonials)
      .values({
        name: data.name,
        email: data.email ?? null,
        role: data.role ?? null,
        category: data.category ?? null,
        message: data.message,
        rating: data.rating ?? null,
        status: data.status ?? "pending",
        source: data.source ?? "public",
      })
      .returning();
    return row!;
  }

  async update(id: string, patch: TestimonialPatch): Promise<TestimonialRow | undefined> {
    const [row] = await this.db
      .update(testimonials)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(testimonials.id, id))
      .returning();
    return row;
  }

  async delete(id: string): Promise<boolean> {
    const [row] = await this.db
      .delete(testimonials)
      .where(eq(testimonials.id, id))
      .returning({ id: testimonials.id });
    return Boolean(row);
  }

  async list(
    params: TestimonialListParams,
  ): Promise<{ items: TestimonialRow[]; total: number }> {
    const db = this.db;
    const { limit, offset, order, search } = params;

    const status = params.onlyStatus ?? params.status;
    const where = and(
      status ? eq(testimonials.status, status) : undefined,
      search ? ilike(testimonials.name, `%${search}%`) : undefined,
    );

    const rows = await db
      .select()
      .from(testimonials)
      .where(where)
      .orderBy(
        order === "asc" ? asc(testimonials.createdAt) : desc(testimonials.createdAt),
      )
      .limit(limit)
      .offset(offset);

    const [totalRow] = await db
      .select({ value: count() })
      .from(testimonials)
      .where(where);

    return { items: rows, total: Number(totalRow?.value ?? 0) };
  }
}

export const testimonialRepository = new TestimonialRepository();
