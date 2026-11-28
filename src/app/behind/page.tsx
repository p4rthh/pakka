import type { Metadata } from "next";
import BehindApp from "@/ui/BehindApp";

export const metadata: Metadata = { title: "Pakka: behind the call" };

export default function Behind() {
  return <BehindApp />;
}
