import type { Metadata } from "next";
import { SwapScreen } from "@/components/swap/SwapScreen";

export const metadata: Metadata = { title: "Swap" };

export default function SwapPage() {
  return <SwapScreen />;
}
