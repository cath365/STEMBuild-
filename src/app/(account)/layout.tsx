import { RootDocument, rootMetadata } from "../root-document";

// Sign-in and dashboard pages: made on request, in the language of the visitor's cookie or browser.
export const generateMetadata = rootMetadata;

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return <RootDocument>{children}</RootDocument>;
}
