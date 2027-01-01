import "server-only";
import { notFound, redirect } from "next/navigation";
import { enforceAdminPage, type AdminViewer } from "./admin-guard";
import { getViewer } from "./viewer";

/** Verifies the current request belongs to an admin; redirects logged-out visitors and 404s non-admins. */
export async function requireAdmin(): Promise<AdminViewer> {
  return enforceAdminPage({ getViewer, redirect, notFound });
}
