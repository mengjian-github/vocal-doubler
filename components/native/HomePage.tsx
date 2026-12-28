import { HeroTool, Closing } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { CopySections, CopyFaq } from "./CopySections";
import DoublerControls from "./DoublerControls";
import type { NativeRouteProps } from "./registry";
import Link from "next/link";

/** The home page: the tool first (h1, dropzone, start), the approved copy in order below. */
export function HomePage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language || "en");
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main">
        <HeroTool id="tool" title={content.h1} intro={content.heroText}>
          <DoublerControls t={t} id="tool" sampleSrc="/audio/sample-vocal-take.wav" sampleName="sample-vocal-take.wav" />
        </HeroTool>
        <div className="ss-copy">
          <CopySections
            sections={content.sections.map((s) =>
              s.id === "tool" ? { ...s, id: "tool-guide" } : s,
            )}
          />
          <CopyFaq faq={content.faq} />
          <Closing
            id="widen-again"
            title={t.closingTitle}
            line={t.closingLine}
            action={
              <Link className="ss-btn ss-btn-accent" href="#tool">
                {t.start}
              </Link>
            }
          />
        </div>
      </main>
      <SiteFooter current="/" />
    </>
  );
}

export default HomePage;
