"use server";

import { refresh } from "next/cache";
import { resolveSkinTrade, sendSkinTrade } from "sina/data/skin-trades";
import { isSkinTradeDecision, validateSkinTrade } from "sina/rules/skin-trades";

import { logUncovered } from "@/lib/errors";
import { rejected, sessionRejection } from "@/lib/rejection";
import { createClient, getCurrentUser } from "@/lib/supabase";

const TRADE_COPY = {
  bad_id: "That trade could not be found.",
  not_signed_in: "Your session has expired. Sign in again.",
  trade_closed: "That offer has already been answered or withdrawn.",
  trade_empty: "Choose at least one skin to trade.",
  trade_invalid: "Choose a campaign member to trade with.",
  trade_items_unavailable:
    "Some of those skins are no longer available for this trade.",
  trade_partner_unavailable:
    "Both characters must still be in the same campaign to trade.",
  trade_pending:
    "You already have an open offer with this character in that campaign.",
};

async function runTradeAction(action, work) {
  const supabase = await createClient();
  const { user, error: authError } = await getCurrentUser(supabase);
  if (authError || !user) return sessionRejection(action, authError);

  const { data, error } = await work(supabase);
  refresh();
  if (error) {
    const copy = TRADE_COPY[error.reason];
    logUncovered(action, error, copy);
    return rejected(copy ?? "Could not update the trade. Please try again.");
  }

  return { kind: "success", data };
}

export async function sendTradeOffer(offer) {
  const reason = validateSkinTrade(offer);
  if (reason) return rejected(TRADE_COPY[reason]);

  return runTradeAction("sendTradeOffer", (supabase) =>
    sendSkinTrade(supabase, offer),
  );
}

export async function answerTradeOffer(id, decision) {
  if (!isSkinTradeDecision(id, decision)) return rejected(TRADE_COPY.bad_id);

  return runTradeAction("answerTradeOffer", (supabase) =>
    resolveSkinTrade(supabase, id, decision),
  );
}
