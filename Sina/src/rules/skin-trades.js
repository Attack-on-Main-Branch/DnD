import { DEFAULT_DICE_SKIN, DICE_SKIN_VALUES } from "./character.js";
import { DEFAULT_BANNER_SKIN, BANNER_SKIN_VALUES } from "./skins.js";
import { isUuid } from "./text.js";

const TRADE_SKINS = [
  ...DICE_SKIN_VALUES.filter((skin) => skin !== DEFAULT_DICE_SKIN).map(
    (skin) => `dice:${skin}`,
  ),
  ...BANNER_SKIN_VALUES.filter((skin) => skin !== DEFAULT_BANNER_SKIN).map(
    (skin) => `banner:${skin}`,
  ),
];

const TRADE_DECISIONS = ["accept", "decline", "cancel"];

function availableTradeSkins(owned, otherOwned) {
  return TRADE_SKINS.filter(
    (key) => owned.includes(key) && !otherOwned.includes(key),
  );
}

export function skinTradeOptions(owned, otherOwned) {
  return {
    give: availableTradeSkins(owned, otherOwned),
    receive: availableTradeSkins(otherOwned, owned),
  };
}

export function skinTradeSides(trade, characterId) {
  const outgoing = trade.sender_id === characterId;
  const offered = trade.terms
    .filter((term) => term.side === "offered")
    .map((term) => term.key);
  const requested = trade.terms
    .filter((term) => term.side === "requested")
    .map((term) => term.key);
  return outgoing
    ? { give: offered, receive: requested }
    : { give: requested, receive: offered };
}

function isTradeSelection(skins) {
  return (
    Array.isArray(skins) &&
    skins.length <= TRADE_SKINS.length &&
    new Set(skins).size === skins.length &&
    skins.every((skin) => TRADE_SKINS.includes(skin))
  );
}

export function validateSkinTrade(offer) {
  if (
    !isUuid(offer?.campaignId) ||
    !isUuid(offer.senderId) ||
    !isUuid(offer.recipientId) ||
    offer.senderId.toLowerCase() === offer.recipientId.toLowerCase() ||
    (offer.previousId != null && !isUuid(offer.previousId))
  ) {
    return "trade_invalid";
  }
  if (!isTradeSelection(offer.offered) || !isTradeSelection(offer.requested)) {
    return "trade_items_unavailable";
  }
  return offer.offered.length + offer.requested.length === 0
    ? "trade_empty"
    : null;
}

export function isSkinTradeDecision(id, decision) {
  return isUuid(id) && TRADE_DECISIONS.includes(decision);
}
