import { Suspense } from "react";
import { listSkinTradePartners, listSkinTrades } from "sina/data/skin-trades";
import {
  alignmentLabel,
  classLabel,
  healthFraction,
  healthTier,
  MAX_HP,
} from "sina/rules/character";
import { readSpellSlots } from "sina/rules/spellcasting";

import HealthBar from "@/app/components/ui/health-bar";
import NoteList from "@/app/components/ui/note-list";
import { CharacterStats } from "@/app/dashboard/character-stats";
import { healthBarClass } from "@/app/dashboard/health-presentation";
import { spellsByShelf } from "@/app/dashboard/spell-presentation";
import SpellSlotBar from "@/app/dashboard/spell-slot-bar";
import XpMeter from "@/app/dashboard/xp-meter";

import SheetSkins from "@/app/dashboard/sheet-skins";
import { saveBannerSkin } from "@/app/actions/skins";
import { saveCharacterDice } from "@/app/actions/characters";
import { logFailure } from "@/lib/errors";
import { createClient } from "@/lib/supabase";
import SheetFeatures from "./sheet-features";
import SheetPack from "./sheet-pack";
import SheetSpellbook from "./sheet-spellbook";
import SheetTrades from "./sheet-trades";

/**
 * The six tab panels, as Server Components — none of them needs the browser,
 * and the two that open something under a press hand that much over to a client
 * component of its own. Inside the client component all of them shipped so one
 * could be visible, and took `sina/rules/character` with them; the tabstrip
 * receives them rendered.
 *
 * The scores and the skills live in character-stats.jsx, because the table
 * reads the same two sections — see play/ability-sheet.jsx.
 */
export function OverviewPanel({ character, createdLabel }) {
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid gap-4 max-sm:grid-cols-6 max-sm:gap-x-2 max-sm:[&>div]:col-span-2 max-sm:[&>div:nth-last-child(-n+2)]:col-span-3 sm:grid-cols-2 lg:grid-cols-5">
        <Fact label="Level" value={character.level} />
        <Fact label="Race" value={character.race} />
        {/* Null for the characters made before classes existed. */}
        <Fact
          label="Class"
          value={classLabel(character.class_id) ?? "Not chosen"}
        />
        <Fact label="Alignment" value={alignmentLabel(character.alignment)} />
        {/* Formatted on the server — see the note in page.jsx. */}
        <Fact label="Created" value={createdLabel} />
      </dl>

      {/* The character's own maximum, falling back to the global ceiling only
          for a row written before the column existed. */}
      <Health
        current={character.current_hp ?? character.max_hp ?? MAX_HP}
        max={character.max_hp ?? MAX_HP}
      />

      <CharacterStats character={character} />

      {/* Last on the tab, under the skills, which is exactly where the table
          puts it on the scores sheet — see play/page.jsx. A read-out here as
          much as there: experience is awarded by whoever runs the session.

          Zero for a row written before the column existed. */}
      <XpMeter
        xp={character.xp ?? 0}
        level={character.level}
        name={character.name}
      />
    </div>
  );
}

/** The sheet's own reading of the shared bar. */
function Health({ current, max }) {
  return (
    <HealthBar
      current={current}
      max={max}
      fraction={healthFraction(current, max)}
      tierClass={healthBarClass(healthTier(current, max))}
    />
  );
}

export function StoryPanel({ character }) {
  return (
    <div className="flex flex-col gap-6">
      <Prose title="Backstory" body={character.backstory} />
      <Prose title="Personality" body={character.personality} />
    </div>
  );
}

function Prose({ title, body }) {
  return (
    <section>
      <h3 className="font-display text-sm font-semibold tracking-wide text-ink/85">
        {title}
      </h3>
      {body ? (
        <p className="mt-2 text-sm whitespace-pre-wrap text-ink/75">{body}</p>
      ) : (
        <p className="mt-2 text-sm text-ink/50 italic">Nothing written yet.</p>
      )}
    </section>
  );
}

/**
 * What this character carries, and the bags and chests it can reach. The
 * drawing is the table's own — see sheet-pack.jsx — and read-only for the
 * reason given there.
 */
