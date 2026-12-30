import TypingWord from "@/components/typing-word";
import { Yeseva_One } from "next/font/google";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { getViewer, loadResumeTarget } from "@/lib/fidel/data";
import { log } from "@/lib/log";
import { getRequestId } from "@/lib/request-context";
import { cn } from "@/lib/utils";

const yeseva = Yeseva_One({
  weight: "400",
  subsets: ["latin"],
});

// Placeholder copy and content. The seven forms of ለ show how the script works: one consonant,
// seven vowel sounds.
const orders = [
  { fidel: "ለ", sound: "lä" },
  { fidel: "ሉ", sound: "lu" },
  { fidel: "ሊ", sound: "li" },
  { fidel: "ላ", sound: "la" },
  { fidel: "ሌ", sound: "le" },
  { fidel: "ል", sound: "lə" },
  { fidel: "ሎ", sound: "lo" },
];

const steps = [
  {
    title: "Learn the fidel",
    body: "Start with the script. Short lessons introduce a few letters at a time, grouped by sound.",
  },
  {
    title: "Practice",
    body: "Read, listen and answer quick questions until each letter is familiar.",
  },
  {
    title: "Track your progress",
    body: "Your account remembers what you have finished, so you can pick up where you left off.",
  },
];

function LoggedOutCta() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Link
  href="/signup"
  className={`${yeseva.className} inline-flex h-[83px] w-[322px] max-w-full items-center justify-center rounded-full bg-brand-navy text-[30px] text-brand-cream transition-transform hover:scale-105`}
>
  Start Learning
</Link>
      <span className={`${yeseva.className} text-lg text-[#192343]`}>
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
    <main className="flex w-full flex-1 flex-col gap-section pb-section [&>section:not(:first-child)]:mx-auto [&>section:not(:first-child)]:w-full [&>section:not(:first-child)]:max-w-page [&>section:not(:first-child)]:px-gutter">
      <section
  className="relative flex min-h-screen flex-col gap-6 overflow-hidden p-12 md:-mt-20 md:pt-32"
  style={{
    background: "radial-gradient(ellipse at 88% 13%, #EB7774 0%, #FFB47B 41%, #FFD0A1 60%, #FFEBC7 80%, #FFF3D7 100%)",
  }}
>

        <div
  className="absolute top-[8%] right-[10%] flex aspect-square w-[28%] items-center justify-center rounded-full bg-contain bg-no-repeat"
  style={{ backgroundImage: "url('/sun.svg')" }}
>
  <span lang="am" className="font-fidel text-[6vw] text-[#192343]">
    <TypingWord />
  </span>
</div>
        <h1 className={`${yeseva.className} text-[#192343] leading-[0.9] tracking-tight`}>
  <span className="block text-[64px] md:text-[138px]">Learn</span>
  <span className="block text-[76px] md:text-[167px] text-[#BC3828]">Amharic</span>
</h1>
        <p className="max-w-reading text-lg leading-relaxed text-muted-foreground">
          Abugida is a free website for learning Amharic, made for people growing up away from Ethiopia. It starts
          with the fidel, the script Amharic is written in.
        </p>
        <Suspense fallback={<LoggedOutCta />}>
          <HomeCta />
        </Suspense>
        <div
  className="-mx-12 -mb-12 mt-auto aspect-[1440/420] bg-contain bg-bottom bg-no-repeat"
  style={{ backgroundImage: "url('/mountains.svg')" }}
/>
<div
  className="pointer-events-none absolute inset-x-0 bottom-0 aspect-[1440/900] bg-contain bg-bottom bg-no-repeat"
  style={{ backgroundImage: "url('/city.svg')" }}
/>
      </section>

      <section aria-labelledby="how-it-works">
        <h2 id="how-it-works" className="sr-only">
          How it works
        </h2>
        <ul className="grid gap-8 sm:grid-cols-3">
          {steps.map((step) => (
            <li key={step.title} className="flex flex-col gap-2 border-t pt-4">
              <h3 className="text-lg font-semibold">{step.title}</h3>
              <p className="leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="fidel-sample" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 id="fidel-sample" className="text-2xl font-semibold tracking-tight">
            One letter, seven sounds
          </h2>
          <p className="max-w-reading leading-relaxed text-muted-foreground">
            Each fidel letter is a consonant and a vowel together. Change the shape a little and the vowel changes.
          </p>
        </div>
        <ul className="grid grid-cols-7 border-y py-6 text-center">
          {orders.map((order) => (
            <li key={order.fidel} className="flex flex-col items-center gap-2">
              <span lang="am" className="font-fidel text-3xl leading-snug sm:text-5xl md:text-6xl">
                {order.fidel}
              </span>
              <span translate="no" className="text-sm text-muted-foreground">
                {order.sound}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
