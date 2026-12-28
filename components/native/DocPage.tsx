import Link from "next/link";
import { Closing, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { CopySections, CopyFaq } from "./CopySections";
import type { NativeRouteProps } from "./registry";

/**
 * A legal / policy page: the document's h1 and its one-sentence stance where the eye
 * lands, then the approved sections in order, then one way back into the tool.
 */
export function DocPage({ content, config, current }: NativeRouteProps & { current: string }) {
  const t = uiStringsFor(config.language || "en");
  return (
    <>
      <SiteHeader config={siteConfig} currentPath={current} />
      <main id="main">
        <div className="ss-doc">
          <h1>{content.h1}</h1>
          <p className="ss-lead">{inline(content.heroText)}</p>
        </div>
        <div className="ss-copy">
          <article>
            <CopySections sections={content.sections} />
            <CopyFaq faq={content.faq} />
          </article>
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
        </div>
      </main>
      <SiteFooter current={current} />
    </>
  );
}

export default DocPage;