export function InventoryPanel({ items, containers, chestItems }) {
  return (
    <SheetPack items={items} containers={containers} chestItems={chestItems} />
  );
}

/**
 * What this character knows, and how many slots are left to cast it with.
 *
 * Both are worked out here rather than in the browser: `spellsByShelf` reads
 * every row's whole SRD entry to sort it, and `readSpellSlots` reaches through
 * the 5e casting matrix. Neither has any business travelling to a page that
 * only reads them out.
 */
export function SpellsPanel({ character, spells }) {
  const shelves = readSpellSlots(
    character.spell_slots,
    character.class_id,
    character.level,
  );

  return (
    <SheetSpellbook
      shelves={spellsByShelf(spells)}
      known={spells.length}
      /* Nothing at all for a path that casts nothing, which is what an empty
         shelf list means — a 5th-level Fighter gets no bar rather than an
         empty box. */
      slots={shelves.length > 0 ? <SpellSlotBar shelves={shelves} /> : null}
    />
  );
}

/**
 * What this character can do that no other tab describes. A Client Component
 * whole: the list is written to and struck from without the route rendering
 * again — see sheet-features.jsx.
 */
export function FeaturePanel({ characterId, features }) {
  return <SheetFeatures characterId={characterId} features={features} />;
}

/** The dice this character throws. Its own client component — see sheet-dice.jsx. */
export function SkinsPanel({
  character,
  unlocked,
  bannerUnlocked,
  linkedTradeId,
}) {
  return (
    <SheetSkins
      saveDice={saveCharacterDice.bind(null, character.id)}
      saveBanner={saveBannerSkin.bind(null, character.id)}
      bannerSkin={character.banner_skin}
      bannerUnlocked={bannerUnlocked}
      trade={
        character.kind === "player" && (
          <Suspense
            fallback={
              <p role="status" className="text-sm text-ink/60">
                Loading trades…
              </p>
            }
          >
            <TradePanel
              characterId={character.id}
              diceColor={character.dice_color}
              dice={unlocked}
              banners={bannerUnlocked}
              linkedId={linkedTradeId}
            />
          </Suspense>
        )
      }
      character={{
        name: character.name,
        discriminator: character.discriminator,
        race: character.race,
        avatar_url: character.avatar_url,
        dice_color: character.dice_color,
        level: character.level,
        current_hp: character.current_hp,
        max_hp: character.max_hp,
        temp_hp: character.temp_hp,
        temp_hp_max: character.temp_hp_max,
        armor_class: character.armor_class,
        pathLabel: classLabel(character.class_id),
      }}
      diceColor={character.dice_color}
      diceSkin={character.dice_skin}
      unlocked={unlocked}
    />
  );
}

async function TradePanel({ characterId, diceColor, dice, banners, linkedId }) {
  const supabase = await createClient();
  const [partners, trades] = await Promise.all([
    listSkinTradePartners(supabase, characterId),
    listSkinTrades(supabase, characterId, linkedId),
  ]);

  if (partners.error || trades.error) {
    logFailure("listSkinTradePartners", partners.error);
    logFailure("listSkinTrades", trades.error);
    return (
      <p role="alert" className="text-sm text-ink/70">
        Could not load trades. Try refreshing the sheet.
      </p>
    );
  }

  return (
    <SheetTrades
      key={characterId}
      characterId={characterId}
      diceColor={diceColor}
      owned={[
        ...dice.map((skin) => `dice:${skin}`),
        ...banners.map((skin) => `banner:${skin}`),
      ]}
      partners={partners.data}
      trades={trades.data}
    />
  );
}

/** What this character's player wrote at the table. */
export function NotesPanel({ notes }) {
  return (
    <NoteList
      notes={notes}
      emptyTitle="No notes yet"
      emptyDescription="Notes written at the table appear here."
    />
  );
}

function Fact({ label, value }) {
  return (
    <div>
      <dt className="font-sans text-xs text-ink/60">{label}</dt>
      <dd className="mt-1 text-sm font-medium max-sm:wrap-anywhere">{value}</dd>
    </div>
  );
}
