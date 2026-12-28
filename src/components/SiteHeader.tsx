import type { ReactNode } from "react";
import { FeedbackButton } from "./FeedbackButton";
import { SiteLogo } from "./SiteLogo";

/** On every page: the logo, and Feedback at the other end, where it covers nothing. `children` go between. */
export const SiteHeader = ({ small, children }: { small?: boolean; children?: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-1.5">
    <SiteLogo small={small} />
    <div className="ml-auto flex items-center gap-x-1.5">
      {children}
      <FeedbackButton />
    </div>
  </div>
);
