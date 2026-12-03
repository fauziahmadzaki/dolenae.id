import { z } from "zod";

const apiKeySchema = z
  .string()
  .trim()
  .min(20, "API key tidak valid")
  .max(200)
  .regex(/^[!-~]+$/, "API key harus berupa karakter ASCII tanpa spasi atau karakter kontrol");
const modelSchema = z.string().trim().min(3, "Pilih model").max(80);

export const updateAiSettingsSchema = z
  .object({
    apiKey: apiKeySchema.optional(),
    model: modelSchema.optional(),
  })
  .refine(
    (data) => data.apiKey !== undefined || data.model !== undefined,
    "Isi API key atau pilih model",
  );

export const testAiSchema = z.object({
  prompt: z.string().trim().max(500).optional(),
});

export const extractSimaksiBodySchema = z.object({
  text: z.string().trim().max(25000, "Teks maksimal 25.000 karakter").optional(),
  destinationName: z.string().trim().max(120).optional(),
});

