import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { PageHeader, TextLink } from "@/components/ui";
import { GroupSettingsNav } from "./group-nav";

/** Each section of Group settings is its own page, saved on its own */
const SECTIONS = [
  { href: "/settings/group", label: "General" },
  { href: "/settings/group/events", label: "Events" },
  { href: "/settings/group/joining", label: "Joining" },
  { href: "/settings/group/rankings", label: "Rankings" },
  { href: "/settings/group/email", label: "Email" },
  { href: "/settings/group/discord", label: "Discord" },
];

export default function GroupSettingsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Group settings" />
      <TextLink href="/settings" className="-mt-3 mb-5 inline-flex items-center gap-1">
        <ArrowLeft className="size-3.5" aria-hidden /> Settings
      </TextLink>
      <div className="lg:grid lg:grid-cols-[10rem_minmax(0,42rem)] lg:gap-10">
        <GroupSettingsNav sections={SECTIONS} />
        <div className="min-w-0">{children}</div>
      </div>
    </>
  );
}
