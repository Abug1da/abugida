import "server-only";
import { notFound, redirect } from "next/navigation";
import { getViewer } from "@/lib/fidel/data";
import { enforceAdminPage, type AdminViewer } from "./admin-guard";

/** Verifies the current request belongs to an admin; redirects logged-out visitors and 404s non-admins. */
export async function requireAdmin(): Promise<AdminViewer> {
  return enforceAdminPage({ getViewer, redirect, notFound });
}
