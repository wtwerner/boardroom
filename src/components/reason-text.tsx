import Link from "next/link";
import { type TasteReason, tasteParts } from "@/lib/taste-words";

/** A taste reason in words, with the game it names linked to its page: "Like [Brass], which you love" */
export function ReasonText({ reason, who, nameOf }: { reason: TasteReason; who: string | null; nameOf: (userId: string) => string }) {
  const [before, game, after] = tasteParts(reason, who, nameOf);
  return (
    <>
      {before}
      {game && (
        <Link href={`/games/${game.id}`} className="font-medium underline decoration-current/30 underline-offset-2 hover:decoration-current">
          {game.name}
        </Link>
      )}
      {after}
    </>
  );
}
