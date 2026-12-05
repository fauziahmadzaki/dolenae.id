"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  ExternalLink,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { extractUnauthorizedToken } from "~/features/auth/utils/session-query";
import { getSafeHttpsHost, isSafePublicHttpsUrl } from "~/lib/url";
import type {
  SimaksiExtractionDraft,
  SimaksiExtractionResult,
} from "~/types/domain";
import { extractSimaksi } from "../../api/destinations";
import { Field, textareaClass } from "../form-field";
import type { StepProps } from "./types";

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
]);
const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".txt"];

const rupiah = new Intl.NumberFormat("id-ID");

const CONFIDENCE_META: Record<
  SimaksiExtractionResult["confidence"],
  { label: string; className: string }
> = {
  high: {
    label: "Keyakinan Tinggi",
    className: "bg-canvas-subtle text-success border-hairline",
  },
  medium: {
    label: "Keyakinan Sedang",
    className: "bg-canvas-subtle text-warning border-hairline",
  },
  low: {
    label: "Keyakinan Rendah",
    className: "bg-canvas-subtle text-danger border-hairline",
  },
};

function formatWib(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(date)} WIB`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isAllowedFile(file: File): boolean {
  if (file.type && ALLOWED_MIME_TYPES.has(file.type)) return true;
  const lower = file.name.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

interface SimaksiStepProps extends StepProps {
  token?: string | null;
  onApplyDraft: (draft: SimaksiExtractionDraft) => void;
  onUnauthorized?: (failedToken: string) => void;
}

export function SimaksiStep({
  values,
  errors,
  set,
  token,
  onApplyDraft,
  onUnauthorized,
}: SimaksiStepProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [draftResult, setDraftResult] =
    useState<SimaksiExtractionResult | null>(null);

  const trimmedUrl = values.simaksiUrl.trim();
  const urlValid = trimmedUrl !== "" && isSafePublicHttpsUrl(trimmedUrl);
  const safeHost = trimmedUrl ? getSafeHttpsHost(trimmedUrl) : null;

  const needsGeminiKeySetup = Boolean(
    extractError &&
      /api key gemini|pengaturan integrasi/i.test(extractError),
  );

  const handleFileChange = (file: File | null) => {
    setExtractError(null);
    setDraftResult(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!isAllowedFile(file)) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setExtractError(
        "Format file harus PDF, JPG, PNG, WebP, atau TXT.",
      );
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setExtractError("Ukuran file maksimal 4 MB.");
      return;
    }
    setSelectedFile(file);
  };

  const clearFile = () => {
    setSelectedFile(null);
    setDraftResult(null);
    setExtractError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleExtract = async () => {
    if (!selectedFile && !rawText.trim()) return;
    setExtracting(true);
    setExtractError(null);
    setDraftResult(null);
    try {
      const result = await extractSimaksi(
        {
          file: selectedFile,
          text: rawText,
          destinationName: values.name.trim() || undefined,
        },
        token ?? undefined,
      );
      setDraftResult(result.data);
    } catch (error) {
      const failedToken = extractUnauthorizedToken(error) ?? token;
      if (extractUnauthorizedToken(error) && failedToken && onUnauthorized) {
        onUnauthorized(failedToken);
        return;
      }
      setExtractError(
        error instanceof Error
          ? error.message
          : "Gagal mengekstrak informasi SIMAKSI.",
      );
    } finally {
      setExtracting(false);
    }
  };

  const badge = draftResult ? CONFIDENCE_META[draftResult.confidence] : null;

  return (
    <div className="space-y-6">
      {/* Kartu A: Ekstraksi Gemini AI */}
      <section
        aria-labelledby="gemini-simaksi-heading"
        className="space-y-4 rounded-2xl border border-hairline bg-canvas-subtle p-5"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-hairline bg-surface text-accent">
            <Sparkles aria-hidden className="size-4" />
          </span>
          <div>
            <h3
              id="gemini-simaksi-heading"
              className="text-base font-semibold text-ink"
            >
              Ekstrak Data SIMAKSI dari Dokumen (Gemini AI)
            </h3>
            <p className="text-sm text-body">
              Unggah surat edaran resmi atau tempel teks pengumuman untuk
              mengisi formulir otomatis sebagai draf.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-dashed border-border-strong bg-surface p-4">
            <label
              htmlFor="simaksi-doc-file"
              className="block text-sm font-semibold text-ink"
            >
              Unggah File (PDF / Gambar / TXT, maks 4 MB)
            </label>
            <input
              ref={fileInputRef}
              id="simaksi-doc-file"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,.txt"
              disabled={extracting}
              onChange={(event) =>
                handleFileChange(event.target.files?.[0] ?? null)
              }
              className="block w-full text-xs text-body file:mr-3 file:rounded-full file:border file:border-hairline file:bg-canvas-subtle file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-surface-2 disabled:opacity-50"
            />
            {selectedFile ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-canvas-subtle px-3 py-2 text-xs text-ink">
                <span className="flex min-w-0 items-center gap-2 truncate">
                  <FileText aria-hidden className="size-4 shrink-0 text-primary" />
                  <span className="truncate font-medium">
                    {selectedFile.name}
                  </span>
                  <span className="shrink-0 text-body">
                    ({formatFileSize(selectedFile.size)})
                  </span>
                </span>
                <button
                  type="button"
                  disabled={extracting}
                  onClick={clearFile}
                  className="inline-flex shrink-0 items-center gap-1 font-semibold text-danger hover:underline disabled:opacity-50"
                >
                  <Trash2 aria-hidden className="size-3.5" />
                  Hapus File
                </button>
              </div>
            ) : (
              <p className="text-xs text-body">
                Mendukung PDF surat edaran, foto papan tarif (JPG/PNG/WebP),
                atau berkas TXT.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="simaksi-raw-text"
              className="block text-sm font-semibold text-ink"
            >
              Tempel Teks Surat Edaran
            </label>
            <textarea
              id="simaksi-raw-text"
              rows={5}
              maxLength={25000}
              disabled={extracting}
              value={rawText}
              onChange={(event) => {
                setRawText(event.target.value);
                setDraftResult(null);
                setExtractError(null);
              }}
              placeholder="Tempel pengumuman resmi tarif, kuota, link SIMAKSI, atau syarat pendakian di sini…"
              className={`${textareaClass} bg-surface`}
            />
            <p className="text-right text-xs text-body">
              {rupiah.format(rawText.length)} / 25.000 karakter
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={extracting || (!selectedFile && !rawText.trim())}
            onClick={handleExtract}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {extracting ? (
              <Loader2 aria-hidden className="size-4 animate-spin" />
            ) : (
              <Sparkles aria-hidden className="size-4" />
            )}
            Ekstrak dengan Gemini AI
          </button>

          {extracting && (
            <p
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 text-sm text-body"
            >
              Mengekstrak info SIMAKSI…
            </p>
          )}
        </div>

        {extractError && (
          <div
            role="alert"
            className="space-y-2 rounded-xl border border-danger/40 bg-surface p-4 text-sm text-danger"
          >
            <p>{extractError}</p>
            {needsGeminiKeySetup && (
              <Link
                href="/admin/pengaturan/integrasi"
                className="inline-block font-semibold text-primary underline"
              >
                Atur API Key Gemini di Pengaturan Integrasi
              </Link>
            )}
          </div>
        )}

        {draftResult && badge && (
          <div className="space-y-3 rounded-xl border border-border-strong bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">
                Pratinjau Draf AI (belum disimpan)
              </p>
              <span
                className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${badge.className}`}
              >
                {badge.label}
              </span>
            </div>

            {draftResult.warnings.length > 0 && (
              <div className="border-l-4 border-warning bg-canvas-subtle p-3 text-xs text-ink">
                <ul className="list-disc space-y-1 pl-4">
                  {draftResult.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-body">Wajib SIMAKSI</dt>
                <dd className="font-semibold text-ink">
                  {draftResult.extracted.required ? "Ya, wajib" : "Tidak / Opsional"}
                </dd>
              </div>
              <div>
                <dt className="text-body">Pengelola</dt>
                <dd className="font-semibold text-ink">
                  {draftResult.extracted.provider ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-body">Link Portal Resmi</dt>
                <dd className="break-all font-semibold text-ink">
                  {draftResult.extracted.url ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-body">Tarif WNI (Weekday / Weekend)</dt>
                <dd className="font-semibold text-ink">
                  {draftResult.extracted.feeWeekday != null
                    ? `Rp ${rupiah.format(draftResult.extracted.feeWeekday)}`
                    : "—"}{" "}
                  /{" "}
                  {draftResult.extracted.feeWeekend != null
                    ? `Rp ${rupiah.format(draftResult.extracted.feeWeekend)}`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-body">Kuota & Booking</dt>
                <dd className="font-semibold text-ink">
                  {draftResult.extracted.quotaInfo ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-body">Syarat Wajib</dt>
                <dd className="font-semibold text-ink">
                  {draftResult.extracted.requirements.length} item
                </dd>
              </div>
              {draftResult.extracted.notes && (
                <div className="sm:col-span-2">
                  <dt className="text-body">Catatan</dt>
                  <dd className="whitespace-pre-line font-medium text-ink">
                    {draftResult.extracted.notes}
                  </dd>
                </div>
              )}
            </dl>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onApplyDraft(draftResult.extracted)}
                className="min-h-11 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Terapkan ke Formulir
              </button>
              <button
                type="button"
                onClick={() => setDraftResult(null)}
                className="min-h-11 rounded-full border border-hairline bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-canvas-subtle"
              >
                Tutup Pratinjau
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Kartu B: Form Manual SIMAKSI */}
      <section
        aria-labelledby="manual-simaksi-heading"
        className="space-y-5 rounded-2xl border border-hairline bg-surface p-6"
      >
        <h3
          id="manual-simaksi-heading"
          className="text-base font-semibold text-ink"
        >
          Detail SIMAKSI & Portal Resmi
        </h3>

        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
          <input
            type="checkbox"
            checked={values.simaksiRequired}
            onChange={(event) => set("simaksiRequired", event.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          Destinasi ini mewajibkan SIMAKSI / izin masuk resmi
        </label>

        <Field
          label="Link Portal Resmi (https://)"
          htmlFor="simaksi-url"
          optional
          error={errors.simaksiUrl}
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="simaksi-url"
              type="url"
              maxLength={500}
              placeholder="https://booking.contoh.go.id/..."
              aria-invalid={Boolean(errors.simaksiUrl)}
              aria-describedby={
                errors.simaksiUrl ? "simaksi-url-error" : undefined
              }
              value={values.simaksiUrl}
              onChange={(event) => set("simaksiUrl", event.target.value)}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={!urlValid}
              onClick={() => {
                if (urlValid) {
                  window.open(trimmedUrl, "_blank", "noopener,noreferrer");
                }
              }}
              className="min-h-11 shrink-0"
            >
              <ExternalLink aria-hidden className="size-4" />
              Uji Tautan
            </Button>
          </div>
          {trimmedUrl !== "" && !errors.simaksiUrl && (
            <p
              className={`text-xs ${safeHost ? "text-body" : "text-danger"}`}
            >
              {safeHost
                ? `Tujuan domain: ${safeHost}`
                : "Gunakan tautan HTTPS publik yang valid (tanpa localhost/IP lokal)."}
            </p>
          )}
        </Field>

        <Field
          label="Pengelola"
          htmlFor="simaksi-provider"
          optional
          error={errors.simaksiProvider}
        >
          <Input
            id="simaksi-provider"
            maxLength={160}
            placeholder="Balai Besar TNBTS / Perhutani KPH..."
            aria-invalid={Boolean(errors.simaksiProvider)}
            aria-describedby={
              errors.simaksiProvider ? "simaksi-provider-error" : undefined
            }
            value={values.simaksiProvider}
            onChange={(event) => set("simaksiProvider", event.target.value)}
          />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Tarif Hari Kerja WNI (Rp)"
            htmlFor="simaksi-fee-weekday"
            optional
            error={errors.simaksiFeeWeekday}
          >
            <Input
              id="simaksi-fee-weekday"
              type="number"
              min={0}
              step={1000}
              placeholder="29000"
              aria-invalid={Boolean(errors.simaksiFeeWeekday)}
              aria-describedby={
                errors.simaksiFeeWeekday
                  ? "simaksi-fee-weekday-error"
                  : undefined
              }
              value={values.simaksiFeeWeekday}
              onChange={(event) =>
                set("simaksiFeeWeekday", event.target.value)
              }
            />
          </Field>

          <Field
            label="Tarif Akhir Pekan WNI (Rp)"
            htmlFor="simaksi-fee-weekend"
            optional
            error={errors.simaksiFeeWeekend}
          >
            <Input
              id="simaksi-fee-weekend"
              type="number"
              min={0}
              step={1000}
              placeholder="34000"
              aria-invalid={Boolean(errors.simaksiFeeWeekend)}
              aria-describedby={
                errors.simaksiFeeWeekend
                  ? "simaksi-fee-weekend-error"
                  : undefined
              }
              value={values.simaksiFeeWeekend}
              onChange={(event) =>
                set("simaksiFeeWeekend", event.target.value)
              }
            />
          </Field>
        </div>

        <Field
          label="Info Kuota & Booking"
          htmlFor="simaksi-quota"
          optional
          error={errors.simaksiQuotaInfo}
        >
          <Input
            id="simaksi-quota"
            maxLength={240}
            placeholder="Kuota 600 pendaki/hari · booking H-3"
            aria-invalid={Boolean(errors.simaksiQuotaInfo)}
            aria-describedby={
              errors.simaksiQuotaInfo ? "simaksi-quota-error" : undefined
            }
            value={values.simaksiQuotaInfo}
            onChange={(event) => set("simaksiQuotaInfo", event.target.value)}
          />
        </Field>

        <Field
          label="Syarat Wajib"
          htmlFor="simaksi-requirements"
          optional
          hint="Tulis 1 syarat per baris (maksimal 20 syarat)."
          error={errors.simaksiRequirements}
        >
          <textarea
            id="simaksi-requirements"
            rows={4}
            aria-invalid={Boolean(errors.simaksiRequirements)}
            aria-describedby={
              errors.simaksiRequirements
                ? "simaksi-requirements-error"
                : "simaksi-requirements-hint"
            }
            value={values.simaksiRequirements}
            onChange={(event) =>
              set("simaksiRequirements", event.target.value)
            }
            placeholder={"KTP / identitas asli\nSurat keterangan sehat"}
            className={textareaClass}
          />
        </Field>

        <Field
          label="Catatan Tambahan"
          htmlFor="simaksi-notes"
          optional
          error={errors.simaksiNotes}
        >
          <textarea
            id="simaksi-notes"
            rows={3}
            maxLength={2000}
            aria-invalid={Boolean(errors.simaksiNotes)}
            aria-describedby={
              errors.simaksiNotes ? "simaksi-notes-error" : undefined
            }
            value={values.simaksiNotes}
            onChange={(event) => set("simaksiNotes", event.target.value)}
            placeholder="Mis. tarif WNA, jam loket, atau ketentuan surat sehat."
            className={textareaClass}
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={values.simaksiVerified}
              onChange={(event) => {
                const checked = event.target.checked;
                set("simaksiVerified", checked);
                set(
                  "simaksiVerifiedAt",
                  checked ? new Date().toISOString() : "",
                );
              }}
              className="h-4 w-4 accent-primary"
            />
            Tandai data SIMAKSI terverifikasi
          </label>

          {values.simaksiVerified && values.simaksiVerifiedAt ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
              <BadgeCheck aria-hidden className="size-4" />
              Terakhir diverifikasi: {formatWib(values.simaksiVerifiedAt)}
            </span>
          ) : (
            <span className="text-xs text-body">Belum diverifikasi</span>
          )}
        </div>
      </section>
    </div>
  );
}
