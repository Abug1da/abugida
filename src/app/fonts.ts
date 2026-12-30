import { Hanken_Grotesk, Noto_Sans_Ethiopic, Noto_Serif_Ethiopic, Yeseva_One } from "next/font/google";
export const yeseva = Yeseva_One({
  weight: "400",
  subsets: ["latin"],
});
// Font files. Which font plays which role is decided in globals.css (the --font-* lines).
const latin = Hanken_Grotesk({ variable: "--font-latin", subsets: ["latin"] });
const fidelSans = Noto_Sans_Ethiopic({ variable: "--font-noto-sans-ethiopic", subsets: ["ethiopic"] });
const fidelSerif = Noto_Serif_Ethiopic({ variable: "--font-noto-serif-ethiopic", subsets: ["ethiopic"] });

export const fontVariables = `${latin.variable} ${fidelSans.variable} ${fidelSerif.variable}`;
