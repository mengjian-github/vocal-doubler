import { DocPage } from "./DocPage";
import type { NativeRouteProps } from "./registry";

/** Terms of Use: the shared document composition with its own approved copy. */
export function TermsPage(props: NativeRouteProps) {
  return <DocPage {...props} current="/terms/" />;
}

export default TermsPage;
