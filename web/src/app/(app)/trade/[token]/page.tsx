import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAddress, isAddress } from "viem";
import { TokenScreen } from "@/components/trade/TokenScreen";

export const metadata: Metadata = { title: "Trade" };

export default async function TokenPage({ params }: PageProps<"/trade/[token]">) {
  const { token } = await params;
  if (!isAddress(token, { strict: false })) notFound();
  return <TokenScreen token={getAddress(token)} />;
}
