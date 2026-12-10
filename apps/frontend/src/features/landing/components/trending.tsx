import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { difficultyLabels } from "~/features/destinations/schema";
import {
  destinations as fallbackDestinations,
  type Destination as LandingDestination,
} from "~/features/landing/data";
import { get } from "~/lib/api/server";
import type { Destination as ApiDestination } from "~/types/domain";
import { DestinationCard } from "./destination-card";

const formatRupiah = (value: number) => `Rp ${value.toLocaleString("id-ID")}`;

function toCard(destination: ApiDestination): LandingDestination {
  const fee = destination.simaksi?.feeWeekend ?? destination.simaksi?.feeWeekday ?? null;
  const elevation =
    destination.elevationMeters !== null
      ? `${destination.elevationMeters.toLocaleString("id-ID")} mdpl`
      : null;
  const meta = [elevation, destination.location?.regency].filter(Boolean).join(" · ");

  return {
    name: destination.name,
    difficulty: difficultyLabels[destination.difficulty] as LandingDestination["difficulty"],
    meta: meta || (destination.tagline ?? ""),
    price: fee !== null ? formatRupiah(fee) : "",
    tag: fee !== null ? "HTM/weekend" : (destination.tags[0] ?? ""),
    image: destination.images?.[0],
    href: `/destinations/${destination.id}`,
  };
}

export async function Trending() {
  const result = await get<ApiDestination[]>(
    "/destinations?page=1&limit=3&sort=createdAt&order=desc",
  ).catch(() => null);

  const items =
    result?.data && result.data.length > 0
      ? result.data.map(toCard)
      : fallbackDestinations;

  return (
    <section id="destinations" className="bg-canvas py-24">
      <div className="mx-auto max-w-[1248px] px-6">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl leading-8 font-bold text-ink">
              Destinasi populer
            </h2>
            <p className="mt-1 text-body">
              Paling banyak dicari wisatawan minggu ini.
            </p>
          </div>
          <Link
            href="/destinations"
            className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-primary hover:underline"
          >
            Lihat semua <ChevronRight aria-hidden className="size-4" />
          </Link>
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          {items.map((d) => (
            <DestinationCard key={d.name} destination={d} />
          ))}
        </div>
      </div>
    </section>
  );
}
