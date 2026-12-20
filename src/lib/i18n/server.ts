// The visitor's language on the server. Public pages are built once per language, so theirs is the [lang] folder they
// are in; pages made on request read the visitor's choice in the language menu, else their browser's languages.
import { cookies, headers } from "next/headers";
import { lang } from "next/root-params";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, pickLocale, type Locale } from "./locales";
import { MESSAGES, type Messages } from "./messages";

export async function getLocale(): Promise<Locale> {
  const built = await lang();
  // An address such as /dashboard/projects lands in the folder with a "language" that is none: its layout shows Not found.
  if (built) return isLocale(built) ? built : DEFAULT_LOCALE;
  return actionLocale();
}

/** For server actions, where the [lang] folder cannot be read: the language menu's choice, else the browser's. */
export async function actionLocale(): Promise<Locale> {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  return pickLocale(jar.get(LOCALE_COOKIE)?.value, head.get("accept-language"));
}

/** The text of every page, in the visitor's language. */
export async function getMessages(): Promise<{ locale: Locale; t: Messages }> {
  const locale = await getLocale();
  return { locale, t: MESSAGES[locale] };
}
