"use client";

import Image from "next/image";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  CreditCard,
  MessageCircle,
  Printer,
  Receipt,
  Store,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import KashanPhoto from "../../../public/images/team/muhammad-kashan-shekhani.jpg";

const PVP_ICONS = [Store, CreditCard, Users, Receipt, Printer, MessageCircle] as const;

export function AboutContent() {
  const locale = useLocale();
  const t = useTranslations("landing.about");

  const pvps = [1, 2, 3, 4, 5, 6].map((n) => ({
    icon: PVP_ICONS[n - 1],
    title: t(`pvp${n}Title`),
    body: t(`pvp${n}Body`),
  }));

  return (
    <div className="bg-background">
      <section className="w-full py-16 md:py-24 bg-gradient-to-b from-primary/5 to-transparent">
        <div className="container mx-auto px-4 max-w-6xl text-center space-y-4">
          <p className="text-sm font-medium tracking-wider uppercase text-primary">
            {t("eyebrow")}
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl">
            {t("title")}
          </h1>
          <p className="text-lg text-muted-foreground md:text-xl max-w-3xl mx-auto leading-relaxed">
            {t("subtitle")}
          </p>
        </div>
      </section>

      <section className="container mx-auto px-4 max-w-6xl pb-16 md:pb-20 grid gap-8 md:grid-cols-2">
        <Card className="border-primary/15 bg-primary/[0.03]">
          <CardContent className="p-8 space-y-3">
            <h2 className="text-xl font-semibold">{t("missionTitle")}</h2>
            <p className="text-muted-foreground leading-relaxed">{t("missionBody")}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-8 space-y-3">
            <h2 className="text-xl font-semibold">{t("visionTitle")}</h2>
            <p className="text-muted-foreground leading-relaxed">{t("visionBody")}</p>
          </CardContent>
        </Card>
      </section>

      <section className="w-full py-16 md:py-20 bg-muted/30 border-y border-border">
        <div className="container mx-auto px-4 max-w-6xl">
          <div className="grid gap-10 md:grid-cols-[minmax(0,280px)_1fr] md:gap-16 items-start">
            <div className="mx-auto w-full max-w-[280px]">
              <div className="overflow-hidden rounded-2xl border border-border shadow-sm bg-muted">
                <Image
                  src={KashanPhoto}
                  alt={t("kashanName")}
                  width={900}
                  height={1200}
                  className="h-auto w-full object-cover object-top"
                  placeholder="blur"
                />
              </div>
            </div>
            <div className="space-y-5">
              <p className="text-sm font-medium tracking-wider uppercase text-primary">
                {t("teamTitle")}
              </p>
              <div>
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
                  {t("kashanName")}
                </h2>
                <p className="text-primary font-medium mt-1">{t("cofounder")}</p>
              </div>
              <blockquote className="border-l-2 border-primary pl-5 text-lg leading-relaxed text-foreground/90">
                {t("kashanVision")}
              </blockquote>
              <p className="text-muted-foreground leading-relaxed">{t("kashanBio")}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="container mx-auto px-4 max-w-6xl py-16 md:py-24">
        <div className="text-center space-y-3 mb-12">
          <h2 className="text-3xl font-bold tracking-tight">{t("pvpTitle")}</h2>
          <p className="text-muted-foreground md:text-lg max-w-2xl mx-auto">
            {t("pvpSubtitle")}
          </p>
        </div>
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {pvps.map((pvp) => (
            <Card key={pvp.title} className="h-full">
              <CardContent className="p-6 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center">
                  <pvp.icon className="h-5 w-5 text-primary" />
                </div>
                <h3 className="font-semibold text-lg">{pvp.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{pvp.body}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="w-full pb-20">
        <div className="container mx-auto px-4 max-w-3xl text-center space-y-6">
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight">{t("ctaTitle")}</h2>
          <p className="text-muted-foreground">{t("ctaBody")}</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href={`/${locale}/signup`}>
              <Button size="lg">{t("ctaButton")}</Button>
            </Link>
            <Link href={`/${locale}#contact`}>
              <Button size="lg" variant="outline">
                {t("ctaContact")}
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
