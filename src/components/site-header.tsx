import { Suspense } from "react";
import { SiteHeaderShell } from "./site-header-shell";
import { UserMenu } from "./user-menu";

export function SiteHeader() {
  return (
    <SiteHeaderShell>
      <Suspense fallback={<div className="h-8 w-32" />}>
        <UserMenu />
      </Suspense>
    </SiteHeaderShell>
  );
}
