import type { RequestHandler } from "express";
import { appVersionQuerySchema } from "../schemas/app-version.schema";
import { appVersionService } from "../services/AppVersionService";
import { ok } from "../utils/response";

class AppVersionController {
  /** GET /api/app-version */
  get: RequestHandler = (req, res) => {
    const query = appVersionQuerySchema.parse(req.query);
    const result = appVersionService.getAppVersion(query);
    res.setHeader("Cache-Control", "no-store");
    ok(res, result);
  };
}

export const appVersionController = new AppVersionController();
