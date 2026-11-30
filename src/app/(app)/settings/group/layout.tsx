import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { DISCORD_BOT, DISCORD_SIGN_IN } from "@/config";
import { PageHeader, TextLink } from "@/components/ui";
import { GroupSettingsNav } from "./group-nav";

/** Each section of Group settings is its own page, saved on its own */
const SECTIONS = [
  { href: "/settings/group", label: "General" },
  { href: "/settings/group/events", label: "Events" },
  { href: "/settings/group/joining", label: "Joining" },
  { href: "/settings/group/rankings", label: "Rankings" },
  { href: "/settings/group/email", label: "Email" },
];

/** Only a site with Discord mentions it */
const DISCORD_SECTION = { href: "/settings/group/discord", label: "Discord" };

export default function GroupSettingsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Group settings" />
      <TextLink href="/settings" className="-mt-3 mb-5 inline-flex items-center gap-1">
        <ArrowLeft className="size-3.5" aria-hidden /> Settings
      </TextLink>
      <div className="lg:grid lg:grid-cols-[10rem_minmax(0,42rem)] lg:gap-10">
        <GroupSettingsNav sections={DISCORD_BOT || DISCORD_SIGN_IN ? [...SECTIONS, DISCORD_SECTION] : SECTIONS} />
        <div className="min-w-0">{children}</div>
      </div>
    </>
  );
}
