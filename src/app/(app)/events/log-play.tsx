import { Plus } from "lucide-react";
import { NIGHT_NAMES, TRACK_WINS } from "@/config";
import { buttonClass } from "@/components/ui";
import { SheetButton } from "@/components/sheet";
import { nightsFor, requireUser } from "@/lib/session";
import { getAllGamesForPicker, getPlayers } from "@/lib/queries";
import { canPostToDiscord } from "@/lib/discord";
import { hasBggToken } from "@/lib/bgg";
import { LogPlayForm } from "./log-play-form";

/** Log a play, in a sheet: on Events, and on a game's page with that game picked (`gameId`) */
export async function LogPlay({ gameId, variant = "primary" }: { gameId?: number; variant?: "primary" | "secondary" }) {
  const me = await requireUser();
  const member = me.access === "member";
  const [games, players] = await Promise.all([getAllGamesForPicker(), getPlayers()]);
  const canPost = Object.fromEntries(nightsFor(me).map((n) => [n, canPostToDiscord(n)]));
  // What's sent to the browser is readable there: a casual account's page doesn't carry the core group's night's name
  const nightNames = member ? NIGHT_NAMES : { core: "", casual: NIGHT_NAMES.casual };
  return (
    <SheetButton
      title="Log a play"
      wide
      className={buttonClass(variant, variant === "secondary" ? "py-1.5" : undefined)}
      label={
        <>
          <Plus className="size-4" /> Log a play
        </>
      }
    >
      <LogPlayForm games={games} players={players} canPost={canPost} nightNames={nightNames} canSearchBgg={hasBggToken()} gameId={gameId} trackWins={TRACK_WINS} />
    </SheetButton>
  );
}
