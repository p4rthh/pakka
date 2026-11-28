import type { Metadata, Viewport } from "next";
import { Doto, Geist, Geist_Mono, Instrument_Serif, Noto_Sans_Devanagari } from "next/font/google";
import "./tokens.css";
import "./globals.css";

// Fonts are downloaded at build time and served from this app: nothing is
// fetched from Google at runtime.
const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });
const deva = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["400", "500", "600"], variable: "--font-deva", display: "swap" });
const dot = Doto({ subsets: ["latin"], weight: ["700"], variable: "--font-dot", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif", display: "swap" });

export const metadata: Metadata = {
  title: "Pakka: phone orders to pakka bills",
  description: "Voice-first order desk for Indian shops: phone calls become priced bills, packing slips and WhatsApp confirmations.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f4f3ee" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="hi-Latn" className={`${sans.variable} ${mono.variable} ${serif.variable} ${deva.variable} ${dot.variable}`}>
      <body>{children}</body>
    </html>
  );
}
