import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./brand.css";
import "./learn.css";
import "./lab-modes.css";
import "./logo-theme.css";
import "./circuit-studio.css";
import "./workspace-focus.css";
import "./cad-workspace.css";
import "./ux-refresh.css";
import "./virtual-lab.css";
import "./design-system.css";
import "./studio.css";
import "./design-studio.css";
import "./learn-guides.css";
import "./circuit-lab.css";
import "./robot-kits.css";
import "./admin.css";
import "./equipment.css";
import "./workspace-shell.css";
import "./hardware-lab.css";
import "./pcb-studio.css";
import "./workshop.css";
import "./developer.css";
import "./theme-ide.css";
import { PwaRegister } from "@/components/pwa-register";
import { ConnectivityStatus } from "@/components/connectivity-status";
import { I18nProvider } from "@/components/i18n-provider";
import { getMessages } from "@/lib/i18n/server";
import { clientMessages } from "@/lib/i18n/messages";

// IBM Plex (SIL Open Font License, see ./fonts/OFL.txt), committed to the repo so builds never
// depend on Google Fonts and learners never request third-party font files.
const plexSans = localFont({
  src: [
    { path: "./fonts/ibm-plex-sans-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-sans-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-sans-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/ibm-plex-sans-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
  variable: "--font-sans",
});
const plexMono = localFont({
  src: [
    { path: "./fonts/ibm-plex-mono-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-mono-latin-500-normal.woff2", weight: "500", style: "normal" },
  ],
  display: "swap",
  variable: "--font-mono",
});

/** Titles, description and icons shared by every page. */
export async function rootMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return {
    metadataBase: new URL("https://stembuild.vercel.app"),
    title: { default: "STEMBuild: Robotics & IoT", template: "%s | STEMBuild" },
    description: t.home.metaDescription,
    applicationName: "STEMBuild",
    icons: {
      icon: [
        { url: "/brand/stembuild-icon-32x32.png", sizes: "32x32", type: "image/png" },
        { url: "/brand/stembuild-icon-192x192.png", sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: "/brand/stembuild-icon-192x192.png", sizes: "192x192", type: "image/png" }],
    },
    };
}

// The page around every page, used by both root layouts: [lang] (public pages, built ahead of time in each language)
// and (account) (signed-in pages, made on request). <html lang> tells browsers and screen readers the language.
export async function RootDocument({ children }: Readonly<{ children: React.ReactNode }>) {
  const { locale, t } = await getMessages();
  return <html lang={locale} className={`${plexSans.variable} ${plexMono.variable}`}><body><I18nProvider locale={locale} messages={clientMessages(t)}><PwaRegister /><ConnectivityStatus />{children}</I18nProvider></body></html>;
}
