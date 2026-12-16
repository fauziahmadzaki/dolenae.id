import type { TestimonialRow } from "../db/models";
import { testimonialRepository } from "../repositories/TestimonialRepository";
import type { ApiMeta } from "../types/api";
import type {
  CreateTestimonialDto,
  PublicTestimonial,
  TestimonialListQuery,
  UpdateTestimonialDto,
} from "../types/testimonial";
import { NotFoundError } from "../utils/errors";
import { buildMeta, toPagination } from "../utils/pagination";

class TestimonialService {
  toPublicTestimonial(row: TestimonialRow): PublicTestimonial {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      category: row.category,
      message: row.message,
      rating: row.rating,
      status: row.status,
      source: row.source,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Approved testimonials for the landing page (public). */
  async listApproved(
    query: TestimonialListQuery,
  ): Promise<{ items: PublicTestimonial[]; meta: ApiMeta }> {
    const pagination = toPagination(query);
    const { items, total } = await testimonialRepository.list({
      ...pagination,
      onlyStatus: "approved",
    });
    return {
      items: items.map((row) => ({ ...this.toPublicTestimonial(row), email: null })),
      meta: buildMeta(total, query.page, query.limit),
    };
  }

  /** All testimonials, any status (admin moderation table). */
  async listAll(
    query: TestimonialListQuery,
  ): Promise<{ items: PublicTestimonial[]; meta: ApiMeta }> {
    const pagination = toPagination(query);
    const { items, total } = await testimonialRepository.list({
      ...pagination,
      status: query.status,
    });
    return {
      items: items.map((row) => this.toPublicTestimonial(row)),
      meta: buildMeta(total, query.page, query.limit),
    };
  }

  /** Public submission — always stored as `pending`. */
  async submit(input: CreateTestimonialDto): Promise<PublicTestimonial> {
    const row = await testimonialRepository.create({
      name: input.name,
      email: input.email ?? null,
      role: input.role ?? null,
      category: input.category ?? null,
      message: input.message,
      rating: input.rating ?? null,
      status: "pending",
      source: "public",
    });
    return this.toPublicTestimonial(row);
  }

  async update(id: string, input: UpdateTestimonialDto): Promise<PublicTestimonial> {
    const existing = await testimonialRepository.findById(id);
    if (!existing) throw new NotFoundError("Testimoni tidak ditemukan");

    const updated = await testimonialRepository.update(id, input);
    if (!updated) throw new NotFoundError("Testimoni tidak ditemukan");
    return this.toPublicTestimonial(updated);
  }

  async delete(id: string): Promise<{ id: string; deleted: true }> {
    const existing = await testimonialRepository.findById(id);
    if (!existing) throw new NotFoundError("Testimoni tidak ditemukan");

    const deleted = await testimonialRepository.delete(id);
    if (!deleted) throw new NotFoundError("Gagal menghapus testimoni");
    return { id, deleted: true };
  }
}

export const testimonialService = new TestimonialService();
