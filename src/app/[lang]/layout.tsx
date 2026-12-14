import { notFound } from "next/navigation";
import { RootDocument, rootMetadata } from "../root-document";
import { LOCALES, isLocale } from "@/lib/i18n/locales";

// Public pages. Each is built ahead of time in every language, so it is served from a server near the visitor and
// can be loaded before a link is clicked. Addresses have no language in them: next.config.ts picks the copy to serve.
export const generateStaticParams = () => LOCALES.map((lang) => ({ lang }));
export const generateMetadata = rootMetadata;

export default async function PublicLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  if (!isLocale((await params).lang)) notFound();
  return <RootDocument>{children}</RootDocument>;
}
