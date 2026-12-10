import type { Metadata } from "next";
import { AdminTestimonialsPage } from "~/features/testimonials/admin-testimonials-page";

export const metadata: Metadata = {
  title: "Testimoni — Admin Dolenae.id",
  description: "Moderasi masukan wisatawan sebelum tampil di landing page.",
};

export default function AdminTestimonialsRoute() {
  return <AdminTestimonialsPage />;
}
