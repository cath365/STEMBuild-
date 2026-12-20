import type { Messages } from "@/lib/i18n/messages/en";

/** The component library's words in one language, with the level, project and area names it shows. */
export type LibraryText = Messages["library"] & {
  levels: Messages["start"]["levels"];
  projectLevels: Messages["projects"]["levels"];
  projectAreas: Messages["projects"]["areas"];
  projectTitles: Record<string, string>;
};
