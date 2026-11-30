import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { DEMO } from "@/config";
import { db, schema } from "@/db";
import { DemoNote } from "@/components/ui";
import { canManageGroup, requireMemberPage } from "@/lib/session";

/**
 * Who's looking at a section of Group settings, and the group's members and admins. Only
 * admins (or every member, while nobody's an admin) can change them.
 */
export async function groupSettingsViewer() {
  const me = await requireMemberPage();
  const [canManage, members] = await Promise.all([
    canManageGroup(),
    db
      .select({ id: schema.user.id, name: schema.user.name, isAdmin: schema.user.isAdmin })
      .from(schema.user)
      .where(eq(schema.user.access, "member"))
      .orderBy(asc(schema.user.name)),
  ]);
  return { me, canManage, members, admins: members.filter((m) => m.isAdmin) };
}

/** What someone who isn't an admin sees instead */
export function AdminsOnly({ admins }: { admins: { name: string }[] }) {
  return (
    <p className="text-sm text-slate">
      Only the group&apos;s admins can change these: {admins.map((a) => a.name).join(", ")}.{" "}
      <Link href="/settings" className="text-accent underline-offset-4 hover:underline">
        Back to settings
      </Link>
    </p>
  );
}

/** Above every section on the demo, where nobody can save */
export function DemoReadOnly() {
  if (!DEMO) return null;
  return <DemoNote>You can&apos;t change these on the demo, since everyone trying it shares one group. On your own group&apos;s site, admins can.</DemoNote>;
}
