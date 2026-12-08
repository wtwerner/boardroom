import { redirect } from "next/navigation";

/** Email is a section of Settings now: links to the page it had go there */
export default function Moved() {
  redirect("/settings#mail-server");
}
