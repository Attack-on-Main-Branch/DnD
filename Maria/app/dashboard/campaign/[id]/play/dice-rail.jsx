"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { DICE, MAX_DICE_COUNT, parseDiceCount } from "sina/rules/dice";

import EyeIcon from "@/app/components/ui/eye-icon";
import { controlClasses } from "@/app/components/ui/field-styles";
import MapMark from "@/app/components/ui/map-mark";

import DieGlyph from "./dice-glyphs";
import { diceCast, diceName } from "./dice-presentation";
import { RollAnnouncement, useDiceTable } from "./dice-table";
import { RAIL_CLASSES, railEntrance } from "./entrance";
import { useTableMaps } from "./table-maps";
import { useTableWorkspace } from "./table-workspace";

/**
 * The dice, stacked down the rail beside the board, with how many of them go at
 * once above and the Dungeon Master's veil under them.
 *
 * Marks and not buttons: no rim, no fill, nothing behind the drawing. A surface
 * around a 36px icon is a second object competing with the icon, and the
 * drawings are solid enough to carry themselves.
 *
 * The colour is not written into any of these classes. Every accent reads
 * `--cast-rest` or `--cast-ink` off whatever is set above it, so the whole rail
 * turns violet on the frame the veil closes — see dice-presentation.js. In the
 * open, `--cast-rest` is the same `text-ink/60` every other mark in the app
 * rests at.
 */

const MARK_CLASSES =
  "grid size-15 place-items-center rounded-full transition-colors duration-300 max-sm:h-11 max-sm:w-full max-sm:touch-manipulation " +
  "text-(--cast-rest) hover:text-(--cast-ink) focus-visible:text-(--cast-ink) " +
  "disabled:cursor-not-allowed disabled:opacity-40";

export default function DiceRail({
  canKeepSecrets,
  phone = false,
  workspace = false,
}) {
  const tableWorkspace = useTableWorkspace();
  const {
    throwing,
    secret,
    setSecret,
    roll,
    warm,
    rollingDisabled,
    playerDicePaused,
    pausePending,
    setPlayerDicePaused,
  } = useDiceTable();

  /* Held as what was TYPED, so the field can be emptied; one is what an empty
     field throws. */
  const [handful, setHandful] = useState("1");

  const count = parseDiceCount(handful) ?? 1;

  // The rail wears the veil's own colour whatever the rest of the table is
  // doing: it says what the NEXT roll will be, not what the last one was.
  const cast = diceCast(secret);

  /* THIS chair's own throw, and nothing else. The rail used to grey out
     whenever the board was lit, which meant somebody else's roll took your
     dice out of your hand — see use-dice-roll.js. */
  const busy = throwing || rollingDisabled;

  /* A handful is for ONE throw: back to a single die as they leave the hand. */
  function throwDice(die) {
    setHandful("1");
    roll(die, count);
  }

  if (workspace) {
    return (
      <div
        className="workspace-dice"
        style={cast.style}
        onPointerEnter={warm}
        onFocusCapture={warm}
      >
        <label className="flex shrink-0 items-center gap-2 text-sm text-ink/75">
          Dice
          <Handful
            phone
            value={handful}
            onChange={setHandful}
            disabled={busy}
          />
        </label>
        <div
          role="group"
          aria-label="Roll dice"
          className="flex items-center gap-1"
        >
          {DICE.map((die) => (
            <button
              key={die.id}
              type="button"
              onClick={() => throwDice(die.id)}
              disabled={busy}
              aria-label={
                secret
                  ? `Roll ${diceName(die.id, count)} in secret`
                  : `Roll ${diceName(die.id, count)}`
              }
              className="workspace-die"
            >
              <DieGlyph die={die.id} className="size-7" />
            </button>
          ))}
        </div>
        {!canKeepSecrets && playerDicePaused && (
          <span role="status" className="text-xs text-ink/70">
            Dice paused by the DM
          </span>
        )}
        {canKeepSecrets &&
          tableWorkspace?.rollTools &&
          createPortal(
            <div className="workspace-roll-switches" style={cast.style}>
              <RollSwitch
                on={secret}
                onChange={setSecret}
                disabled={throwing}
                label="Keep your rolls from the table"
              >
                <EyeIcon crossedOut={secret} className="size-4" />
              </RollSwitch>
              <RollSwitch
                on={playerDicePaused}
                onChange={setPlayerDicePaused}
                disabled={pausePending}
                label="Pause player dice"
              >
                <DieGlyph die="d20" className="size-5" />
              </RollSwitch>
              <MapVisibilitySwitch />
            </div>,
            tableWorkspace.rollTools,
          )}
        <RollAnnouncement />
      </div>
    );
  }

  return (
    <div
      /* Warmed on approach: the roller is a megabyte of BabylonJS, ammo.js and
         two workers, and fetching it when the pointer arrives rather than when
         the click does is the difference between a board that lights onto dice
         and one that lights onto nothing. */
      onPointerEnter={warm}
      onFocusCapture={warm}
      data-tuck="left"
      style={{ ...cast.style, ...railEntrance(), "--dice-count": DICE.length }}
      className={
        phone
          ? "flex flex-col items-center"
          : `flex w-14 shrink-0 flex-col items-center gap-1 max-sm:order-first max-sm:w-full max-sm:flex-row max-sm:flex-wrap max-sm:justify-center max-sm:gap-3 ${RAIL_CLASSES}`
      }
    >
      {phone ? (
        <div className="flex min-h-8 items-center justify-center gap-2 pb-0.5">
          <Handful
            phone
            value={handful}
            onChange={setHandful}
            disabled={busy}
          />
          {playerDicePaused && (
            <p className="text-xs text-ink/65">Player dice are paused.</p>
          )}
        </div>
      ) : (
        <Handful value={handful} onChange={setHandful} disabled={busy} />
      )}

      <ul
        className={
          phone
            ? "order-first grid w-full grid-cols-[repeat(var(--dice-count),minmax(0,1fr))]"
            : "flex flex-col items-center gap-1 max-sm:order-first max-sm:grid max-sm:w-full max-sm:grid-cols-[repeat(var(--dice-count),minmax(0,1fr))] max-sm:gap-0"
        }
      >
        {DICE.map((die) => (
          <li key={die.id} className="max-sm:min-w-0">
            <button
              type="button"
              onClick={() => throwDice(die.id)}
              disabled={busy}
              aria-label={
                secret
                  ? `Roll ${diceName(die.id, count)} in secret`
                  : `Roll ${diceName(die.id, count)}`
              }
              className={`${MARK_CLASSES} ${phone ? "h-11 w-full" : ""}`}
            >
              <DieGlyph
                die={die.id}
                className={
                  phone
                    ? "size-10 max-w-full"
                    : "size-13 max-sm:h-10 max-sm:w-full max-sm:max-w-10"
                }
              />
            </button>
          </li>
        ))}
      </ul>

      {canKeepSecrets && (
        <>
          {/* The header's and the changelog drawer's hairline, written out
              rather than taken from the shared one: theirs is gold, and this
              one sits under the switch that decides the colour. */}
          <div
            aria-hidden="true"
            className="my-2 h-px w-full bg-linear-to-r from-transparent via-(--cast-rule) to-transparent max-sm:hidden"
          />

          <RollSwitch
            on={secret}
            onChange={setSecret}
            disabled={throwing}
            label="Keep your rolls from the table"
          >
            <EyeIcon crossedOut={secret} className="size-4.5" />
          </RollSwitch>
          <RollSwitch
            on={playerDicePaused}
            onChange={setPlayerDicePaused}
            disabled={pausePending}
            label="Pause player dice"
          >
            <DieGlyph die="d20" className="size-5" />
          </RollSwitch>
          <MapVisibilitySwitch />
        </>
      )}

      <RollAnnouncement />
    </div>
  );
}

