import type { Metadata } from "next";
import { LaunchedScreen } from "@/components/launch/LaunchedScreen";

export const metadata: Metadata = {
  title: "Launched on QORVA",
  description: "Every token launched from QORVA, checked on chain, with its market figures from Montra.",
};

export default function LaunchedPage() {
  return <LaunchedScreen />;
}
