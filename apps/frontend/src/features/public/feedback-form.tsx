"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Star } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { testimonialsApi } from "~/features/testimonials/api";
import { cn } from "~/lib/cn";

const categories = ["Bug", "Saran", "Konten", "Lainnya"] as const;

type Category = (typeof categories)[number];

export function FeedbackForm() {
  const [rating, setRating] = useState(5);
  const [category, setCategory] = useState<Category>("Saran");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  if (state === "sent") {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-hairline bg-surface p-6 sm:p-8">
        <CheckCircle2 className="size-8 text-success" />
        <h2 className="font-display text-xl font-bold text-ink">
          Masukanmu sudah kami terima
        </h2>
        <p className="text-sm text-body">
          Tim admin akan meninjaunya. Kalau isinya layak dibagikan, ceritamu
          bisa muncul di bagian &ldquo;Kata mereka&rdquo; pada landing page.
        </p>
        <Button variant="secondary" onClick={() => setState("idle")}>
          Kirim masukan lain
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-5 rounded-xl border border-hairline bg-surface p-6 sm:p-8"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const name = String(data.get("name")).trim();
        const email = String(data.get("email")).trim();
        const message = String(data.get("message")).trim();

        if (!message) {
          const field = form.elements.namedItem("message") as HTMLTextAreaElement;
          field.setCustomValidity("Tulis detail masukanmu.");
          field.reportValidity();
          return;
        }

        setState("sending");
        try {
          await testimonialsApi.submit({
            name,
            email: email || undefined,
            category,
            message,
            rating,
          });
          form.reset();
          setRating(5);
          setCategory("Saran");
          setState("sent");
        } catch {
          setState("error");
        }
      }}
    >
      <fieldset>
        <legend className="mb-3 text-sm font-semibold text-ink">Kategori</legend>
        <div className="flex flex-wrap gap-2">
          {categories.map((item) => (
            <label key={item} className="cursor-pointer">
              <input
                type="radio"
                name="category"
                value={item}
                checked={category === item}
                onChange={() => setCategory(item)}
                className="peer sr-only"
              />
              <span className="inline-flex rounded-full border border-hairline px-4 py-2 text-sm peer-checked:border-primary peer-checked:bg-primary peer-checked:text-on-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary">
                {item}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-3 text-sm font-semibold text-ink">
          Nama
          <Input
            name="name"
            placeholder="Nama atau inisial"
            required
            minLength={2}
            maxLength={120}
          />
        </label>
        <label className="grid gap-3 text-sm font-semibold text-ink">
          Email <span className="font-normal text-body">(opsional)</span>
          <Input name="email" type="email" placeholder="nama@email.com" maxLength={160} />
        </label>
      </div>

      <label className="grid gap-3 text-sm font-semibold text-ink">
        Masukan
        <textarea
          name="message"
          placeholder="Ceritakan pengalamanmu memakai Dolenae, atau tulis saranmu..."
          required
          minLength={10}
          maxLength={2000}
          onInput={(event) => event.currentTarget.setCustomValidity("")}
          className="min-h-35 rounded-md border border-hairline bg-canvas-subtle p-3.5 font-normal focus-visible:outline-2 focus-visible:outline-primary"
        />
      </label>

      <fieldset>
        <legend className="text-sm font-semibold text-ink">Penilaian</legend>
        <div className="flex">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className="cursor-pointer">
              <input
                className="peer sr-only"
                type="radio"
                name="rating"
                aria-label={`${value} dari 5 bintang`}
                checked={rating === value}
                onChange={() => setRating(value)}
              />
              <span className="grid size-9 place-items-center rounded-md peer-focus-visible:outline-2 peer-focus-visible:outline-primary">
                <Star
                  aria-hidden
                  className={cn("size-5", value <= rating ? "text-accent" : "text-body")}
                  fill={value <= rating ? "currentColor" : "none"}
                />
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <p className="text-xs text-body">
        Dengan mengirim, kamu setuju masukan ini ditinjau admin dan dapat
        ditampilkan di landing page setelah disetujui.
      </p>

      {state === "error" && (
        <p role="alert" className="text-sm text-danger">
          Gagal mengirim masukan. Coba lagi sebentar lagi.
        </p>
      )}

      <Button type="submit" size="lg" disabled={state === "sending"}>
        {state === "sending" ? (
          <>
            <Loader2 className="size-4 animate-spin" /> Mengirim…
          </>
        ) : (
          "Kirim masukan"
        )}
      </Button>
    </form>
  );
}
