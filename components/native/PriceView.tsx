"use client";

import { useEffect } from "react";
import { track } from "@/lib/shipsite-events";

/**
 * A24: one price_view event when the pricing page's plan prices render,
 * through the same helper as the other events. Fired once per mount.
 */
export function PriceView({ where }: { where: string }) {
  useEffect(() => {
    track("price_view", { where });
  }, [where]);
  return null;
}

export default PriceView;
