import { del, get, patch, post } from "~/lib/api/client";

export type TestimonialStatus = "pending" | "approved" | "rejected";

export interface Testimonial {
  id: string;
  name: string;
  email: string | null;
  role: string | null;
  category: string | null;
  message: string;
  rating: number | null;
  status: TestimonialStatus;
  source: "public" | "admin" | "seed";
  createdAt: string;
  updatedAt: string;
}

export interface TestimonialListQuery {
  page?: number;
  limit?: number;
  status?: TestimonialStatus;
  search?: string;
  order?: "asc" | "desc";
}

export interface TestimonialSubmission {
  name: string;
  email?: string;
  role?: string;
  category?: "Bug" | "Saran" | "Konten" | "Lainnya";
  message: string;
  rating?: number;
}

function toQueryString(query: TestimonialListQuery): string {
  const params = new URLSearchParams({
    page: String(query.page ?? 1),
    limit: String(query.limit ?? 20),
    order: query.order ?? "desc",
  });
  if (query.status) params.set("status", query.status);
  if (query.search?.trim()) params.set("search", query.search.trim());
  return params.toString();
}

export const testimonialsApi = {
  /** Public landing list (approved only). */
  listApproved: (query: TestimonialListQuery = {}, signal?: AbortSignal) =>
    get<Testimonial[]>(`/testimonials?${toQueryString(query)}`, { signal }),

  /** Public "Kirim Masukan" submission — stored as pending. */
  submit: (payload: TestimonialSubmission) =>
    post<Testimonial>("/testimonials", payload),

  /** Admin moderation list (all statuses). */
  adminList: (query: TestimonialListQuery, token?: string, signal?: AbortSignal) =>
    get<Testimonial[]>(`/admin/testimonials?${toQueryString(query)}`, {
      token,
      signal,
    }),

  update: (id: string, payload: { status?: TestimonialStatus }, token?: string) =>
    patch<Testimonial>(`/admin/testimonials/${id}`, payload, { token }),

  remove: (id: string, token?: string) =>
    del<{ id: string; deleted: true }>(`/admin/testimonials/${id}`, { token }),
};
