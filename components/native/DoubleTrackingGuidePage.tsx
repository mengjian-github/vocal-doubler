import Link from "next/link";
import { Container, Closing, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { CopySections, CopyFaq } from "./CopySections";
import type { NativeRouteProps } from "./registry";

/**
 * Guide page: the double-tracking technique, written as content in the site's
 * own type and section system — same header, footer and section components as
 * /pricing/. Rendered copy is approved; this file only lays it out.
 */
export function DoubleTrackingGuidePage({ content }: NativeRouteProps) {
  const primary = content.ctas?.find((cta: { primary?: boolean }) => cta.primary) ?? content.ctas?.[0];
  const secondary = content.ctas?.find((cta: { primary?: boolean }) => !cta.primary);
  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/double-tracking-vocals/" />
      <main id="main">
        <Container className="ss-doc">
          <h1>{content.h1}</h1>
          <p className="ss-lead">{inline(content.heroText)}</p>
          {content.ctas?.length ? (
            <p className="ss-cta-row">
              <Link className="ss-btn ss-btn-accent" href={primary.href}>
                {primary.label}
              </Link>
              {secondary ? (
                <Link className="ss-btn" href={secondary.href}>
                  {secondary.label}
                </Link>
              ) : null}
            </p>
          ) : null}
        </Container>
        <Container className="ss-copy">
          <CopySections sections={content.sections} />
          <CopyFaq faq={content.faq} />
          <Closing
            id="double-again"
            title="Ready to hear your own take doubled?"
            line="Open the free browser doubler, drop in one vocal take and export the stereo double — no account, no upload."
            action={
              <Link className="ss-btn ss-btn-accent" href="/#tool">
                Open the vocal doubler
              </Link>
            }
          />
        </Container>
      </main>
      <SiteFooter current="/double-tracking-vocals/" />
    </>
  );
}

export default DoubleTrackingGuidePage;
