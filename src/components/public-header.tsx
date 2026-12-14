"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Brand } from "@/components/brand";
import { LanguageSwitcher, useI18n } from "@/components/i18n-provider";
import { withoutLocale } from "@/lib/i18n/locales";

// Main destinations; secondary pages (robot path, sample lesson, about) live in the footer.
const links = [
  { key: "projects", href: "/projects", also: ["/build", "/learning-paths", "/showcase", "/learn"] },
  { key: "studio", href: "/studio" },
  { key: "workshop", href: "/workshop" },
  { key: "virtualLab", href: "/tools", also: ["/hardware-monitor"] },
  { key: "lab3d", href: "/3d-lab" },
  { key: "learn", href: "/start", also: ["/components"] },
  { key: "tech", href: "/tech-intelligence" },
  { key: "teachers", href: "/teachers", also: ["/about"] },
] as const;

function isActive(pathname: string, link: (typeof links)[number]) {
  return [link.href, ...("also" in link ? link.also : [])].some((href) => pathname === href || pathname.startsWith(`${href}/`));
}

export function PublicHeader() {
  const pathname = withoutLocale(usePathname() ?? "");
  const [open, setOpen] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return <header className="public-header">
    <div className="container">
      <Brand label={t.common.homeLink} />
      <button type="button" className="public-menu-toggle" aria-expanded={open} aria-controls="public-nav" onClick={() => setOpen((value) => !value)}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">{open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</svg><span className="public-menu-label">{open ? t.common.close : t.common.menu}</span>
      </button>
      <nav id="public-nav" aria-label={t.common.mainNavigation} data-open={open}>
        {links.map((link) => <Link key={link.href} href={link.href} aria-current={isActive(pathname, link) ? "page" : undefined} onClick={() => setOpen(false)}>{t.common.nav[link.key]}</Link>)}
        <LanguageSwitcher className="language-switcher public-language-menu" testId="language-select-menu" />
      </nav>
      <LanguageSwitcher className="language-switcher public-language" />
      {pathname === "/login" ? null : <Link className="btn btn-primary public-signin" href="/login">{t.common.signIn}</Link>}
    </div>
  </header>;
}
