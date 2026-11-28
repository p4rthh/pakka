import type { Metadata, Viewport } from "next";
import { Arimo, Jersey_10, Noto_Sans_Devanagari, Silkscreen, Tinos } from "next/font/google";
import "./tokens.css";
import "./globals.css";

// Fonts are downloaded at build time and served from this app: nothing is
// fetched from Google at runtime.
const display = Tinos({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-display", display: "swap" });
const sans = Arimo({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans", display: "swap" });
const pixel = Silkscreen({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-pixel", display: "swap" });
const pixnum = Jersey_10({ subsets: ["latin"], weight: "400", variable: "--font-pixnum", display: "swap" });
const deva = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["400", "600"], variable: "--font-deva", display: "swap" });

export const metadata: Metadata = {
  title: "Pakka: phone orders to pakka bills",
  description: "Voice-first order desk for Indian shops: phone calls become priced bills, packing slips and WhatsApp confirmations.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#161616" };

// Runs before first paint: skip the intro if it already played this session.
const introGate = `try{if(sessionStorage.getItem("pakka-intro")==="seen")document.documentElement.classList.add("intro-seen")}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="hi-Latn"
      className={`${display.variable} ${sans.variable} ${pixel.variable} ${pixnum.variable} ${deva.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: introGate }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
