import { redirect } from "next/navigation";
import { APP_HOME, APP_TABS, appHref } from "@/lib/appTabs";

/** Old address (/app?tab=swap): sends visitors to the page that replaced it. */
export default async function OldAppPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { tab } = await searchParams;
  const found = APP_TABS.find((t) => t.id === tab);
  redirect(found ? appHref(found.id) : APP_HOME);
}
