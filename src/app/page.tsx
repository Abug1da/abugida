import TypingWord from "@/components/typing-word";
import { yeseva } from "@/app/fonts";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { getViewer } from "@/lib/auth/viewer";
import { loadResumeTarget } from "@/lib/fidel/data";
import { log } from "@/lib/log";
import { getRequestId } from "@/lib/request-context";
import { cn } from "@/lib/utils";

function LoggedOutCta() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Link
  href="/signup"
  className={`${yeseva.className} inline-flex h-[clamp(3rem,8svh,83px)] max-w-full items-center justify-center rounded-full bg-brand-navy px-[1.6em] text-[clamp(1.25rem,3svh,30px)] text-brand-cream transition-transform hover:scale-105`}
>
  Start Learning
</Link>
      <span className={`${yeseva.className} text-lg text-brand-navy`}>
  Free, with no ads.
</span>
    </div>
  );
}

async function readResumeTarget() {
  try {
    const viewer = await getViewer();
    if (!viewer) return null;
    return await loadResumeTarget(viewer.id);
  } catch (error) {
    unstable_rethrow(error);
    log.error("Home resume read failed", {
      requestId: await getRequestId(),
      route: "/",
      error,
    });
    return null;
  }
}

async function HomeCta() {
  const resume = await readResumeTarget();
  if (!resume) return <LoggedOutCta />;

  if (resume.kind === "all-complete" || resume.kind === "none") {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href="/lessons" className={cn(buttonVariants({ size: "lg" }), "h-11 px-5 text-base")}>
          {resume.kind === "all-complete" ? "Review lessons" : "Go to lessons"}
        </Link>
        {resume.kind === "all-complete" && (
          <span className="text-sm text-muted-foreground">You&apos;ve finished all lessons.</span>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/lessons/${resume.lesson.id}`} className={cn(buttonVariants({ size: "lg" }), "h-11 px-5 text-base")}>
          {resume.kind === "start" ? "Start learning" : "Continue"}
        </Link>
        <Link href="/lessons" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-5 text-base")}>
          All lessons
        </Link>
      </div>
      <span className="text-sm text-muted-foreground">
        Lesson {resume.lessonNumber}: {resume.lesson.title}
        {resume.kind === "in-progress"
          ? ` · ${resume.remaining} ${resume.remaining === 1 ? "question" : "questions"} left`
          : ""}
      </span>
    </div>
  );
}

export default function Home() {
  return (
    <main className="flex w-full flex-1 flex-col">
      <section
  className="relative isolate flex min-h-[calc(100svh-8rem)] flex-col gap-4 overflow-hidden px-6 pt-8 pb-[25vw] md:-mt-20 md:min-h-svh md:px-12 md:pt-[max(5.5rem,13svh)] md:pb-[22svh]"
  style={{
    background: "var(--homepage-sunset)",
  }}
>

        <div
  className="absolute top-8 right-[5%] -z-20 flex aspect-square w-[28%] items-center justify-center rounded-full bg-contain bg-no-repeat md:top-[max(5rem,11svh)] md:right-[10%] md:max-w-[46svh]"
  style={{ backgroundImage: "url('/sun.svg')" }}
>
  <span lang="am" className="font-fidel text-[min(6vw,9svh)] text-brand-navy">
    <TypingWord />
  </span>
</div>
        <h1 className={`${yeseva.className} text-brand-navy leading-[0.9] tracking-tight`}>
  <span className="block text-[min(11vw,14svh)] md:text-[min(8.5vw,14svh)]">Learn</span>
  <span className="block text-[min(13vw,17svh)] text-brand-red md:text-[min(10.3vw,17svh)]">Amharic</span>
</h1>
        <p className={`${yeseva.className} max-w-reading text-base leading-relaxed text-brand-navy max-md:mt-[5vw] md:w-[52%] lg:text-[clamp(1rem,2svh,1.25rem)]`}>
          Abugida is a free website for learning Amharic, made for people growing up away from Ethiopia. It starts
          with the fidel, the script Amharic is written in.
        </p>
        <Suspense fallback={<LoggedOutCta />}>
          <HomeCta />
        </Suspense>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 aspect-[1440/900] origin-bottom bg-bottom bg-no-repeat"
          style={{
            backgroundImage: "url('/city.svg'), url('/mountains.svg')",
            backgroundSize: "100% auto",
            // Cap the artwork at 88% of the screen height on wide displays.
            transform: "scaleY(min(1, tan(atan2(88svh, 62.5vw))))",
          }}
        />
      </section>
    </main>
  );
}
