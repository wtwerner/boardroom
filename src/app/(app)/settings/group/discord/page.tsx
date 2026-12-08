import { redirect } from "next/navigation";

/** Discord is a section of Settings now: links to the page it had go there */
export default function Moved() {
  redirect("/settings#discord");
}
