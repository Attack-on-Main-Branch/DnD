import { classifyDatabaseError } from "./database-errors.js";

const COLUMNS =
  "id, campaign_id, campaign_title, sender_id, sender_handle, recipient_id, recipient_handle, terms, status, created_at, closed_at";
const RECENT_TRADES = 12;
const TRADE_ERRORS = new Set([
  "not_signed_in",
  "trade_closed",
  "trade_invalid",
  "trade_items_unavailable",
  "trade_partner_unavailable",
]);

function failure(error) {
  const reason = TRADE_ERRORS.has(error.message)
    ? error.message
    : error.code === "23505"
      ? "trade_pending"
      : classifyDatabaseError(error);
  return { data: null, error: { reason, detail: error.message } };
}

export async function listSkinTradePartners(supabase, characterId) {
  const { data, error } = await supabase.rpc("skin_trade_partners", {
    p_character_id: characterId,
  });
  return error ? failure(error) : { data: data ?? [], error: null };
}

export async function listSkinTrades(supabase, characterId, linkedId) {
  const trades = () =>
    supabase
      .from("skin_trades")
      .select(COLUMNS)
      .or(`sender_id.eq.${characterId},recipient_id.eq.${characterId}`);

  const [active, recent] = await Promise.all([
    trades()
      .or(
        linkedId ? `status.eq.pending,id.eq.${linkedId}` : "status.eq.pending",
      )
      .order("created_at", { ascending: false }),
    trades()
      .neq("status", "pending")
      .order("closed_at", { ascending: false })
      .limit(RECENT_TRADES),
  ]);
  const error = active.error ?? recent.error;
  if (error) return failure(error);

  const byId = new Map(
    [...active.data, ...recent.data].map((trade) => [trade.id, trade]),
  );
  return { data: [...byId.values()], error: null };
}

export async function sendSkinTrade(supabase, offer) {
  const { data, error } = await supabase.rpc("send_skin_trade", {
    p_campaign_id: offer.campaignId,
    p_sender_id: offer.senderId,
    p_recipient_id: offer.recipientId,
    p_offered: offer.offered,
    p_requested: offer.requested,
    p_previous_id: offer.previousId ?? null,
  });
  return error ? failure(error) : { data, error: null };
}

export async function resolveSkinTrade(supabase, id, decision) {
  const { data, error } = await supabase.rpc("resolve_skin_trade", {
    p_trade_id: id,
    p_decision: decision,
  });
  return error ? failure(error) : { data, error: null };
}
