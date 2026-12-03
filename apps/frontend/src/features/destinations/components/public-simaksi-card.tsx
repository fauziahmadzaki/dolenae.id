import { BadgeCheck, ExternalLink } from "lucide-react";
import { getSafeHttpsHost, isSafePublicHttpsUrl } from "~/lib/url";
import { hasSimaksiInfo, type DestinationSimaksi } from "~/types/domain";

const rupiah = new Intl.NumberFormat("id-ID");

function formatVerifiedDate(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(date);
}

export function PublicSimaksiCard({
  simaksi,
}: {
  simaksi?: DestinationSimaksi | null;
}) {
  if (!simaksi || !hasSimaksiInfo(simaksi)) return null;

  const validUrl =
    simaksi.url && isSafePublicHttpsUrl(simaksi.url) ? simaksi.url : null;
  const host = validUrl ? getSafeHttpsHost(validUrl) : null;
  const verifiedLabel = simaksi.verifiedAt
    ? formatVerifiedDate(simaksi.verifiedAt)
    : null;

  return (
    <section
      aria-labelledby="simaksi-heading"
      className="space-y-4 rounded-2xl border border-hairline bg-canvas-subtle p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="simaksi-heading" className="text-xl font-bold text-ink">
          SIMAKSI &amp; Izin Masuk
        </h2>
        <span
          className={`rounded-full border border-hairline bg-surface px-3 py-1 text-xs font-semibold ${
            simaksi.required ? "text-accent" : "text-ink"
          }`}
        >
          {simaksi.required ? "Wajib SIMAKSI" : "Info Tiket & Izin"}
        </span>
      </div>

      <dl className="space-y-2.5 border-t border-hairline pt-4 text-sm text-body">
        {simaksi.provider && (
          <div className="flex justify-between gap-4">
            <dt>Pengelola</dt>
            <dd className="text-right font-semibold text-ink">
              {simaksi.provider}
            </dd>
          </div>
        )}
        {simaksi.feeWeekday != null && (
          <div className="flex justify-between gap-4">
            <dt>Tarif Hari Kerja (WNI)</dt>
            <dd className="text-right font-semibold text-ink">
              Rp {rupiah.format(simaksi.feeWeekday)}
            </dd>
          </div>
        )}
        {simaksi.feeWeekend != null && (
          <div className="flex justify-between gap-4">
            <dt>Tarif Akhir Pekan (WNI)</dt>
            <dd className="text-right font-semibold text-ink">
              Rp {rupiah.format(simaksi.feeWeekend)}
            </dd>
          </div>
        )}
        {simaksi.quotaInfo && (
          <div className="flex justify-between gap-4">
            <dt>Kuota</dt>
            <dd className="text-right font-semibold text-ink">
              {simaksi.quotaInfo}
            </dd>
          </div>
        )}
      </dl>

      {simaksi.requirements.length > 0 && (
        <div className="space-y-1.5 border-t border-hairline pt-3">
          <p className="text-xs font-semibold text-ink">Syarat Wajib</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-body">
            {simaksi.requirements.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {simaksi.notes && (
        <p className="border-t border-hairline pt-3 text-xs whitespace-pre-line text-body">
          {simaksi.notes}
        </p>
      )}

      {verifiedLabel && (
        <p className="flex items-center gap-1.5 text-xs text-body">
          <BadgeCheck aria-hidden className="size-4 shrink-0 text-success" />
          <span>Diverifikasi {verifiedLabel}</span>
        </p>
      )}

      {validUrl && host && (
        <div className="pt-1">
          <a
            href={validUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {verifiedLabel ? "Daftar / Cek SIMAKSI Resmi" : "Buka Tautan SIMAKSI"}
            <ExternalLink aria-hidden className="size-4" />
          </a>
          <p className="mt-2 text-center text-xs text-body">
            {verifiedLabel
              ? `Membuka situs resmi: ${host}`
              : `Membuka situs eksternal (belum diverifikasi): ${host}`}
          </p>
        </div>
      )}
    </section>
  );
}
