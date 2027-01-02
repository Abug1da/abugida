import { yeseva } from "@/app/fonts";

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

export default function AboutPage() {
  return (
    <main className="flex-1 bg-brand-cream text-brand-navy">
      <div className="mx-auto flex max-w-page flex-col gap-12 px-gutter py-section">
        <h1 className={`${yeseva.className} text-5xl sm:text-7xl`}>
          About <span className="text-brand-red">Us</span>
        </h1>
        <section aria-labelledby="how-it-works">
          <h2 id="how-it-works" className="sr-only">
            How it works
          </h2>
          <ul className="grid gap-8 sm:grid-cols-3">
            {steps.map((step) => (
              <li key={step.title} className="flex flex-col gap-2 border-t border-brand-navy/20 pt-4">
                <h3 className={`${yeseva.className} text-xl`}>{step.title}</h3>
                <p className="leading-relaxed text-brand-navy">{step.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="fidel-sample" className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h2 id="fidel-sample" className={`${yeseva.className} text-3xl tracking-tight`}>
              One letter, seven sounds
            </h2>
            <p className="max-w-reading leading-relaxed text-brand-navy">
              Each fidel letter is a consonant and a vowel together. Change the shape a little and the vowel changes.
            </p>
          </div>
          <ul className="grid grid-cols-7 border-y border-brand-navy/20 py-6 text-center">
            {orders.map((order) => (
              <li key={order.fidel} className="flex flex-col items-center gap-2">
                <span lang="am" className="font-fidel text-3xl leading-snug sm:text-5xl md:text-6xl">
                  {order.fidel}
                </span>
                <span translate="no" className="text-sm text-brand-navy">
                  {order.sound}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}