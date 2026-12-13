"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { ADMIN_ACCESS_DENIED } from "@/lib/auth/admin-guard";
import { createFidelAdminStore } from "@/lib/fidel/admin-db";
import {
  createLessonOp,
  moveLessonOp,
  saveLessonOp,
  toggleLessonStatusOp,
  updateCharactersOp,
  type AdminMutationResult,
  type CharacterEditInput,
  type LessonStatusValue,
  type SaveLessonInput,
} from "@/lib/fidel/admin-mutations";
import { getViewer } from "@/lib/fidel/data";
import { elapsedMs, log } from "@/lib/log";
import { getRequestId } from "@/lib/request-context";

async function withAdminErrorLogging<T>(route: string, run: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } catch (error) {
    unstable_rethrow(error);
    log.error("Admin action failed", {
      requestId: await getRequestId(),
      route,
      duration: elapsedMs(startedAt),
      error,
    });
    throw error;
  }
}

function revalidateCoursePaths(lessonId?: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/characters");
  if (lessonId) {
    revalidatePath(`/admin/lessons/${lessonId}`);
    revalidatePath(`/lessons/${lessonId}`);
  }
  revalidatePath("/lessons");
  revalidatePath("/lessons/[id]", "page");
  revalidatePath("/profile");
  revalidatePath("/");
}

export async function createLessonAction(input: {
  id: string;
  title: string;
}): Promise<AdminMutationResult<{ id: string }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:createLesson", async () => {
    const result = await createLessonOp(createFidelAdminStore(), viewer.id, input);
    if (result.ok) {
      revalidateCoursePaths(result.data.id);
    }
    return result;
  });
}

export async function toggleLessonStatusAction(input: {
  id: string;
  status: LessonStatusValue;
  expectedUpdatedAt: string;
}): Promise<AdminMutationResult<{ id: string; status: LessonStatusValue }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:toggleLessonStatus", async () => {
    const result = await toggleLessonStatusOp(createFidelAdminStore(), viewer.id, input);
    if (result.ok) {
      revalidateCoursePaths(result.data.id);
    }
    return result;
  });
}

export async function moveLessonAction(input: {
  id: string;
  direction: "up" | "down";
  expectedNeighborId?: string;
}): Promise<AdminMutationResult<{ moved: boolean }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:moveLesson", async () => {
    const result = await moveLessonOp(createFidelAdminStore(), viewer.id, input);
    if (result.ok && result.data.moved) {
      revalidateCoursePaths(input.id);
    }
    return result;
  });
}

export async function saveLessonAction(
  input: SaveLessonInput,
): Promise<AdminMutationResult<{ id: string; updatedAt: string }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:saveLesson", async () => {
    const result = await saveLessonOp(createFidelAdminStore(), viewer.id, input);
    if (result.ok) {
      revalidateCoursePaths(result.data.id);
    }
    return result;
  });
}

export async function updateCharactersAction(input: {
  edits: CharacterEditInput[];
}): Promise<AdminMutationResult<{ updated: number }>> {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return ADMIN_ACCESS_DENIED;

  return withAdminErrorLogging("action:admin:updateCharacters", async () => {
    const result = await updateCharactersOp(createFidelAdminStore(), input);
    if (result.ok && result.data.updated > 0) {
      revalidateCoursePaths();
    }
    return result;
  });
}
