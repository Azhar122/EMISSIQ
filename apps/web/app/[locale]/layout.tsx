import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { notFound } from "next/navigation";
import { locales } from "@/i18n/config";
import { DemoProvider } from "@/components/DemoProvider";
import { Shell } from "@/components/Shell";
import { TwinProvider } from "@/lib/twin/store";
import "../globals.css";

export const metadata: Metadata = {
  title: "EMISSIQ — AI Methane Intelligence Platform",
  description: "Simulated demonstration prototype for AI-driven methane management",
  icons: { icon: "/favicon.png", apple: "/apple-touch-icon.png" },
};

// No generateStaticParams: every page here reads live backend state (events,
// sensor ticks, work orders), so static prerendering would just bake in stale
// data. Dynamic rendering is the correct default for this app.
export const dynamic = "force-dynamic";

export default async function LocaleLayout({
  children,
  params: { locale },
}: {
  children: React.ReactNode;
  params: { locale: string };
}) {
  if (!locales.includes(locale as any)) notFound();
  const messages = await getMessages();
  const dir = locale === "ar" ? "rtl" : "ltr";

  return (
    <html lang={locale} dir={dir} data-theme="light">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <NextIntlClientProvider messages={messages}>
          <DemoProvider>
            <TwinProvider>
              <Shell>{children}</Shell>
            </TwinProvider>
          </DemoProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
