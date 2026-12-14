import type { Metadata } from "next";
import { VaultApp } from "@/components/app/VaultApp";

export const metadata: Metadata = { title: "Vault" };

export default function VaultPage() {
  return <VaultApp />;
}
