import { SITE_CONTACT, hasContact, whatsappHref } from "@/lib/site-contact";
import { getMessages } from "@/lib/i18n/server";

/** How to reach STEMBuild, from src/lib/site-contact.ts. Shows nothing until a contact is filled in there. */
export async function ContactLine({ className = "small" }: { className?: string }) {
  if (!hasContact()) return null;
  const { t: { contact: c } } = await getMessages();
  const { email, whatsapp } = SITE_CONTACT;
  return <p className={className} data-testid="site-contact">
    <strong>{c.title}:</strong>{" "}
    {email ? <>{c.email} <a className="text-link" href={`mailto:${email}`}>{email}</a></> : null}
    {email && whatsapp ? " · " : null}
    {whatsapp ? <>{c.whatsapp} <a className="text-link" href={whatsappHref(whatsapp)} target="_blank" rel="noreferrer">{whatsapp}</a></> : null}
  </p>;
}
