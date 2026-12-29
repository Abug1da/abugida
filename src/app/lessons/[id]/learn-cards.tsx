"use client";

import { ListenButton, useListen } from "./listen";

export type Card = { fidel: string; romanization: string; audioUrl: string | null };

export function LearnCards({ cards }: { cards: Card[] }) {
  const { listen, problem } = useListen();

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {cards.map((c) => (
          <li key={c.fidel} className="flex flex-col items-center gap-2 rounded-xl border p-4">
            <span lang="am" className="font-fidel text-5xl leading-snug">
              {c.fidel}
            </span>
            <span translate="no" className="text-muted-foreground">
              {c.romanization || "—"}
            </span>
            {c.audioUrl && <ListenButton fidel={c.fidel} audioUrl={c.audioUrl} listen={listen} />}
          </li>
        ))}
      </ul>
      {problem}
    </>
  );
}
