import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/admin";
import { loadAdminOverview } from "@/lib/fidel/data";
import { CharactersEditor } from "./characters-editor";

export const metadata: Metadata = { title: "Characters" };

export default async function AdminCharactersPage() {
  await requireAdmin();
  const { families, content } = await loadAdminOverview();

  const ownerByChar: Record<string, { lessonId: string; title: string }> = {};
  for (const item of content.lessons) {
    for (const cid of item.characterIds) {
      ownerByChar[cid] = { lessonId: item.id, title: item.title };
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Characters (ፊደል ገበታ)</h1>
        <p className="max-w-reading text-sm leading-relaxed text-muted-foreground">
          Edit romanizations and audio URLs across all 231 fidel characters. Changes are validated
          against the published course before saving so no quiz loses distinct answer choices.
        </p>
      </div>
      <CharactersEditor
        families={families}
        characters={content.characters}
        ownerByChar={ownerByChar}
      />
    </div>
  );
}
