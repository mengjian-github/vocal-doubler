"use client";

import { useState } from "react";

type Period = "monthly" | "yearly";

/**
 * The billing selector on /pricing/: it switches which set of plan cards is visible,
 * while both sets stay in the page's HTML (the yearly set is simply hidden).
 */
export function BillingToggle({
  monthlyLabel,
  yearlyLabel,
  saveNote,
  children,
}: {
  monthlyLabel: string;
  yearlyLabel: string;
  saveNote: string;
  children: (period: Period) => React.ReactNode;
}) {
  const [period, setPeriod] = useState<Period>("monthly");
  return (
    <>
      <div className="ss-billing" role="group" aria-label={monthlyLabel + " / " + yearlyLabel}>
        <button
          type="button"
          className={"ss-toggle" + (period === "monthly" ? " ss-toggle-on" : "")}
          aria-pressed={period === "monthly"}
          onClick={() => setPeriod("monthly")}
        >
          {monthlyLabel}
        </button>
        <button
          type="button"
          className={"ss-toggle" + (period === "yearly" ? " ss-toggle-on" : "")}
          aria-pressed={period === "yearly"}
          onClick={() => setPeriod("yearly")}
        >
          {yearlyLabel}
          <span className="ss-toggle-note">{saveNote}</span>
        </button>
      </div>
      {children(period)}
    </>
  );
}

export default BillingToggle;
