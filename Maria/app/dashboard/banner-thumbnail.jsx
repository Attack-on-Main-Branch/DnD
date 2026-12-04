import Image from "next/image";
import { BANNER_SKIN_VALUES, DEFAULT_BANNER_SKIN } from "sina/rules/skins";

import blackHole from "./banner-art/previews/black-hole.webp";
import carbonFiber from "./banner-art/previews/carbon-fiber.webp";
import dragonLore from "./banner-art/previews/dragon-lore.webp";
import lightning from "./banner-art/previews/lightning.webp";
import pixelNight from "./banner-art/previews/pixel-night.webp";
import printstream from "./banner-art/previews/printstream.webp";
import sakura from "./banner-art/previews/sakura.webp";
import shatteredGlass from "./banner-art/previews/shattered-glass.webp";
import spiderLilies from "./banner-art/previews/spider-lilies.webp";
import stillwater from "./banner-art/previews/stillwater.webp";
import topography from "./banner-art/previews/topography.webp";
import wingsOfFreedom from "./banner-art/previews/wings-of-freedom.webp";
import CyberpunkBanner from "./cyberpunk-banner";
import HexagonBanner from "./hexagon-banner";
import SplashBanner from "./splash-banner";
import VignetteBanner from "./vignette-banner";
import VortexBanner from "./vortex-banner";

const STILLS = {
  "black-hole": blackHole,
  "carbon-fiber": carbonFiber,
  "dragon-lore": dragonLore,
  lightning,
  "pixel-night": pixelNight,
  printstream,
  sakura,
  "shattered-glass": shatteredGlass,
  "spider-lilies": spiderLilies,
  stillwater,
  topography,
  "wings-of-freedom": wingsOfFreedom,
};

const TINTED_STILLS = {
  cyberpunk: CyberpunkBanner,
  hexagon: HexagonBanner,
  splash: SplashBanner,
  vignette: VignetteBanner,
  vortex: VortexBanner,
};

if (
  BANNER_SKIN_VALUES.some(
    (skin) =>
      skin !== DEFAULT_BANNER_SKIN && !STILLS[skin] && !TINTED_STILLS[skin],
  )
) {
  throw new Error("banner-thumbnail: a banner style has no still preview.");
}

export default function BannerThumbnail({
  skin,
  diceColor,
  className = "",
  eager = false,
}) {
  const TintedStill = TINTED_STILLS[skin];
  const picture = STILLS[skin];
  if (!TintedStill && !picture) return null;

  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit] ${className}`}
    >
      {TintedStill ? (
        <TintedStill diceColor={diceColor} animated={false} />
      ) : (
        <Image
          src={picture}
          alt=""
          fill
          unoptimized
          loading={eager ? "eager" : "lazy"}
          className="object-cover"
        />
      )}
    </span>
  );
}
