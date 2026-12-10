import { Router } from "express";
import { testimonialController } from "../controllers/TestimonialController";
import { authRequired, requireRole } from "../middleware/auth";
import { validate } from "../middleware/validate";
import {
  createTestimonialSchema,
  testimonialIdParamsSchema,
  testimonialListQuerySchema,
  updateTestimonialSchema,
} from "../schemas/testimonial.schema";

export const testimonialRouter = Router();

// Public: landing page reads approved entries, feedback form submits new ones.
testimonialRouter.get(
  "/",
  validate({ query: testimonialListQuerySchema }),
  testimonialController.listApproved,
);
testimonialRouter.post(
  "/",
  validate({ body: createTestimonialSchema }),
  testimonialController.submit,
);

export const adminTestimonialRouter = Router();

adminTestimonialRouter.use(authRequired, requireRole("admin"));

adminTestimonialRouter.get(
  "/",
  validate({ query: testimonialListQuerySchema }),
  testimonialController.listAll,
);
adminTestimonialRouter.patch(
  "/:id",
  validate({ params: testimonialIdParamsSchema, body: updateTestimonialSchema }),
  testimonialController.update,
);
adminTestimonialRouter.delete(
  "/:id",
  validate({ params: testimonialIdParamsSchema }),
  testimonialController.delete,
);
