import { z } from "zod";
import { paginationSchema } from "../utils/pagination";

export const testimonialStatusValues = ["pending", "approved", "rejected"] as const;
export const testimonialCategoryValues = ["Bug", "Saran", "Konten", "Lainnya"] as const;

export const testimonialListQuerySchema = paginationSchema.extend({
  status: z.enum(testimonialStatusValues).optional(),
});

/** Public submission from the "Kirim Masukan" form. */
export const createTestimonialSchema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(120),
  email: z.string().trim().email("Email tidak valid").max(160).optional(),
  role: z.string().trim().max(120).optional(),
  category: z.enum(testimonialCategoryValues).optional(),
  message: z
    .string()
    .trim()
    .min(10, "Cerita minimal 10 karakter")
    .max(2000, "Cerita maksimal 2000 karakter"),
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

export const updateTestimonialSchema = z
  .object({
    status: z.enum(testimonialStatusValues).optional(),
    role: z.string().trim().max(120).nullable().optional(),
    name: z.string().trim().min(2).max(120).optional(),
    message: z.string().trim().min(10).max(2000).optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    "Setidaknya satu field harus diisi untuk update",
  );

export const testimonialIdParamsSchema = z.object({
  id: z.string().uuid("ID testimoni harus berupa format UUID yang valid"),
});
