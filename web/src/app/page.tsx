import { Faq } from "@/components/home/Faq";
import { Features } from "@/components/home/Features";
import { Hero } from "@/components/home/Hero";
import { Risk } from "@/components/home/Risk";
import { VaultTwoWays } from "@/components/home/VaultTwoWays";
import { RevealObserver } from "@/components/Reveal";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SmoothScroll } from "@/components/SmoothScroll";

export default function Home() {
  return (
    <>
      <SmoothScroll />
      <RevealObserver />
      <SiteHeader />
      <main>
        <Hero />
        <Risk />
        <VaultTwoWays />
        <Features />
        <Faq />
      </main>
      <SiteFooter />
    </>
  );
}
