import { DocPage } from "./DocPage";
import type { NativeRouteProps } from "./registry";

/** Privacy policy: the shared document composition with its own approved copy. */
export function PrivacyPage(props: NativeRouteProps) {
  return <DocPage {...props} current="/privacy/" />;
}

export default PrivacyPage;
