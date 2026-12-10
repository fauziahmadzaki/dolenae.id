export interface NavItem {
  label: string;
  href: string;
}

export const navItems: NavItem[] = [
  { label: "Destinasi", href: "/destinations" },
  { label: "Fasilitas Sekitar", href: "/#support" },
  { label: "Aplikasi", href: "/#app" },
  { label: "Jadi Mitra", href: "/mitra" },
];

export type Difficulty = "Ramah pemula" | "Menengah" | "Sulit";

export interface Destination {
  name: string;
  difficulty: Difficulty;
  meta: string;
  price: string;
  tag: string;
  image?: string;
  href?: string;
}

export const destinations: Destination[] = [
  {
    name: "Gunung Bromo",
    difficulty: "Menengah",
    meta: "2.329 mdpl · Probolinggo",
    price: "Rp 29.000",
    tag: "Surga sunrise",
  },
  {
    name: "Gunung Prau",
    difficulty: "Ramah pemula",
    meta: "2.565 mdpl · Wonosobo",
    price: "Rp 25.000",
    tag: "Camping Dieng",
  },
  {
    name: "Gunung Papandayan",
    difficulty: "Sulit",
    meta: "2.665 mdpl · Garut",
    price: "Rp 30.000",
    tag: "Savana Tegal Alun",
  },
];

export interface Support {
  name: string;
  type: string;
  price: string;
}

export const supports: Support[] = [
  {
    name: "Homestay Cemoro Indah",
    type: "Penginapan · 1,2 km dari basecamp",
    price: "Rp 250.000/malam",
  },
  {
    name: "Bromo Jeep Tour Probolinggo",
    type: "Transportasi · sewa jeep & open trip",
    price: "Harga menengah",
  },
  {
    name: "Warung Edelweiss Basecamp",
    type: "Tempat makan · masakan lokal",
    price: "Harga ekonomis",
  },
];

export interface Step {
  n: string;
  title: string;
  body: string;
}

export const steps: Step[] = [
  {
    n: "1",
    title: "Temukan destinasi",
    body: "Jelajahi gunung dan bukit sesuai minat, medan, dan waktu luangmu.",
  },
  {
    n: "2",
    title: "Pahami kebutuhan",
    body: "Lihat akses, fasilitas sekitar, dan kondisi perjalanan dalam satu tampilan.",
  },
  {
    n: "3",
    title: "Siapkan perjalanan",
    body: "Susun checklist persiapan agar tidak ada yang terlewat sebelum naik.",
  },
];

export interface Testimonial {
  initial: string;
  name: string;
  role: string;
  quote: string;
  rating?: number;
}

export const testimonials: Testimonial[] = [
  {
    initial: "R",
    name: "Rani Pradita",
    role: "Pendaki, Yogyakarta",
    quote:
      "Dolenae bikin kami nggak panik menyiapkan Bromo. Checklist-nya lengkap dan aksesnya jelas.",
  },
  {
    initial: "B",
    name: "Bagas Nugraha",
    role: "Traveler, Surabaya",
    quote:
      "Suka fitur rencana perjalanan. Semua kebutuhan trip terkumpul di satu tempat lewat Dolenae.",
  },
  {
    initial: "S",
    name: "Sinta Maharani",
    role: "Camping enthusiast, Bandung",
    quote:
      "Info fasilitas sekitar sangat membantu. Waktu sampai di sana tidak perlu bingung lagi.",
  },
];

export const footerColumns: { title: string; links: string[] }[] = [
  { title: "JELAJAHI", links: ["Destinasi", "Fasilitas Sekitar", "Aplikasi", "Rencana"] },
  { title: "BANTUAN", links: ["Pusat Bantuan", "Kirim Masukan", "Privasi & Keamanan"] },
  { title: "PERUSAHAAN", links: ["Jadi Mitra", "Kontak"] },
];

export const difficultyStyles: Record<Difficulty, string> = {
  "Ramah pemula": "border border-hairline bg-canvas text-success",
  Menengah: "border border-hairline bg-canvas text-warning",
  Sulit: "border border-hairline bg-canvas text-danger",
};
