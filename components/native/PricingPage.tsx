import Link from "next/link";
import { Container, Closing, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { CopySections, CopyFaq, type CopySection } from "./CopySections";
import { BillingToggle } from "./BillingToggle";
import type { NativeRouteProps } from "./registry";

/**
 * Pricing: the conventional page — cards side by side, a billing toggle whose
 * both sets stay in the HTML, one comparison table, then the FAQ. The entry
 * offer (Pro's first month at $5) leads; higher tiers compare beside it.
 */

const CHECKOUT = (plan: string, offer?: string) =>
  offer
    ? `/api/pay/checkout?plan=${plan}&offer=${offer}`
    : `/api/pay/checkout?plan=${plan}`;

type PlanCard = {
  id: string;
  name: string;
  price: string;
  strike?: string;
  priceNote?: string;
  billNote?: string;
  offer?: string;
  recommended?: boolean;
  body: string;
};

const FREE_CARD: PlanCard = {
  id: "free",
  name: "Free",
  price: "$0",
  priceNote: "no account needed",
  body: "Process one vocal file up to 3 minutes with all three presets, editable doubling settings, mono compatibility preview and stereo WAV export. No account required for the core tool.",
};

const MONTHLY_CARDS: PlanCard[] = [
  {
    id: "pro",
    name: "Pro",
    price: "$5 first month",
    strike: "$12/mo",
    priceNote: "then $12/mo",
    billNote: "New customers only",
    offer: "pro-first-month",
    body: "500 files per month, up to 900 seconds each, batches of 5 and 20 saved presets. For solo singers and home recording projects.",
  },
  {
    id: "studio",
    name: "Studio",
    price: "$24/mo",
    body: "3000 files per month, up to 3600 seconds each, batches of 25 and 200 saved presets. For producers handling many takes, long sessions or frequent recording batches.",
  },
];

const YEARLY_CARDS: PlanCard[] = [
  {
    id: "pro-annual",
    name: "Pro yearly",
    price: "$10/mo",
    priceNote: "billed $120 yearly",
    billNote: "Save 17%",
    recommended: true,
    body: "500 files per month, up to 900 seconds each, batches of 5 and 20 saved presets. Recommended for steady monthly use.",
  },
  {
    id: "studio-annual",
    name: "Studio yearly",
    price: "$20/mo",
    priceNote: "billed $240 yearly",
    billNote: "Save 17%",
    body: "3000 files per month, up to 3600 seconds each, batches of 25 and 200 saved presets. Yearly Studio billing for regular studio workloads.",
  },
];

function Card({ card, cta }: { card: PlanCard; cta: string }) {
  const paid = card.id !== "free";
  return (
    <article className={"ss-plan" + (card.recommended ? " ss-plan--reco" : "")}>
      {card.recommended ? <p className="ss-plan__reco-note">Recommended</p> : null}
      <h3 className="ss-plan__name">{card.name}</h3>
      <p className="ss-plan__price">
        <span className="ss-plan__amount">{card.price}</span>
        {card.strike ? <s className="ss-plan__strike">{card.strike}</s> : null}
      </p>
      {card.priceNote ? <p className="ss-plan__note">{card.priceNote}</p> : null}
      {card.billNote ? <p className="ss-plan__note ss-plan__note--badge">{card.billNote}</p> : null}
      <p className="ss-plan__body">{inline(card.body)}</p>
      {paid ? (
        <a
          className="ss-btn ss-btn-accent ss-btn--full"
          href={CHECKOUT(card.id, card.offer)}
          data-shipsite-checkout
          data-product={card.id}
          data-shipsite-cta
          data-shipsite-moment="page"
          data-shipsite-offer={card.offer}
          data-offer={card.offer}
          rel="nofollow"
        >
          {cta}
        </a>
      ) : (
        <Link className="ss-btn ss-btn--full" href="/#tool">
          Start free
        </Link>
      )}
    </article>
  );
}

export function PricingPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language || "en");
  const sections: CopySection[] = content.sections.filter(
    (section: CopySection) => section.id !== "plans",
  );
  const plansSection = content.sections.find(
    (section: CopySection) => section.id === "plans",
  );
  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/pricing/" />
      <main id="main">
        <Container className="ss-doc">
          <h1>{content.h1}</h1>
          <p className="ss-lead">{inline(content.heroText)}</p>
        </Container>
        <Container className="ss-copy">
          <section className="ss-section" id="plans">
            <h2 className="ss-section__title">{plansSection?.title ?? "Plans"}</h2>
            <div className="ss-body"><div className="ss-flow">{plansSection?.body}</div></div>
            <BillingToggle
              monthlyLabel="Monthly billing"
              yearlyLabel="Yearly billing"
              saveNote="save 17%"
              monthly={
                <div className="ss-plan-row ss-plan-row--monthly">
                  <Card card={FREE_CARD} cta="Start free" />
                  {MONTHLY_CARDS.map((card) => (
                    <Card key={card.id} card={card} cta={`Choose ${card.name} monthly`} />
                  ))}
                </div>
              }
              yearly={
                <div className="ss-plan-row ss-plan-row--yearly">
                  <Card card={FREE_CARD} cta="Start free" />
                  {YEARLY_CARDS.map((card) => (
                    <Card key={card.id} card={card} cta={`Choose ${card.name}`} />
                  ))}
                </div>
              }
            >
            </BillingToggle>
            <p className="ss-plan-fine">Already subscribed? <a href="/api/pay/portal" data-shipsite-billing-portal="true">Manage or cancel your subscription</a></p>
            <p className="ss-plan-fine">Prices are shown in US dollars.</p>
          </section>
          <CopySections sections={sections} />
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
      <SiteFooter current="/pricing/" />
    </>
  );
}

export default PricingPage;
