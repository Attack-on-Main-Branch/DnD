"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { characterHandle } from "sina/rules/character";
import {
  skinTradeOptions,
  skinTradeSides,
  validateSkinTrade,
} from "sina/rules/skin-trades";

import { answerTradeOffer, sendTradeOffer } from "@/app/actions/skin-trades";
import {
  startNavigationProgress,
  stopNavigationProgress,
} from "@/app/components/navigation-progress-control";
import { useLiveRefresh } from "@/app/components/notifications/use-live-refresh";
import Button from "@/app/components/ui/button";
import CheckField from "@/app/components/ui/check-field";
import ConfirmDialog from "@/app/components/ui/confirm-dialog";
import { LABEL_CLASSES } from "@/app/components/ui/field-styles";
import SelectMenu from "@/app/components/ui/select-menu";
import { surfaceClasses } from "@/app/components/ui/surface";
import { bannerSkinDetails } from "@/app/dashboard/banner-presentation";
import BannerSkinArt from "@/app/dashboard/banner-skin-art";
import {
  diceColorHex,
  diceSkinDetails,
  diceSkinPictures,
} from "@/app/dashboard/character-presentation";
import DicePicture from "@/app/dashboard/dice-picture";
import { TRADE_OFFER_QUERY } from "@/lib/routes";

const CARD_CLASSES = surfaceClasses({
  variant: "plain",
  className: "rounded-xl p-4 sm:p-5",
});
const TWO_COLUMNS = "grid min-w-0 gap-4 sm:grid-cols-2";
const STATUS_LABEL = {
  pending: "Awaiting reply",
  accepted: "Accepted",
  declined: "Declined",
  cancelled: "Withdrawn",
  countered: "Counteroffer sent",
  replaced: "Replaced",
  unavailable: "Unavailable",
};
const ANSWER_MESSAGE = {
  accepted: "Trade complete. Your collection has been updated.",
  declined: "Offer declined.",
  cancelled: "Offer withdrawn.",
  unavailable: "The offer is no longer available. No skins were exchanged.",
};

function partnerKey(campaignId, characterId) {
  return `${campaignId}:${characterId}`;
}

