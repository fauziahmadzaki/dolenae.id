import type { RequestHandler } from "express";
import { getValidated } from "../middleware/validate";
import { aiService } from "../services/ai/AiService";
import { geminiService } from "../services/ai/GeminiService";
import { simaksiExtractionService } from "../services/ai/SimaksiExtractionService";
import { settingsService } from "../services/SettingsService";
import type {
  AiItineraryBody,
  ExtractSimaksiBody,
  TestAiBody,
  UpdateAiSettingsBody,
} from "../types/ai";
import { AppError, UnauthorizedError, ValidationError } from "../utils/errors";
import { ok } from "../utils/response";

class AiController {
  private static readonly TEST_LIMIT_PER_MINUTE = 5;
  private static readonly EXTRACT_LIMIT_PER_MINUTE = 10;
  // Per-instance in-memory rate limit buckets; move to shared store if scaled across instances.
  private static readonly MAX_EXTRACT_BUCKETS = 1000;
  private static readonly testCalls = new Map<string, number[]>();
  private static readonly extractCalls = new Map<string, number[]>();

  private enforceRateLimit(
    store: Map<string, number[]>,
    userId: string,
    limit: number,
    code: string,
    message: string,
  ): void {
    const now = Date.now();
    if (store.size >= AiController.MAX_EXTRACT_BUCKETS) {
      for (const [key, timestamps] of store.entries()) {
        const active = timestamps.filter((ts) => now - ts < 60_000);
        if (active.length === 0) store.delete(key);
        else store.set(key, active);
      }
      while (store.size >= AiController.MAX_EXTRACT_BUCKETS && !store.has(userId)) {
        const oldestKey = store.keys().next().value;
        if (oldestKey === undefined) break;
        store.delete(oldestKey);
      }
    }

    const recent = (store.get(userId) ?? []).filter(
      (timestamp) => now - timestamp < 60_000,
    );
    if (recent.length >= limit) {
      throw new AppError(429, code, message);
    }
    recent.push(now);
    store.delete(userId);
    store.set(userId, recent);
  }

  private enforceTestRateLimit(userId: string): void {
    this.enforceRateLimit(
      AiController.testCalls,
      userId,
      AiController.TEST_LIMIT_PER_MINUTE,
      "AI_TEST_RATE_LIMITED",
      "Terlalu banyak test koneksi. Coba lagi sebentar.",
    );
  }

  /** Middleware rate limit ekstraksi SIMAKSI sebelum Multer memproses body. */
  enforceExtractRateLimitMiddleware: RequestHandler = (req, _res, next) => {
    try {
      if (!req.user) throw new UnauthorizedError();
      this.enforceRateLimit(
        AiController.extractCalls,
        req.user.id,
        AiController.EXTRACT_LIMIT_PER_MINUTE,
        "AI_EXTRACT_RATE_LIMITED",
        "Terlalu banyak permintaan ekstraksi SIMAKSI. Coba lagi sebentar.",
      );
      next();
    } catch (error) {
      next(error);
    }
  };

  /** GET /api/ai/options — filter values derived from the catalog. */
  options: RequestHandler = async (_req, res, next) => {
    try {
      ok(res, await aiService.getOptions());
    } catch (error) {
      next(error);
    }
  };

  /** POST /api/ai/itineraries — grounded itinerary for the signed-in user. */
  generate: RequestHandler = async (req, res, next) => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const body = getValidated<AiItineraryBody>(req, "body");
      const { refresh, ...input } = body;
      const result = await aiService.generate(req.user.id, input, {
        refresh,
      });
      ok(res, result);
    } catch (error) {
      next(error);
    }
  };

  /** GET /api/admin/ai/settings */
  getSettings: RequestHandler = async (_req, res, next) => {
    try {
      ok(res, await settingsService.getPublicAiSettings());
    } catch (error) {
      next(error);
    }
  };

  /** PUT /api/admin/ai/settings */
  updateSettings: RequestHandler = async (req, res, next) => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const body = getValidated<UpdateAiSettingsBody>(req, "body");
      const settings = await settingsService.saveAiSettings({
        apiKey: body.apiKey,
        model: body.model,
        updatedBy: req.user.id,
      });
      ok(res, settings);
    } catch (error) {
      next(error);
    }
  };

  /** GET /api/admin/ai/models */
  listModels: RequestHandler = async (_req, res, next) => {
    try {
      ok(res, await geminiService.listModels());
    } catch (error) {
      next(error);
    }
  };

  /** POST /api/admin/ai/test */
  test: RequestHandler = async (req, res, next) => {
    try {
      if (!req.user) throw new UnauthorizedError();
      this.enforceTestRateLimit(req.user.id);
      const body = getValidated<TestAiBody>(req, "body");
      const prompt =
        body.prompt?.trim() ||
        "Balas dengan satu kalimat singkat: koneksi berhasil.";
      ok(res, await geminiService.testConnection(prompt));
    } catch (error) {
      next(error);
    }
  };

  /** POST /api/admin/ai/extract-simaksi */
  extractSimaksi: RequestHandler = async (req, res, next) => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const body = getValidated<ExtractSimaksiBody>(req, "body");
      if (!req.file && !body.text?.trim()) {
        throw new ValidationError(
          "Unggah file dokumen (PDF/gambar/TXT) atau tempel teks informasi SIMAKSI",
        );
      }
      const result = await simaksiExtractionService.extract({
        file: req.file,
        text: body.text,
        destinationName: body.destinationName,
      });
      ok(res, result);
    } catch (error) {
      next(error);
    }
  };
}

export const aiController = new AiController();
