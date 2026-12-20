import { listPartyFeatures } from "sina/data/features";
import { listCampaignActivity } from "sina/data/activity";
import {
  getCampaignTable,
  listCampaignMaps,
  listPartyMembers,
  listPartySheets,
} from "sina/data/campaigns";
import { getCampaignCombat } from "sina/data/combat";
import { getCharacter } from "sina/data/characters";
import {
  listCampaignContainers,
  listContainerItems,
} from "sina/data/containers";
import { listPartyPurses } from "sina/data/currency";
import { listPartyInventory } from "sina/data/inventory";
import { listPartySpells } from "sina/data/spells";
import {
  listCampaignTokenTemplates,
  listMapPlacedTokens,
} from "sina/data/tokens";
import { MAX_ACTIVITY_ENTRIES, readActivityLog } from "sina/rules/activity";

import { loadTableDisplay } from "@/app/dashboard/campaign/[id]/play/load-table-display";
import { logFailure } from "@/lib/errors";
import { createClient, getCurrentUser } from "@/lib/supabase";
import { readTableSliceQuery } from "@/lib/table-slices";

/**
 * "Read me back the part of the table that just moved."
 *
 * The replacement for `router.refresh()` on the table, and the difference is
 * scope: a refresh re-runs `loadTable`'s nine or ten queries and re-renders
 * every Server Component on the page. This runs one auth call and the one or two
 * queries the caller needs, and renders nothing.
 *
 * A ROUTE AND NOT A SERVER ACTION, which it was, for the reason the searches
 * are routes: Next dispatches a browser's Actions one at a time. Every doorbell
 * at a busy table asks for a read, so the next token moved or hit point spent
 * stood in line behind all of them — the lag everybody else saw before a move
 * reached them, and the stale answers that put a piece back where it had been.
 *
 * Every list goes through the same definer functions and `select()` lists
 * `loadTable` uses, so RLS decides what comes back exactly as it does on a full
 * render. `characters` is a bandwidth measure and never a permission.
 *
 * A failure comes back as an absent slice rather than an error status: every
 * caller is reconciling after something that has already happened.
 */
/** Behind a session, and stale the moment anybody at the table does anything. */
const UNCACHED = { "cache-control": "private, no-store" };

