import Link from "next/link";
import { Container, Closing } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { CopySections, CopyFaq } from "./CopySections";
import type { NativeRouteProps } from "./registry";

/**
 * Guide page: mono compatibility of a widened/doubled vocal — what survives
 * the fold-down, a worked example with real settings, and how to check and
 * fix it by ear. Same header, footer and section components as the other
 * guide pages; rendered copy is approved and lives in
 * content/mono-compatibility-vocals.json. This file only lays it out.
 */
export function MonoCompatibilityPage({ content }: NativeRouteProps) {
  const primary = content.ctas?.find((cta: { primary?: boolean }) => cta.primary) ?? content.ctas?.[0];
  const secondary = content.ctas?.find((cta: { primary?: boolean }) => !cta.primary);
  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/mono-compatibility-vocals/" />
      <main id="main">
        <Container className="ss-doc">
          <h1>{content.h1}</h1>
          {/* One short hint after the H1; the guide's answers sit below it. */}
          <p className="ss-lead">{content.heroText}</p>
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
            id="run-the-check"
            title="Hear the fold-down on your own take"
            line="Open the browser vocal doubler, drop in one take, then use the Dry, Wide and Mono preview buttons to hear exactly what survives the fold-down."
            action={
              <Link className="ss-btn ss-btn-accent" href="/#tool">
                Open the vocal doubler
              </Link>
            }
          />
        </Container>
      </main>
      <SiteFooter current="/mono-compatibility-vocals/" />
    </>
  );
}

export default MonoCompatibilityPage;
