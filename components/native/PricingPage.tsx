import Link from "next/link";
import { Container, Closing, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { CopySections, CopyFaq, type CopySection } from "./CopySections";
import { BillingToggle } from "./BillingToggle";
import { PriceView } from "./PriceView";
import type { NativeRouteProps } from "./registry";

/**
 * Pricing: the conventional page — cards side by side, a billing toggle whose
 * both sets stay in the HTML, one comparison table (the approved one), then the
 * FAQ. The entry offer leads: Creator monthly, the cheapest paid way in.
 */

const CHECKOUT = (plan: string) => `/api/pay/checkout?plan=${plan}`;

type PlanCard = {
  id: string;
  name: string;
  price: string;
  priceNote?: string;
  billNote?: string;
  recommended?: boolean;
  body: string;
  features?: string;
  product: string;
};

const FREE_CARD: PlanCard = {
  id: "free",
  name: "Free",
  price: "$0",
  priceNote: "no account needed",
  body: "Core doubling and stereo WAV export in your browser, with no account required.",
  features:
    "5-minute max file · 1 file per batch · 30 runs/month · delay, detune, width and mix controls · 16-bit WAV.",
  product: "",
};

const MONTHLY_CARDS: PlanCard[] = [
  {
    id: "creator",
    product: "creator",
    name: "Creator",
    price: "$8/mo",
    recommended: true,
    body: "For solo singers and home producers who record regularly.",
    features:
      "30-minute max file · 5 files per batch · 150 runs/month · 20 saved presets · 24-bit WAV export.",
  },
  {
    id: "studio",
    product: "studio",
    name: "Studio",
    price: "$15/mo",
    body: "For producers handling longer takes and heavier multi-track workloads.",
    features:
      "90-minute max file · 20 files per batch · 600 runs/month · 200 saved presets · 24-bit WAV export.",
  },
];

const YEARLY_CARDS: PlanCard[] = [
  {
    id: "creator-annual",
    product: "creator_yearly",
    name: "Creator yearly",
    price: "$6.67/mo",
    priceNote: "billed $80 yearly",
    billNote: "Save 17% vs twelve monthly payments",
    recommended: true,
    body: "The same Creator allowances, billed once a year.",
    features:
      "30-minute max file · 5 files per batch · 150 runs/month · 20 saved presets · 24-bit WAV export. Renews at $80/year.",
  },
  {
    id: "studio-annual",
    product: "studio_yearly",
    name: "Studio yearly",
    price: "$12.50/mo",
    priceNote: "billed $150 yearly",
    billNote: "Save 17% vs twelve monthly payments",
    body: "The same Studio allowances, billed once a year.",
    features:
      "90-minute max file · 20 files per batch · 600 runs/month · 200 saved presets · 24-bit WAV export. Renews at $150/year.",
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
      </p>
      {card.priceNote ? <p className="ss-plan__note">{card.priceNote}</p> : null}
      {card.billNote ? <p className="ss-plan__note ss-plan__note--badge">{card.billNote}</p> : null}
      <p className="ss-plan__body">{inline(card.body)}</p>
      {card.features ? <p className="ss-plan-features">{card.features}</p> : null}
      {paid ? (
        <a
          className="ss-btn ss-btn-accent ss-btn--full"
          href={CHECKOUT(card.id)}
          data-shipsite-checkout
          data-product={card.product}
          data-shipsite-cta
          data-shipsite-moment="page"
          data-shipsite-offer={card.product}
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
            <PriceView where="pricing" />
            <BillingToggle
              monthlyLabel="Monthly billing"
              yearlyLabel="Yearly billing"
              saveNote="save 17% vs the monthly price"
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
            <p className="ss-plan-fine">
              Cancelling and refunds: see{" "}
              <a href="/pricing/#faq">How do I cancel a Vocal Doubler subscription?</a>{" "}
              and{" "}
              <a href="/pricing/#faq">Can I request a refund for a charge?</a>{" "}
              — both answered in the FAQ below.
            </p>
          </section>
          <CopySections
            sections={sections.map((s) => (s.id === "faq" ? { ...s, id: "faq-detail" } : s))}
          />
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
