import type { Locale } from "../locales";
import { en, type Messages } from "./en";
import { fr } from "./fr";
import { pt } from "./pt";

export type { Messages };
export const MESSAGES: Record<Locale, Messages> = { en, fr, pt };
/** The parts of the text that client components (header, footer settings) need in the browser. */
export const clientMessages = (m: Messages) => ({ common: m.common, graphics: m.graphics });
export type ClientMessages = ReturnType<typeof clientMessages>;
