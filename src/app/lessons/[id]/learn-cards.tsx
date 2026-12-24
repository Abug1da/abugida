"use client";

import { Fragment } from "react";
import type { LearnRow } from "@/lib/fidel/learn";
import { cn } from "@/lib/utils";
import { ListenButton, useListen } from "./listen";

export function LearnCards({ rows }: { rows: LearnRow[] }) {
  const { listen, problem } = useListen();

  return (
    <>
      {rows.map((row) => (
        <section key={row.family} aria-labelledby={row.family ? `row-${row.family}` : undefined} className="flex flex-col gap-3">
          {row.family && (
            <div className="flex flex-col gap-1">
              <h2 id={`row-${row.family}`} className="text-lg font-semibold">
                <Letter>{row.family}</Letter> row
              </h2>
              {row.sameAs.length > 0 && (
                <p className="max-w-reading text-sm text-muted-foreground">
                  Sounds the same as the{" "}
                  {row.sameAs.map((family, i) => (
                    <Fragment key={family}>
                      {i > 0 && (i === row.sameAs.length - 1 ? " and " : ", ")}
                      <Letter>{family}</Letter>
                    </Fragment>
                  ))}{" "}
                  {row.sameAs.length === 1 ? "row" : "rows"}
                  {row.firstDiffers && ", apart from its first letter"}. Each word has its usual spelling, so you learn{" "}
                  {row.sameAs.length === 1 ? "both" : "them all"}.
                </p>
              )}
            </div>
          )}
          <ul className={cn("grid grid-cols-2 gap-3 lg:grid-cols-6", row.family ? "sm:grid-cols-3" : "sm:grid-cols-4")}>
            {row.cards.map((c) => (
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
        </section>
      ))}
      {problem}
    </>
  );
}

function Letter({ children }: { children: string }) {
  return (
    <span lang="am" translate="no" className="font-ethiopic text-foreground">
      {children}
    </span>
  );
}
