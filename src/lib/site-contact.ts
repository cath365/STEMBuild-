// How schools, teachers and parents reach the people who run STEMBuild. Shown on the quick-start guide, the Privacy
// page, the school registration page and the footer. Leave a value empty and it is not shown anywhere.
// whatsapp: the full international number, digits only after the +, e.g. "+260971234567".
export const SITE_CONTACT = { email: "", whatsapp: "" };

export const hasContact = () => Boolean(SITE_CONTACT.email || SITE_CONTACT.whatsapp);
/** wa.me wants the number as digits only. */
export const whatsappHref = (number: string) => `https://wa.me/${number.replace(/\D/g, "")}`;
