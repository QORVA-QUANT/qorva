import type { Metadata } from "next";
import { Market } from "@/components/trade/Market";

export const metadata: Metadata = { title: "Trade" };

export default function TradePage() {
  return <Market />;
}
