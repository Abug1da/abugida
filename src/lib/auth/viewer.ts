import "server-only";
import { cache } from "react";
import { getSession } from "./server";

export type Viewer = { id: string; email: string; isAdmin: boolean };

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await getSession();
  if (!session) return null;
  return { id: session.user.id, email: session.user.email, isAdmin: session.user.role === "admin" };
});