export async function GET(request, { params }) {
  const { id: campaignId } = await params;
  const want = readTableSliceQuery(request.nextUrl.searchParams);

  const supabase = await createClient();
  const { user } = await getCurrentUser(supabase);

  if (!user) {
    return Response.json(null, { status: 401, headers: UNCACHED });
  }

  if (request.nextUrl.searchParams.get("display") === "1") {
    const display = await loadTableDisplay(supabase, campaignId, want);
    return Response.json(display?.slices ?? null, {
      status: display ? 200 : 404,
      headers: UNCACHED,
    });
  }

  const ids = (want.characterIds ?? []).filter(Boolean);

  const [
    activity,
    party,
    templates,
    inventory,
    purses,
    spells,
    sheets,
    seat,
    containers,
    features,
    maps,
    table,
  ] = await Promise.all([
    want.activity
      ? listCampaignActivity(supabase, campaignId, MAX_ACTIVITY_ENTRIES)
      : null,
    want.party ? listPartyMembers(supabase, campaignId) : null,
    /* The hand, beside the board rather than after it: a piece invented since
       this page rendered is one the palette has no picture for. */
    want.tokens ? listCampaignTokenTemplates(supabase, campaignId) : null,
    want.inventory ? listPartyInventory(supabase, ids) : null,
    want.purses ? listPartyPurses(supabase, campaignId) : null,
    want.spells ? listPartySpells(supabase, ids) : null,
    /* The party's slots, for the head of the table: `campaign_sheets` answers
         the campaign's owner alone. */
    want.sheets ? listPartySheets(supabase, campaignId) : null,
    /* And a player's own, which no party-wide read hands back — the columns
         are on `characters`, where RLS is "your own characters". */
    want.seatCharacterId
      ? getCharacter(supabase, { id: want.seatCharacterId, userId: user.id })
      : null,
    /* The shelf. What is INSIDE waits on it — the ids are the query — so
       that is fetched below rather than here. */
    want.containers ? listCampaignContainers(supabase, campaignId) : null,
    want.features ? listPartyFeatures(supabase, ids) : null,
    /* The shelf of maps and what is standing on the table. Both together or
       neither: a switcher that knew the pictures but not which one is up would
       show the party's own board as unlit.

       The shelf is also read for the pieces, whose query is `map_id in (…)` —
       so a board asked for on its own still pays for it. */
    want.maps || want.tokens ? listCampaignMaps(supabase, campaignId) : null,
    want.combat
      ? getCampaignCombat(supabase, campaignId)
      : want.maps
        ? getCampaignTable(supabase, campaignId)
        : null,
  ]);

  const shelf = slice("listCampaignContainers", containers);
  const pictures = slice("listCampaignMaps", maps);

  /* Both wait on a list of ids from the wave above. One wait for the two. */
  const [containerItems, placed] = await Promise.all([
    shelf
      ? listContainerItems(
          supabase,
          shelf.map((container) => container.id),
        )
      : null,
    want.tokens && pictures
      ? listMapPlacedTokens(
          supabase,
          pictures.map((map) => map.id),
        )
      : null,
  ]);

  return Response.json(
    {
      /* Which packs and books this answer speaks for. A row list alone cannot say
       that a pack is now EMPTY, so the ids come back beside it. */
      characterIds: ids,

      /* What the party can do. Scoped to `ids` for bandwidth and never for
       permission: the SELECT policy hands the whole table's over either way. */
      features: slice("listPartyFeatures", features),

      // Read here rather than in the browser, as page.jsx does it: the payload is
      // jsonb, and the rules layer is what keeps a row written by an older
      // migration from reaching the panel as "undefined × undefined".
      activity: slice("listCampaignActivity", activity, readActivityLog),
      party: slice("listPartyMembers", party),
      inventory: slice("listPartyInventory", inventory),
      purses: slice("listPartyPurses", purses),
      spells: slice("listPartySpells", spells),

      /* Both halves together, always: a chest that arrives without its rows is
       a chest that opens onto nothing. */
      containers: shelf,
      containerItems: slice("listContainerItems", containerItems),

      // One shape for both, because the store reads one thing out of either: a
      // seat's own row and a party sheet both carry an `id` and `spell_slots`.
      sheets: sheetRows(sheets, seat),

      /* What is on the board, and the pieces it is drawn from. Both together or
       neither, for the reason the shelf and the active map are: a placement
       naming a piece this chair has no picture for draws nothing. */
      tokens: slice("listMapPlacedTokens", placed),
      templates: slice("listCampaignTokenTemplates", templates),

      /* The backstop behind the switcher's own broadcast: a chair that missed
       the message, or joined after it, asks the database instead. */
      maps: want.maps ? pictures : undefined,
      mapHidden: want.maps ? table?.data?.table_map_hidden : undefined,
      activeMapId: slice(
        "getCampaignTable",
        table,
        (row) => row?.active_map_id ?? null,
      ),

      /* The whole of the fight, off the same row. Read through the rules layer in
       the store rather than here — see `setCombat` in table-state.jsx. */
      combat: want.combat
        ? slice("getCampaignCombat", table, (row) => row ?? undefined)
        : undefined,
    },
    { headers: UNCACHED },
  );
}

/** Absent for a slice nobody asked for, and for one that could not be read. */
function slice(action, result, read = (rows) => rows) {
  if (!result) {
    return undefined;
  }

  if (result.error) {
    logFailure(action, result.error);
    return undefined;
  }

  return read(result.data);
}

function sheetRows(party, seat) {
  const rows = slice("listPartySheets", party);
  const mine = slice("table/getCharacter", seat);

  if (!rows && !mine) {
    return undefined;
  }

  return [...(rows ?? []), ...(mine ? [mine] : [])];
}
