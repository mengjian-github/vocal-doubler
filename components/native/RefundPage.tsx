import { DocPage } from "./DocPage";
import type { NativeRouteProps } from "./registry";

/** Refund policy: the shared document composition with its own approved copy. */
export function RefundPage(props: NativeRouteProps) {
  return <DocPage {...props} current="/refund/" />;
}

export default RefundPage;
