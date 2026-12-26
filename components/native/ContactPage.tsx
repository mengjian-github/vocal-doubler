import Link from "next/link";
import { Container, Section, Closing, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { CopySections, CopyFaq } from "./CopySections";
import ContactForm from "./ContactForm";
import type { NativeRouteProps } from "./registry";

/** Contact: h1 + what to write, the form where the eye lands, then the approved copy. */
export function ContactPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language || "en");
  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/contact/" />
      <main id="main">
        <Container className="ss-doc">
          <h1>{content.h1}</h1>
          <p className="ss-lead">{inline(content.heroText)}</p>
        </Container>
        <Section id="write" title={t.contactFormTitle} lead={t.contactFormLead} band>
          <ContactForm t={t} />
        </Section>
        <Container className="ss-copy">
          <CopySections sections={content.sections} />
          <CopyFaq faq={content.faq} />
          <Closing
            id="widen-again"
            title={t.closingTitle}
            line={t.closingLine}
            action={
              <Link className="ss-btn ss-btn-accent" href="/#tool">
                {t.start}
              </Link>
            }
          />
        </Container>
      </main>
      <SiteFooter current="/contact/" />
    </>
  );
}

export default ContactPage;
