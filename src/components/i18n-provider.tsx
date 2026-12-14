"use client";

import { createContext, useContext } from "react";
import { LOCALE_COOKIE, LOCALE_NAMES, LOCALES, isLocale, withoutLocale, type Locale } from "@/lib/i18n/locales";
import { en } from "@/lib/i18n/messages/en";
import type { ClientMessages } from "@/lib/i18n/messages";

const Ctx = createContext<{ locale: Locale; t: ClientMessages }>({ locale: "en", t: { common: en.common, graphics: en.graphics } });

/** Gives client components the visitor's language (chosen on the server, in the root layout). */
export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: ClientMessages; children: React.ReactNode }) {
  return <Ctx.Provider value={{ locale, t: messages }}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);

/** The language menu: remembers the choice for a year, then shows the page again in that language. */
export function LanguageSwitcher({ className, testId = "language-select" }: { className?: string; testId?: string }) {
  const { locale, t } = useI18n();
  const choose = (value: string) => {
    if (!isLocale(value)) return;
    document.cookie = `${LOCALE_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
    // A full load, not a refresh: pages already loaded ahead for the next click are in the old language.
    const { pathname, search, hash } = window.location, plain = withoutLocale(pathname);
    if (plain === pathname) window.location.reload(); else window.location.assign(plain + search + hash);
  };
  return <label className={className ?? "language-switcher"}>
    <span className="sr-only">{t.common.language}</span>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" /></svg>
    <select value={locale} onChange={(e) => choose(e.target.value)} data-testid={testId} aria-label={t.common.language}>
      {LOCALES.map((l) => <option key={l} value={l} lang={l}>{LOCALE_NAMES[l]}</option>)}
    </select>
  </label>;
}
