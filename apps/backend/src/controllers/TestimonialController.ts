import type { RequestHandler } from "express";
import { getValidated } from "../middleware/validate";
import { testimonialService } from "../services/TestimonialService";
import type {
  CreateTestimonialBody,
  TestimonialIdParams,
  TestimonialListQuery,
  UpdateTestimonialBody,
} from "../types/testimonial";
import { ok } from "../utils/response";

class TestimonialController {
  /** GET /api/testimonials — only approved entries (landing page). */
  listApproved: RequestHandler = async (req, res, next) => {
    try {
      const query = getValidated<TestimonialListQuery>(req, "query");
      const result = await testimonialService.listApproved(query);
      ok(res, result.items, result.meta);
    } catch (err) {
      next(err);
    }
  };

  /** POST /api/testimonials — public "Kirim Masukan" submission (pending). */
  submit: RequestHandler = async (req, res, next) => {
    try {
      const body = getValidated<CreateTestimonialBody>(req, "body");
      const created = await testimonialService.submit(body);
      ok(res, created, undefined, 201);
    } catch (err) {
      next(err);
    }
  };

  /** GET /api/admin/testimonials — all entries for moderation. */
  listAll: RequestHandler = async (req, res, next) => {
    try {
      const query = getValidated<TestimonialListQuery>(req, "query");
      const result = await testimonialService.listAll(query);
      ok(res, result.items, result.meta);
    } catch (err) {
      next(err);
    }
  };

  /** PATCH /api/admin/testimonials/:id — approve, reject, or edit. */
  update: RequestHandler = async (req, res, next) => {
    try {
      const params = getValidated<TestimonialIdParams>(req, "params");
      const body = getValidated<UpdateTestimonialBody>(req, "body");
      const updated = await testimonialService.update(params.id, body);
      ok(res, updated);
    } catch (err) {
      next(err);
    }
  };

  /** DELETE /api/admin/testimonials/:id */
  delete: RequestHandler = async (req, res, next) => {
    try {
      const params = getValidated<TestimonialIdParams>(req, "params");
      const result = await testimonialService.delete(params.id);
      ok(res, result);
    } catch (err) {
      next(err);
    }
  };
}

export const testimonialController = new TestimonialController();
