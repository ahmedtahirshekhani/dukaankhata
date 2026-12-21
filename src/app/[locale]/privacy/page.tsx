import type { Metadata } from "next";
import { LandingHeader } from "@/components/landing/landing-header";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PrivacyPolicyContent } from "@/components/legal/privacy-policy-content";

export const metadata: Metadata = {
  title: "Privacy Policy | DukaanKhata",
  description:
    "How DukaanKhata collects, uses, stores, and shares user and device data for the website, PWA, and Android app.",
  robots: { index: true, follow: true },
  alternates: {
    canonical: "https://www.dukaankhata.app/en/privacy",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <PrivacyPolicyContent />
      </main>
      <LandingFooter />
    </div>
  );
}
