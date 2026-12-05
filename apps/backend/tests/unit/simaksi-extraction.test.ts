import { beforeEach, describe, expect, it, vi } from "vitest";
import { settingsService } from "../../src/services/SettingsService";
import { simaksiExtractionService } from "../../src/services/ai/SimaksiExtractionService";

function makeMulterFile(
  buffer: Buffer,
  mimetype: string,
  originalname = "doc.bin",
): Express.Multer.File {
  return {
    fieldname: "file",
    originalname,
    encoding: "7bit",
    mimetype,
    size: buffer.length,
    buffer,
    destination: "",
    filename: "",
    path: "",
    stream: null as never,
  };
}

describe("SimaksiExtractionService", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(settingsService, "getGeminiConfig").mockResolvedValue({
      apiKey: "AIzaSyTestKey12345678901234567890",
      model: "gemini-3.5-flash-lite",
    });
  });

  it("rejects empty input", async () => {
    await expect(simaksiExtractionService.extract({})).rejects.toMatchObject({
      statusCode: 422,
    });
  });

  it("rejects invalid PDF magic bytes", async () => {
    const file = makeMulterFile(
      Buffer.from("MZ-fake-executable", "utf8"),
      "application/pdf",
      "fake.pdf",
    );
    await expect(
      simaksiExtractionService.extract({ file }),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("rejects invalid image magic bytes", async () => {
    const file = makeMulterFile(
      Buffer.from("not-a-real-png-header-at-all", "utf8"),
      "image/png",
      "fake.png",
    );
    await expect(
      simaksiExtractionService.extract({ file }),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("rejects text/plain with NUL bytes", async () => {
    const file = makeMulterFile(
      Buffer.from([0x41, 0x00, 0x42]),
      "text/plain",
      "bad.txt",
    );
    await expect(
      simaksiExtractionService.extract({ file }),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("rejects when Gemini API key is not configured", async () => {
    vi.spyOn(settingsService, "getGeminiConfig").mockResolvedValue({
      apiKey: "",
      model: "gemini-3.5-flash-lite",
    });
    await expect(
      simaksiExtractionService.extract({ text: "Info SIMAKSI Bromo" }),
    ).rejects.toMatchObject({
      statusCode: 422,
      message: expect.stringContaining("API key Gemini"),
    });
  });

  it("sanitizes Gemini JSON, strips code fences, and drops non-HTTPS URLs", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: `\`\`\`json
{
  "required": true,
  "url": "http://insecure.example.com/simaksi",
  "provider": "Balai Besar TNBTS",
  "feeWeekday": 29000,
  "feeWeekend": 34000,
  "quotaInfo": "Kuota 2500/hari",
  "requirements": ["KTP asli", "ktp asli", "Surat sehat"],
  "notes": "WNA Rp 220.000",
  "confidence": "high",
  "warnings": ["Cek kuota H-1"]
}
\`\`\``,
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const pdfFile = makeMulterFile(
      Buffer.from("%PDF-1.4\n%test\n", "ascii"),
      "application/pdf",
      "edaran.pdf",
    );

    const result = await simaksiExtractionService.extract({
      file: pdfFile,
      destinationName: "Gunung Bromo",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.extracted.required).toBe(true);
    expect(result.extracted.url).toBeNull();
    expect(result.extracted.provider).toBe("Balai Besar TNBTS");
    expect(result.extracted.feeWeekday).toBe(29000);
    expect(result.extracted.feeWeekend).toBe(34000);
    expect(result.extracted.requirements).toEqual(["KTP asli", "Surat sehat"]);
    expect(result.confidence).toBe("high");
    expect(result.warnings.some((w) => w.includes("non-HTTPS"))).toBe(true);
    expect(result.model).toBe("gemini-3.5-flash-lite");
  });

  it("rejects high-bit spoofed PDF and WebP signatures", async () => {
    const spoofedPdf = makeMulterFile(
      Buffer.from([0xa5, 0xd0, 0xc4, 0xc6, 0xad, 0x31, 0x2e, 0x34]),
      "application/pdf",
      "spoof.pdf",
    );
    await expect(
      simaksiExtractionService.extract({ file: spoofedPdf }),
    ).rejects.toMatchObject({ statusCode: 422 });

    const spoofedWebp = makeMulterFile(
      Buffer.from([0xd2, 0xc9, 0xc6, 0xc6, 0, 0, 0, 0, 0xd7, 0xc5, 0xc2, 0xd0]),
      "image/webp",
      "spoof.webp",
    );
    await expect(
      simaksiExtractionService.extract({ file: spoofedWebp }),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("rejects API key containing newline without calling fetch and does not leak fetch error secrets", async () => {
    vi.spyOn(settingsService, "getGeminiConfig").mockResolvedValueOnce({
      apiKey: "AIzaSyTestKey1234567890\nX-Injected: bad",
      model: "gemini-3.5-flash-lite",
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(
      simaksiExtractionService.extract({ text: "Info SIMAKSI" }),
    ).rejects.toMatchObject({ statusCode: 422 });
    expect(fetchSpy).not.toHaveBeenCalled();

    vi.spyOn(settingsService, "getGeminiConfig").mockResolvedValueOnce({
      apiKey: "AIzaSyTestKey12345678901234567890",
      model: "gemini-3.5-flash-lite",
    });
    fetchSpy.mockRejectedValueOnce(
      new Error("invalid header x-goog-api-key=SUPER_SECRET_LEAK"),
    );

    let caught: unknown;
    try {
      await simaksiExtractionService.extract({ text: "Info SIMAKSI" });
    } catch (err) {
      caught = err;
    }
    expect(caught).toMatchObject({
      statusCode: 502,
      code: "AI_EXTRACTION_FAILED",
    });
    expect(JSON.stringify(caught)).not.toContain("SUPER_SECRET_LEAK");
    expect((caught as Error).cause).toBeUndefined();
  });

  it("drops Gemini URL longer than 500 characters before truncation with warning", async () => {
    const overLongUrl = `https://booking.bromotenggersemeru.org/${"a".repeat(480)}`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      required: true,
                      url: overLongUrl,
                      provider: "BBTNBTS",
                      feeWeekday: 29000,
                      feeWeekend: 34000,
                      quotaInfo: null,
                      requirements: [],
                      notes: null,
                      confidence: "high",
                      warnings: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const result = await simaksiExtractionService.extract({
      text: "Info SIMAKSI Bromo",
    });
    expect(result.extracted.url).toBeNull();
    expect(result.warnings.some((w) => w.includes("non-HTTPS"))).toBe(true);
  });

  it("maps body-read timeout during response.json() to 504 AI_EXTRACTION_TIMEOUT", async () => {
    const timeoutErr = new Error("body timeout");
    timeoutErr.name = "TimeoutError";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => {
        throw timeoutErr;
      },
    } as unknown as Response);

    await expect(
      simaksiExtractionService.extract({ text: "Info SIMAKSI" }),
    ).rejects.toMatchObject({
      statusCode: 504,
      code: "AI_EXTRACTION_TIMEOUT",
    });
  });
});
