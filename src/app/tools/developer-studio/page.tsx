import type { Metadata } from "next";
import { PublicHeader } from "@/components/public-header";
import { DeveloperStudio } from "@/components/dev/developer-studio";

export const metadata: Metadata = {
  title: "Developer Studio",
  description: "Learn software development for real in your browser: JavaScript, TypeScript, Python and C++ with automatic tests, web pages with phone and desktop preview, SQL, a terminal with Git, pull requests and CI, an HTTP client, a debugger, and learning paths.",
};

// A full-window workspace, like a desktop IDE: the site header, then the studio fills the rest.
export default function Page() {
  return <div className="ide-page">
    <PublicHeader />
    <main className="ide-page-main"><h1 className="sr-only">Developer Studio</h1><DeveloperStudio /></main>
  </div>;
}
