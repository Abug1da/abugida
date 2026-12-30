import { yeseva } from "@/app/fonts";

export default function AboutPage() {
  return (
    <main className="min-h-screen bg-[#FFF3D7] px-12 py-20">
      <h1 className={`${yeseva.className} text-7xl text-[#192343]`}>
        About <span className="text-[#BC3828]">Us</span>
      </h1>
    </main>
  );
}