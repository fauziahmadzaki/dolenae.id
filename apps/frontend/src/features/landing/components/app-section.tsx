import Link from "next/link";
import {
  BatteryFull,
  Download,
  ListChecks,
  MapPin,
  MountainSnow,
  Route,
  Signal,
  Wifi,
} from "lucide-react";

const features = [
  {
    Icon: MountainSnow,
    title: "Katalog destinasi",
    text: "Info elevasi, akses, dan musim terbaik — tetap terbaca walau sinyal hilang.",
  },
  {
    Icon: Route,
    title: "Rencana perjalanan",
    text: "Susun itinerary, pilih fasilitas sekitar basecamp, dan atur durasi kunjungan.",
  },
  {
    Icon: ListChecks,
    title: "Checklist persiapan",
    text: "Daftar perlengkapan per destinasi, bisa dicentang dan disimpan di perangkat.",
  },
  {
    Icon: MapPin,
    title: "Peta & fasilitas",
    text: "Lokasi basecamp, penginapan, transport, dan tempat makan dalam satu peta.",
  },
];

export function AppSection() {
  return (
    <section id="app" className="bg-canvas-subtle py-24">
      <div className="mx-auto grid max-w-[1248px] items-center gap-14 px-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:gap-20">
        <div className="order-2 mx-auto w-full max-w-[320px] lg:order-1">
          <div className="relative">
          <div className="rounded-[44px] border-[10px] border-ink bg-ink shadow-xl">
            <div className="relative overflow-hidden rounded-[34px] bg-surface">
              <div className="relative flex h-9 items-center justify-between px-5 text-[11px] font-semibold text-ink">
                <span>09:41</span>
                <div
                  aria-hidden
                  className="absolute top-1.5 left-1/2 h-[22px] w-[86px] -translate-x-1/2 rounded-full bg-ink"
                >
                  <span className="absolute top-1/2 right-2 size-2 -translate-y-1/2 rounded-full bg-ink/80 ring-1 ring-white/10" />
                </div>
                <div className="flex items-center gap-1.5">
                  <Signal aria-hidden className="size-3.5" strokeWidth={2.5} />
                  <Wifi aria-hidden className="size-3.5" strokeWidth={2.5} />
                  <BatteryFull aria-hidden className="size-4" strokeWidth={1.75} />
                </div>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/public/app-preview.png"
                alt="Tampilan aplikasi Dolenae di ponsel"
                loading="lazy"
                className="aspect-[390/844] w-full object-cover object-top"
              />
              <div
                aria-hidden
                className="absolute bottom-1.5 left-1/2 h-1 w-24 -translate-x-1/2 rounded-full bg-ink/70"
              />
            </div>
          </div>
          </div>
        </div>

        <div className="order-1 flex flex-col items-start gap-5 lg:order-2">
          <span className="text-[11px] leading-[14px] font-semibold text-primary">
            APLIKASI MOBILE
          </span>
          <h2 className="font-display text-2xl leading-8 font-bold text-ink md:text-3xl md:leading-10">
            Bawa Dolenae ke jalur pendakian
          </h2>
          <p className="max-w-[560px] text-body">
            Semua yang kamu siapkan di web ikut ke ponsel: katalog destinasi,
            rencana perjalanan, checklist perlengkapan, sampai fasilitas di
            sekitar basecamp. Data tersimpan di perangkat, jadi tetap bisa
            dibuka saat sinyal menipis.
          </p>

          <div className="mt-1 grid w-full gap-3 sm:grid-cols-2">
            {features.map(({ Icon, title, text }) => (
              <div
                key={title}
                className="flex items-start gap-3 rounded-xl border border-hairline bg-surface p-4"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-canvas-subtle text-primary">
                  <Icon aria-hidden className="size-4" />
                </span>
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-semibold text-ink">{title}</span>
                  <span className="text-sm leading-5 text-body">{text}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Link
              href="/downloads/dolenae-0.1.3.apk"
              download
              className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
            >
              <Download aria-hidden className="size-4" />
              Unduh aplikasi (.apk)
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
