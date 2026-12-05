import { z } from "zod";

export const appVersionQuerySchema = z.object({
  platform: z.enum(["android", "ios"]).default("android"),
  currentBuild: z
    .string()
    .regex(/^[1-9]\d{0,8}$/, "currentBuild harus bilangan bulat positif")
    .transform((value) => Number(value))
    .optional(),
  currentVersion: z
    .string()
    .trim()
    .regex(/^\d+\.\d+\.\d+$/, "currentVersion harus berformat semver x.y.z")
    .optional(),
});