function MapVisibilitySwitch() {
  const { mapHidden, mapVisibilityPending, setMapHidden } = useTableMaps();

  return (
    <RollSwitch
      on={mapHidden}
      onChange={setMapHidden}
      disabled={mapVisibilityPending}
      label="Hide map from players"
    >
      <MapMark className="size-4" />
    </RollSwitch>
  );
}

/**
 * How many of whichever die is pressed next.
 *
 * CLAMPED AS IT IS TYPED rather than on the throw: 40 read back as 40 and then
 * threw twenty, which is a field disagreeing with itself. Emptying it is left
 * alone — a field that refills itself cannot be retyped in.
 */
function Handful({ value, onChange, disabled, phone = false }) {
  function set(typed) {
    const asked = Number(typed);

    onChange(
      Number.isInteger(asked) && asked > MAX_DICE_COUNT
        ? String(MAX_DICE_COUNT)
        : typed,
    );
  }

  return (
    <>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_DICE_COUNT}
        value={value}
        disabled={disabled}
        onChange={(event) => set(event.target.value)}
        aria-label="How many dice the next roll throws"
        className={controlClasses({
          className: `no-spin px-1! text-center tabular-nums ${
            phone ? "h-8 w-12! shrink-0 py-0!" : "py-1! max-sm:w-14"
          }`,
        })}
      />

      {/* The field is not one of the marks below it, and must not read as the
          top of the stack. */}
      {!phone && (
        <div
          aria-hidden="true"
          className="mt-1 mb-2 h-px w-full bg-linear-to-r from-transparent via-(--cast-rule) to-transparent max-sm:hidden"
        />
      )}
    </>
  );
}

/**
 * The veil, as a switch rather than another mark: it is the one control on this
 * rail that holds a state instead of doing a thing, and it should not look like
 * the seven that do.
 *
 * The knob carries the eye — open while the table may see, struck through while
 * it may not — and the track takes the roll's own colour behind it. The drawing
 * is the login page's, which is where this app first had to say "shown" or
 * "hidden" about anything.
 *
 * `translate` rather than `left`, so the slide is a compositor transform.
 */
function RollSwitch({ on, onChange, disabled, label, children }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={disabled}
        onClick={() => onChange(!on)}
        aria-label={label}
        data-tooltip={label}
        data-tooltip-variant="note"
        className={`relative h-8 w-15 cursor-pointer rounded-full border transition-colors duration-300 disabled:cursor-not-allowed disabled:opacity-40 max-sm:h-11 max-sm:touch-manipulation ${
          on
            ? "border-(--cast-rim) bg-(--cast-line) shadow-[0_0_16px_-4px_var(--cast-bloom)]"
            : "border-(--cast-line) bg-surface/80"
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute top-1/2 left-0.5 grid size-7 -translate-y-1/2 place-items-center rounded-full bg-(--cast-ink) text-surface transition-transform duration-300 ease-tray motion-reduce:transition-none ${
            on ? "translate-x-6.5" : "translate-x-0"
          }`}
        >
          {children}
        </span>
      </button>
    </div>
  );
}
