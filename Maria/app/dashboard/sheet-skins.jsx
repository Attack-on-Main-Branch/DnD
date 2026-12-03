import { Suspense } from "react";

import { QueryTabStrip } from "@/app/components/ui/tab-strip";
import { SKIN_TAB_QUERY, TRADE_OFFER_QUERY } from "@/lib/routes";

import SheetBanners from "./sheet-banners";
import SheetDice from "./sheet-dice";

const SKIN_TABS = [
  { value: "dice", label: "Dice", focusable: false },
  { value: "banners", label: "Banners", focusable: false, defer: true },
];
const PLAYER_SKIN_TABS = [
  ...SKIN_TABS,
  { value: "trade", label: "Trade", defer: true },
];

export default function SheetSkins({
  bannerSkin,
  bannerUnlocked,
  saveBanner,
  character,
  trade,
  ...dice
}) {
  return (
    <QueryTabStrip
      queryKey={SKIN_TAB_QUERY}
      clearOnSelect={TRADE_OFFER_QUERY}
      tabs={trade ? PLAYER_SKIN_TABS : SKIN_TABS}
      label="Skin collections"
      panels={{
        dice: <SheetDice {...dice} />,
        banners: (
          <Suspense
            fallback={
              <p role="status" className="text-sm text-ink/60">
                Loading banner skins…
              </p>
            }
          >
            <SheetBanners
              bannerSkin={bannerSkin}
              unlocked={bannerUnlocked}
              allUnlocked={dice.allUnlocked}
              saveBanner={saveBanner}
              character={character}
              diceColor={dice.diceColor ?? character?.dice_color}
            />
          </Suspense>
        ),
        trade,
      }}
    />
  );
}
