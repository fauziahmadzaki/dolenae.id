import Link from "next/link";
import { MountainSnow } from "lucide-react";
import { cn } from "~/lib/cn";
import { difficultyStyles, type Destination } from "~/features/landing/data";

export function DestinationCard({ destination: d }: { destination: Destination }) {
  const body = (
    <article className="h-full overflow-hidden rounded-2xl border border-hairline bg-canvas-subtle shadow-sm transition-shadow hover:shadow-md">
      {d.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={d.image}
          alt={d.name}
          loading="lazy"
          className="h-[200px] w-full bg-canvas object-cover"
        />
      ) : (
        <div className="flex h-[200px] items-center justify-center bg-canvas">
          <MountainSnow aria-hidden className="size-10 text-primary" strokeWidth={1.5} />
        </div>
      )}
      <div className="flex flex-col gap-2 p-5 justify-between">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-xl leading-7 font-bold text-ink">{d.name}</h3>
          <span
            className={cn(
              "shrink-0 rounded-full px-3 py-1 text-xs font-semibold",
              difficultyStyles[d.difficulty],
            )}
          >
            {d.difficulty}
          </span>
        </div>
        <p className="text-sm text-body">{d.meta}</p>
        {(d.price || d.tag) && (
          <div className="mt-1 flex items-center justify-between">
            <span className="text-sm font-semibold text-primary">{d.price}</span>
            {/* <span className="text-xs text-body">{d.tag}</span> */}
          </div>
        )}
      </div>
    </article>
  );

  return d.href ? (
    <Link href={d.href} className="block h-full">
      {body}
    </Link>
  ) : (
    body
  );
}
