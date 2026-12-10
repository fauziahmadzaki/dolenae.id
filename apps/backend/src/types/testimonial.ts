import type { z } from "zod";
import type { NewTestimonialRow, TestimonialSource, TestimonialStatus } from "../db/models";
import type {
  createTestimonialSchema,
  testimonialIdParamsSchema,
  testimonialListQuerySchema,
  updateTestimonialSchema,
} from "../schemas/testimonial.schema";
import type { Pagination } from "../utils/pagination";

export type TestimonialListQuery = z.infer<typeof testimonialListQuerySchema>;
export type CreateTestimonialBody = z.infer<typeof createTestimonialSchema>;
export type UpdateTestimonialBody = z.infer<typeof updateTestimonialSchema>;
export type TestimonialIdParams = z.infer<typeof testimonialIdParamsSchema>;

export type TestimonialPatch = Partial<
  Pick<NewTestimonialRow, "name" | "role" | "message" | "status">
>;

export type TestimonialListParams = Pagination & {
  status?: TestimonialStatus;
  /** When set, only that status is returned regardless of the query. */
  onlyStatus?: TestimonialStatus;
};

/** Shape sent to web + mobile clients. */
export interface PublicTestimonial {
  id: string;
  name: string;
  email: string | null;
  role: string | null;
  category: string | null;
  message: string;
  rating: number | null;
  status: TestimonialStatus;
  source: TestimonialSource;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTestimonialDto {
  name: string;
  email?: string;
  role?: string;
  category?: string;
  message: string;
  rating?: number;
}

export type UpdateTestimonialDto = Partial<{
  name: string;
  role: string | null;
  message: string;
  status: TestimonialStatus;
}>;
