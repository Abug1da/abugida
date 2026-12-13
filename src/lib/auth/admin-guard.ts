interface ViewerLike {
  id: string;
  email: string;
  isAdmin: boolean;
}

export interface AdminViewer {
  id: string;
  email: string;
  isAdmin: true;
}

interface AdminPageGuardDeps {
  getViewer: () => Promise<ViewerLike | null>;
  redirect: (url: string) => never;
  notFound: () => never;
}

/**
 * Server-side admin gate for `/admin` pages and layouts.
 * Logged-out visitors are sent to `/login`; signed-in non-admins get a 404 so the
 * existence of admin routes is not exposed as a separate authorization error.
 */
export async function enforceAdminPage(deps: AdminPageGuardDeps): Promise<AdminViewer> {
  const viewer = await deps.getViewer();
  if (!viewer) {
    deps.redirect("/login");
  }
  if (!viewer.isAdmin) {
    deps.notFound();
  }
  return { id: viewer.id, email: viewer.email, isAdmin: true };
}

export const ADMIN_ACCESS_DENIED = { ok: false, error: "Admin access required." } as const;
