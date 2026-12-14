import type { Metadata } from "next";
import { BridgeScreen } from "@/components/bridge/BridgeScreen";

export const metadata: Metadata = { title: "Bridge" };

export default function BridgePage() {
  return <BridgeScreen />;
}
