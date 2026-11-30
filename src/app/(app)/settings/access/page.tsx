import { redirect } from "next/navigation";

/** People and access is a section of Settings now: links to the page it had go there */
export default function Moved() {
  redirect("/settings#people");
}
