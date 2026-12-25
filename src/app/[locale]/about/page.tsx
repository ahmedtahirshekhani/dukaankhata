import type { Metadata } from "next";
import { LandingHeader } from "@/components/landing/landing-header";
import { LandingFooter } from "@/components/landing/landing-footer";
import { AboutContent } from "@/components/landing/about-content";

export const metadata: Metadata = {
  title: "About us | DukaanKhata",
  description:
    "Meet DukaanKhata co-founder Muhammad Kashan Shekhani, and read our mission, vision, and product value propositions for shop hisaab across South Asia.",
  robots: { index: true, follow: true },
  alternates: {
    canonical: "https://www.dukaankhata.app/en/about",
  },
};

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <AboutContent />
      </main>
      <LandingFooter />
    </div>
  );
}
