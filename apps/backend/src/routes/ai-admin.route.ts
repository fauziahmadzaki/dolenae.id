import { Router, type RequestHandler } from "express";
import multer from "multer";
import { AppConfig } from "../config/AppConfig";
import { aiController } from "../controllers/AiController";
import {
  extractSimaksiBodySchema,
  testAiSchema,
  updateAiSettingsSchema,
} from "../schemas/ai-admin.schema";
import { authRequired, requireRole } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { AppError } from "../utils/errors";

const maxBytes = AppConfig.load().maxUploadMb * 1024 * 1024;

const simaksiUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxBytes,
    files: 1,
    fields: 10,
    fieldSize: 64 * 1024,
  },
});

const optionalMultipartUpload: RequestHandler = (req, res, next) => {
  if (!req.is("multipart/form-data")) {
    next();
    return;
  }

  simaksiUpload.single("file")(req, res, (err) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? `Ukuran file maksimal ${AppConfig.load().maxUploadMb} MB`
          : err.message;
      next(new AppError(422, "UPLOAD_ERROR", message));
      return;
    }
    next(err);
  });
};

export const aiAdminRouter = Router();

aiAdminRouter.use(authRequired, requireRole("admin"));

aiAdminRouter.get("/settings", aiController.getSettings);
aiAdminRouter.put(
  "/settings",
  validate({ body: updateAiSettingsSchema }),
  aiController.updateSettings,
);
aiAdminRouter.get("/models", aiController.listModels);
aiAdminRouter.post(
  "/test",
  validate({ body: testAiSchema }),
  aiController.test,
);
aiAdminRouter.post(
  "/extract-simaksi",
  aiController.enforceExtractRateLimitMiddleware,
  optionalMultipartUpload,
  validate({ body: extractSimaksiBodySchema }),
  aiController.extractSimaksi,
);
