import { SiteFooter } from "~/components/layout/site-footer";
import { SiteHeader } from "~/components/layout/site-header";
import { AppSection } from "../components/app-section";
import { Hero } from "../components/hero";
import { HowSection } from "../components/how-section";
import { Support } from "../components/support";
import { Testimonials } from "../components/testimonials";
import { Trending } from "../components/trending";

export function LandingPage() {
  return (
    <>
      <SiteHeader />
      <main>
        <Hero />
        <Trending />
        <Support />
        <AppSection />
        <HowSection />
        <Testimonials />
      </main>
      <SiteFooter />
    </>
  );
}
