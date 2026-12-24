import { DocPage } from "./DocPage";
import type { NativeRouteProps } from "./registry";

/** Cookie policy: the shared document composition with its own approved copy. */
export function CookiesPage(props: NativeRouteProps) {
  return <DocPage {...props} current="/cookies/" />;
}

export default CookiesPage;
