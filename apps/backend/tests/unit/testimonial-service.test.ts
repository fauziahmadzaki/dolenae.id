import { afterEach, expect, test, vi } from "vitest";
import { testimonialRepository } from "../../src/repositories/TestimonialRepository";
import { createTestimonialSchema, testimonialListQuerySchema } from "../../src/schemas/testimonial.schema";
import { testimonialService } from "../../src/services/TestimonialService";

afterEach(() => vi.restoreAllMocks());

const input = createTestimonialSchema.parse({
  name: "Pengguna Dolenae",
  email: "user@example.test",
  category: "Saran",
  message: "Peta offline\n\nMohon tambahkan peta offline.",
  rating: 4,
});
const now = new Date("2026-01-01T00:00:00Z");
const row = {
  ...input,
  id: "00000000-0000-4000-8000-000000000001",
  email: input.email!,
  role: null,
  category: input.category!,
  rating: input.rating!,
  status: "pending" as const,
  source: "public" as const,
  createdAt: now,
  updatedAt: now,
};

test("stores mobile feedback pending and returns it to admin", async () => {
  const create = vi.spyOn(testimonialRepository, "create").mockResolvedValue(row);
  vi.spyOn(testimonialRepository, "list").mockResolvedValue({ items: [row], total: 1 });

  await testimonialService.submit(input);
  expect(create).toHaveBeenCalledWith({ ...input, role: null, status: "pending", source: "public" });
  const result = await testimonialService.listAll(testimonialListQuerySchema.parse({ status: "pending" }));
  expect(result.items[0]).toMatchObject({ ...input, status: "pending" });
});

test("omits contact email from approved public testimonials", async () => {
  const list = vi.spyOn(testimonialRepository, "list").mockResolvedValue({
    items: [{ ...row, status: "approved" }],
    total: 1,
  });

  const result = await testimonialService.listApproved(testimonialListQuerySchema.parse({}));
  expect(list).toHaveBeenCalledWith(expect.objectContaining({ onlyStatus: "approved" }));
  expect(result.items[0]?.email).toBeNull();
});