export default function SheetTrades({
  characterId,
  diceColor,
  owned,
  partners,
  trades,
}) {
  const router = useRouter();
  const linkedId = useSearchParams().get(TRADE_OFFER_QUERY)?.toLowerCase();
  const composerRef = useRef(null);
  const [draft, setDraft] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [pending, startTransition] = useTransition();
  const color = diceColorHex(diceColor);
  const hasLinkedOffer = trades.some((trade) => trade.id === linkedId);

  useLiveRefresh({
    channel: `skin-trades:${characterId}`,
    table: "skin_trades",
    onChange: () => router.refresh(),
  });

  useEffect(() => {
    if (!hasLinkedOffer) return;
    const card = document.getElementById(`trade-${linkedId}`);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: "nearest" });
  }, [hasLinkedOffer, linkedId]);

  useEffect(() => {
    if (!draft) return;
    composerRef.current?.focus({ preventScroll: true });
    composerRef.current?.scrollIntoView({ block: "nearest" });
  }, [draft]);

  const partnersByKey = new Map(
    partners.map((partner) => [
      partnerKey(partner.campaign_id, partner.character_id),
      partner,
    ]),
  );
  const incoming = [];
  const sent = [];
  const history = [];
  for (const trade of trades) {
    const list =
      trade.status !== "pending"
        ? history
        : trade.sender_id === characterId
          ? sent
          : incoming;
    list.push(trade);
  }
  const openPartners = new Set(
    [...incoming, ...sent].map((trade) =>
      partnerKey(
        trade.campaign_id,
        trade.sender_id === characterId ? trade.recipient_id : trade.sender_id,
      ),
    ),
  );
  const newPartners = partners.filter(
    (partner) =>
      !openPartners.has(partnerKey(partner.campaign_id, partner.character_id)),
  );

  function run(work, onSuccess) {
    setFeedback(null);
    startNavigationProgress();
    startTransition(async () => {
      try {
        const result = await work();
        setFeedback(
          result.kind === "rejected"
            ? { error: result.message }
            : { message: onSuccess(result.data) },
        );
      } catch {
        setFeedback({ error: "Could not update the trade. Please try again." });
      } finally {
        stopNavigationProgress();
      }
    });
  }

  function answer(trade, decision) {
    setConfirm(null);
    run(
      () => answerTradeOffer(trade.id, decision),
      (status) => ANSWER_MESSAGE[status],
    );
  }

  function openDraft(trade = null) {
    setFeedback(null);
    setDraft({ trade });
  }

  const renderOffer = (trade) => {
    const outgoing = trade.sender_id === characterId;
    const partner = partnersByKey.get(
      partnerKey(
        trade.campaign_id,
        outgoing ? trade.recipient_id : trade.sender_id,
      ),
    );
    const sides = skinTradeSides(trade, characterId);
    const open = trade.status === "pending";
    const options =
      open && partner ? skinTradeOptions(owned, partner.skins) : null;
    const unavailable =
      open &&
      (!options ||
        !sides.give.every((skin) => options.give.includes(skin)) ||
        !sides.receive.every((skin) => options.receive.includes(skin)));
    const handle = outgoing ? trade.recipient_handle : trade.sender_handle;

    return (
      <li key={trade.id}>
        <article
          id={`trade-${trade.id}`}
          tabIndex={-1}
          aria-label={`${outgoing ? "Offer to" : "Offer from"} ${handle}`}
          className={`scroll-mt-24 ${CARD_CLASSES} ${linkedId === trade.id ? "ring-1 ring-gold/65" : ""}`}
        >
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h5 className="font-display font-semibold wrap-anywhere text-ink">
                {outgoing ? "To " : "From "}
                <span className="text-gold">{handle}</span>
              </h5>
              <p className="text-sm wrap-anywhere text-ink/60">
                {trade.campaign_title}
              </p>
            </div>
            <p className="rounded-full border border-gold/20 px-2.5 py-1 text-xs text-ink/75">
              {STATUS_LABEL[trade.status]}
            </p>
          </div>

          <div className={TWO_COLUMNS}>
            <TradeSkins label="You give" skins={sides.give} color={color} />
            <TradeSkins
              label="You receive"
              skins={sides.receive}
              color={color}
            />
          </div>

          {unavailable && (
            <p className="mt-4 text-sm text-ink/70">
              {partner
                ? "Some skins in this offer are no longer available."
                : "This character is no longer available in this campaign."}
            </p>
          )}
          {open && (
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() => answer(trade, outgoing ? "cancel" : "decline")}
              >
                {outgoing ? "Withdraw" : "Decline"}
              </Button>
              {partner && (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() => openDraft(trade)}
                >
                  {outgoing ? "Edit offer" : "Counteroffer"}
                </Button>
              )}
              {!outgoing && !unavailable && (
                <Button disabled={pending} onClick={() => setConfirm(trade)}>
                  Accept
                </Button>
              )}
            </div>
          )}
        </article>
      </li>
    );
  };

  return (
    <section aria-label="Skin trading" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-lg font-semibold text-gold">
          Trade offers
        </h3>
        {newPartners.length > 0 && (
          <Button onClick={() => openDraft()} disabled={pending}>
            New offer
          </Button>
        )}
      </div>

      {partners.length === 0 && (
        <p className="text-sm text-ink/65">
          You need another player character in one of your campaigns to start a
          trade.
        </p>
      )}
      {linkedId && !hasLinkedOffer && (
        <p className="text-sm text-ink/65">
          This offer is no longer available.
        </p>
      )}
      {feedback && (
        <p
          role={feedback.error ? "alert" : "status"}
          className={
            feedback.error ? "text-sm text-red-300" : "text-sm text-gold"
          }
        >
          {feedback.error ?? feedback.message}
        </p>
      )}

      {draft && (
        <TradeComposer
          key={draft.trade?.id ?? "new"}
          headingRef={composerRef}
          characterId={characterId}
          draft={draft.trade}
          closed={
            draft.trade &&
            !trades.some(
              (trade) =>
                trade.id === draft.trade.id && trade.status === "pending",
            )
          }
          newPartners={newPartners}
          partnersByKey={partnersByKey}
          owned={owned}
          color={color}
          pending={pending}
          cancel={() => setDraft(null)}
          submit={(offer) =>
            run(
              () => sendTradeOffer(offer),
              () => {
                setDraft(null);
                return draft.trade?.recipient_id === characterId
                  ? "Counteroffer sent."
                  : "Offer sent.";
              },
            )
          }
        />
      )}

      <OfferList
        label="Incoming"
        empty="No incoming offers."
        trades={incoming}
        renderOffer={renderOffer}
      />
      <OfferList
        label="Sent"
        empty="No offers awaiting a reply."
        trades={sent}
        renderOffer={renderOffer}
      />
      {history.length > 0 && (
        <OfferList
          label="Recent trades"
          trades={history}
          renderOffer={renderOffer}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title="Accept this trade?"
        description={`The skins in this offer will be exchanged with ${confirm?.sender_handle ?? "the other player"} immediately. Any equipped skin you give away will switch to Classic.`}
        confirmLabel="Accept trade"
        confirmVariant="primary"
        onConfirm={() => answer(confirm, "accept")}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}

function OfferList({ label, empty, trades, renderOffer }) {
  return (
    <section className="space-y-2" aria-label={label}>
      <h4 className={LABEL_CLASSES}>{label}</h4>
      {trades.length > 0 ? (
        <ul className="space-y-3">{trades.map(renderOffer)}</ul>
      ) : (
        <p className="text-sm text-ink/55">{empty}</p>
      )}
    </section>
  );
}

function TradeComposer({
  headingRef,
  characterId,
  draft,
  closed,
  newPartners,
  partnersByKey,
  owned,
  color,
  pending,
  submit,
  cancel,
}) {
  const outgoing = draft?.sender_id === characterId;
  const previousPartner = draft
    ? partnerKey(
        draft.campaign_id,
        outgoing ? draft.recipient_id : draft.sender_id,
      )
    : "";
  const options = newPartners.map((partner) => ({
    value: partnerKey(partner.campaign_id, partner.character_id),
    label: `${characterHandle(partner)} · ${partner.campaign_title}`,
  }));
  const [selected, setSelected] = useState(
    () => previousPartner || (options.length === 1 ? options[0].value : ""),
  );
  const [selection, setSelection] = useState(() =>
    draft ? skinTradeSides(draft, characterId) : { give: [], receive: [] },
  );
  const selectable =
    draft || options.some((option) => option.value === selected);
  const partner = selectable ? partnersByKey.get(selected) : null;
  const { give, receive } = partner
    ? skinTradeOptions(owned, partner.skins)
    : { give: [], receive: [] };
  const offered = selection.give.filter((skin) => give.includes(skin));
  const requested = selection.receive.filter((skin) => receive.includes(skin));
  const offer = {
    campaignId: partner?.campaign_id,
    senderId: characterId,
    recipientId: partner?.character_id,
    previousId: draft?.id,
    offered,
    requested,
  };
  const canSend = !closed && !pending && !validateSkinTrade(offer);

  function toggle(side, skin) {
    setSelection((current) => ({
      ...current,
      [side]: current[side].includes(skin)
        ? current[side].filter((key) => key !== skin)
        : [...current[side], skin],
    }));
  }

  return (
    <form
      className={CARD_CLASSES}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) {
          submit(offer);
        } else {
          stopNavigationProgress();
        }
      }}
    >
      <h4
        ref={headingRef}
        tabIndex={-1}
        className="mb-4 scroll-mt-24 font-display font-semibold text-gold"
      >
        {draft
          ? outgoing
            ? "Edit offer"
            : "Make a counteroffer"
          : "New offer"}
      </h4>

      {draft ? (
        <p className="mb-4 text-sm text-ink/75">
          {outgoing ? draft.recipient_handle : draft.sender_handle} ·{" "}
          {draft.campaign_title}
        </p>
      ) : (
        <div className="mb-4">
          <SelectMenu
            label="Campaign member"
            name="tradePartner"
            options={options}
            value={partner ? selected : ""}
            placeholder="Choose a campaign member"
            disabled={pending || options.length === 0}
            onChange={(value) => {
              if (value === selected) return;
              setSelected(value);
              setSelection({ give: [], receive: [] });
            }}
          />
        </div>
      )}

      {partner && !closed && (
        <div className={TWO_COLUMNS}>
          <TradeSkins
            label="You give"
            skins={give}
            color={color}
            selected={offered}
            toggle={(skin) => toggle("give", skin)}
            disabled={pending}
          />
          <TradeSkins
            label="You receive"
            skins={receive}
            color={color}
            selected={requested}
            toggle={(skin) => toggle("receive", skin)}
            disabled={pending}
          />
        </div>
      )}
      {closed ? (
        <p className="text-sm text-ink/65">
          This offer has already been answered or withdrawn.
        </p>
      ) : (
        draft &&
        (offered.length !== selection.give.length ||
          requested.length !== selection.receive.length) && (
          <p className="mt-4 text-sm text-ink/65">
            Some skins from the original offer are no longer available.
          </p>
        )
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" disabled={pending} onClick={cancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canSend}>
          {pending
            ? "Sending…"
            : draft
              ? outgoing
                ? "Resend offer"
                : "Send counteroffer"
              : "Send offer"}
        </Button>
      </div>
    </form>
  );
}

function TradeSkins({ label, skins, color, selected, toggle, disabled }) {
  return (
    <fieldset
      className="min-w-0 rounded-lg border border-gold/15 p-3"
      disabled={disabled}
    >
      <legend className="px-1 text-sm font-medium text-ink/85">
        {label}
        {selected && (
          <span className="ml-1 text-xs text-ink/55">
            ({selected.length} selected)
          </span>
        )}
      </legend>
      {skins.length === 0 ? (
        <p className="text-sm text-ink/55">
          {toggle ? "No tradable skins" : "No skins"}
        </p>
      ) : (
        <ul
          className={`grid gap-2 ${toggle ? "scroll-gold max-h-72 overflow-y-auto p-1" : ""}`}
        >
          {skins.map((key) => (
            <li key={key}>
              {toggle ? (
                <CheckField
                  label={<SkinPreview skinKey={key} color={color} />}
                  checked={selected.includes(key)}
                  onChange={() => toggle(key)}
                />
              ) : (
                <SkinPreview skinKey={key} color={color} />
              )}
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

function SkinPreview({ skinKey, color }) {
  const [kind, skin] = skinKey.split(":");
  const isDice = kind === "dice";
  const details = isDice ? diceSkinDetails(skin) : bannerSkinDetails(skin);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex w-14 shrink-0 items-center justify-center">
        {isDice ? (
          <DicePicture
            picture={diceSkinPictures(skin).tile}
            color={color}
            className="size-9"
          />
        ) : (
          <span
            aria-hidden="true"
            className="relative isolate aspect-banner w-full overflow-hidden rounded-sm bg-surface ring-1 ring-gold/20"
          >
            <BannerSkinArt
              skin={skin}
              diceColor={color}
              animated={false}
              sizes="3.5rem"
            />
          </span>
        )}
      </span>
      <span className="min-w-0 text-sm wrap-anywhere">
        {details.value === skin ? details.label : skin}
        <span className={`block text-xs ${details.rarity.text}`}>
          {details.rarity.label} {isDice ? "dice" : "banner"}
        </span>
      </span>
    </span>
  );
}
