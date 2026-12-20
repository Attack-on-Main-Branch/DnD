"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";

import { DEFAULT_FOG_BRUSH, readFogSettings } from "sina/rules/fog";
import { readGridSettings } from "sina/rules/grid";

import { activateCampaignMap } from "@/app/actions/campaign-maps";
import { useLiveRefresh } from "@/app/components/notifications/use-live-refresh";
import { useToast } from "@/app/components/ui/toast";

import { changeTableMapVisibility, ruleMapGrid } from "./actions";
import { paintMapFog, switchMapFog } from "./fog-actions";
import { gatherReads } from "./read-table";
import { useFogMask } from "./use-fog";
import { useWireMessage, useTableWire } from "./table-wire";

/**
 * What the table is looking at, and the shelf it can be changed to.
 *
 * NOTHING HERE REFRESHES A ROUTE. A switch paints locally, goes out on the
 * table's channel, and is written — in that order, so it lands like a hand
 * moving a picture rather than a page load.
 *
 * AN ID TRAVELS, NEVER A URL: nothing off the wire has been through a
 * `select()` list, and an id only ever picks out a row this chair already has.
 * `campaigns` and `campaign_maps` are both published, so a chair that missed
 * the broadcast is told by Postgres and answers with `resync`.
 */

const RESTING = {
  maps: [],
  activeId: null,
  activeUrl: null,
  isWorldMap: false,
  isScene: false,
  mapHidden: false,
  mapCovered: false,
  mapVisibilityPending: false,
  setMapHidden: () => {},
  natural: null,
  resync: () => {},
  choose: () => {},
  grid: { enabled: false, size: 48, luminance: 1 },
  ruleGrid: () => {},
  commitGrid: () => {},
  gridSettled: null,
  holding: null,
  hold: () => {},
  fog: { enabled: true, maskUrl: null },
  brush: null,
  takeBrush: () => {},
  fogSize: DEFAULT_FOG_BRUSH,
  sizeBrush: () => {},
  switchFog: () => {},
  paintFog: () => {},
  mask: null,
  reportNatural: () => {},
};

const MapsContext = createContext(RESTING);

export function useTableMaps() {
  return useContext(MapsContext);
}

function activeMapFrom(maps, activeId) {
  return (
    maps.find((map) => map.id === activeId) ??
    maps.find((map) => map.is_world_map) ??
    null
  );
}

export default function TableMaps({
  campaignId,
  maps: served,
  activeId: servedActive,
  mapHidden: servedHidden = false,
  worldUrl: servedWorld,
  children,
}) {
  const [maps, setMaps] = useState(served);
  const [activeId, setActiveId] = useState(servedActive ?? null);
  const [displayUrl, setDisplayUrl] = useState(servedWorld);
  const [visibility, setVisibility] = useState({
    hidden: servedHidden,
    revealMap: null,
    writtenAt: 0,
  });
  const [mapVisibilityPending, setMapVisibilityPending] = useState(false);

  const { send, display, head } = useTableWire();
  const { show } = useToast();

  /**
   * WHAT IS HELD OVER THE BOARD, null for an empty hand. Here because the
   * palette is on the rail and the hexes are on the map.
   *
   * One of three shapes: `{ kind: "party" }`, `{ kind: "character",
   * characterId }`, or `{ kind: "template", templateId, ringColor }`. Which of
   * them a map will actually take is use-map-tokens.js's rule and the
   * migration's — this only carries what was picked up.
   */
  const [holding, setHolding] = useState(null);

  /* The brush in the other hand: `"reveal"`, `"hide"`, or null. Here for the
     reason `holding` is — the control that picks it up is in the drawer off the
     rail and the board it paints is on the far side of the map. */
  const [brush, setBrush] = useState(null);
  const [fogSize, setFogSize] = useState(DEFAULT_FOG_BRUSH);

  /* The picture's own size, reported up by the board. It is the RATIO the mask
     needs: a circle painted into a canvas of the wrong shape is an ellipse. */
  const [natural, setNatural] = useState(null);

  const reportNatural = useCallback((size) => {
    setNatural((standing) =>
      standing?.width === size?.width && standing?.height === size?.height
        ? standing
        : (size ?? null),
    );
  }, []);

  /** The database's own answer, for a chair that cannot be sure. Gathered: a
      switch rings both doorbells below at once. */
  const reread = useMemo(
    () =>
      gatherReads(
        campaignId,
        (slices, askedAt) => {
          if (slices.maps) {
            setMaps(slices.maps);
          }

          if (slices.activeMapId !== undefined) {
            setActiveId(slices.activeMapId);
          }

          if (slices.worldUrl !== undefined) {
            setDisplayUrl(slices.worldUrl);
          }

          if (
            typeof slices.mapHidden === "boolean" &&
            (slices.mapHidden || slices.maps)
          ) {
            setVisibility((current) => {
              if (
                askedAt < current.writtenAt ||
                current.hidden === slices.mapHidden
              )
                return current;

              return {
                ...current,
                hidden: slices.mapHidden,
                revealMap: slices.mapHidden
                  ? null
                  : activeMapFrom(slices.maps, slices.activeMapId),
              };
            });
          }
        },
        display,
      ),
    [campaignId, display],
  );

  const resync = useCallback(() => {
    reread({ maps: true });
  }, [reread]);

  useWireMessage("map-visibility", resync);

  /* A map ruled. Believed only as far as its shape; `readGridSettings` bounds
     every value on the way in. */
  useWireMessage(
    "grid",
    useCallback((message) => {
      const asked = typeof message.mapId === "string" ? message.mapId : null;

      if (!asked) {
        return;
      }

      setMaps((standing) =>
        standing.map((map) =>
          map.id === asked
            ? {
                ...map,
                grid_enabled: Boolean(message.enabled),
                grid_size: message.size,
                grid_luminance: message.luminance,
              }
            : map,
        ),
      );
    }, []),
  );

  /* Somebody reached for a different map. An id this chair has no row for
     changes nothing; null is the world map put back. */
  useWireMessage(
    "map",
    useCallback(
      (message) => {
        const asked = typeof message.mapId === "string" ? message.mapId : null;

        if (
          !display &&
          (asked === null || maps.some((map) => map.id === asked))
        ) {
          setActiveId(asked);
          return;
        }

        // A map added since this page rendered: the shelf is what is stale.
        resync();
      },
      [display, maps, resync],
    ),
  );

  /* Doorbells, not payloads: a row off the socket has not been through a
     `select()` list, so the answer is to go and ask. */
  useLiveRefresh({
    channel: `maps:${campaignId}`,
    table: "campaign_maps",
    filter: `campaign_id=eq.${campaignId}`,
    onChange: resync,
  });

  useLiveRefresh({
    channel: `table-map:${campaignId}`,
    table: "campaigns",
    filter: `id=eq.${campaignId}`,
    onChange: resync,
  });

  /* What is actually on the board: a campaign nobody has switched has no
     `active_map_id` and is showing its world map. */
  const active = activeMapFrom(maps, activeId);

  /**
   * The grid as the sliders move it, on this screen alone. DEFERRED COMMIT: a
   * drag is two hundred frames, so it paints locally and the release is what
   * reaches the database and the other chairs.
   */
  const ruleGrid = useCallback(
    (patch) => {
      if (!active) {
        return;
      }

      setMaps((standing) =>
        standing.map((map) =>
          map.id === active.id ? { ...map, ...patch } : map,
        ),
      );
    },
    [active],
  );

  /* The grid as this chair last COMMITTED it — a fresh object each time, which
     is what tells the pieces to line up. See `useMapTokens`. */
  const [gridSettled, setGridSettled] = useState(null);

  /**
   * `patch` is for the toggle, which changes and commits in one breath: `active`
   * is this render's row, so reading it after `ruleGrid` would write back the
   * value being replaced. The sliders commit on release and pass nothing.
   */
  const commitGrid = useCallback(
    (patch = null) => {
      if (!active) {
        return;
      }

      const settled = readGridSettings({ ...active, ...patch });

      setGridSettled({
        mapId: active.id,
        enabled: settled.enabled,
        size: settled.size,
      });

      send({
        kind: "grid",
        mapId: active.id,
        enabled: settled.enabled,
        size: settled.size,
        luminance: settled.luminance,
      });

      ruleMapGrid(active.id, settled).then(
        (answer) => {
          if (answer?.kind === "rejected") {
            show(answer.message);
            resync();
          }
        },
        () => {
          show("That did not reach the table. Try again.");
          resync();
        },
      );
    },
    [active, resync, send, show],
  );

  const grid = readGridSettings(active);
  const fog = readFogSettings(active);
  const world = active ? active.is_world_map : true;

  /* ------------------------------------------------------------------------
   * The fog.
   * --------------------------------------------------------------------- */

  /* The mask this browser last wrote, so the loader does not fetch back the
     pixels it has just painted. */
  const painted = useRef(null);

  const unsavedMap = useRef(null);
  const fogSave = useRef(null);

  const mask = useFogMask({
    mapId: active?.id ?? null,
    maskUrl: fog.maskUrl,
    natural,
    own: painted,
  });
  const waitingForFog =
    visibility.revealMap &&
    fog.enabled &&
    !mask.ready &&
    visibility.revealMap.id === active?.id &&
    visibility.revealMap.fog_mask_url === active.fog_mask_url;

  /** One map row, patched on this screen alone. `ruleGrid`'s shape. */
  const ruleFog = useCallback((mapId, patch) => {
    setMaps((standing) =>
      standing.map((map) => (map.id === mapId ? { ...map, ...patch } : map)),
    );
  }, []);

  /* Believed only as far as its shape: `readFogSettings` bounds it. */
  useWireMessage(
    "fog",
    useCallback(
      (message) => {
        const asked = typeof message.mapId === "string" ? message.mapId : null;

        if (!asked) {
          return;
        }

        const settled = readFogSettings(message);

        ruleFog(asked, {
          fog_enabled: settled.enabled,
          fog_mask_url: settled.maskUrl,
        });
      },
      [ruleFog],
    ),
  );

  /** Says nothing about the mask — see the RPC. */
  const switchFog = useCallback(
    (enabled) => {
      if (!active) {
        return;
      }

      const asked = Boolean(enabled);

      ruleFog(active.id, { fog_enabled: asked });
      send({
        kind: "fog",
        mapId: active.id,
        fogEnabled: asked,
        maskUrl: fog.maskUrl,
      });

      switchMapFog(active.id, asked).then(
        (answer) => {
          if (answer?.kind === "rejected") {
            show(answer.message);
            resync();
          }
        },
        () => {
          show("That did not reach the table. Try again.");
          resync();
        },
      );
    },
    [active, fog.maskUrl, resync, ruleFog, send, show],
  );

  /** The canvas takes every stamp; the bucket takes what is on it when both
      brushes are down. The other chairs are told the URL, not the pixels. */
  const settleFog = useCallback(
    async (mapId, blob) => {
      if (!blob) {
        show("That stroke could not be saved. Try again.");
        return false;
      }

      const body = new FormData();

      body.append("mask", blob, "fog-mask");

      const answer = await paintMapFog(campaignId, mapId, body).catch(
        () => null,
      );

      if (!answer || answer.kind === "rejected") {
        show(answer?.message ?? "That did not reach the table. Try again.");
        resync();
        return false;
      }

      painted.current = answer.maskUrl;
      ruleFog(mapId, { fog_mask_url: answer.maskUrl });
      send({
        kind: "fog",
        mapId,
        fogEnabled: fog.enabled,
        maskUrl: answer.maskUrl,
      });
      return true;
    },
    [campaignId, fog.enabled, resync, ruleFog, send, show],
  );

  /** A stamp onto the canvas, and a note that the bucket is behind it. Nothing
      is written here — see `takeBrush`. */
  const paintFog = useCallback(
    (from, to, mode, brush) => {
      unsavedMap.current = active?.id ?? null;
      mask.stroke(from, to, mode, brush);
    },
    [active?.id, mask],
  );

  /**
   * BOTH BRUSHES DOWN IS THE WRITE. Swapping one for the other is still
   * painting — opening a room and trimming its edge back is one act — so a swap
   * changes what the next stroke does and writes nothing.
   */
  const takeBrush = useCallback(
    (next) => {
      setBrush(next);
      if (next || !active) return;

      const { id: mapId } = active;
      if (unsavedMap.current === mapId) {
        unsavedMap.current = null;
        const snapshot = mask.serialise();
        const save = Promise.all([snapshot, fogSave.current?.save])
          .then(([blob]) => settleFog(mapId, blob))
          .then((saved) => {
            if (!saved && fogSave.current?.save === save) {
              unsavedMap.current ??= mapId;
            }
            return saved;
          });
        fogSave.current = { mapId, save };
      }

      return fogSave.current?.mapId === mapId
        ? fogSave.current.save
        : undefined;
    },
    [active, mask, settleFog],
  );

  const setMapHidden = useCallback(
    async (hidden) => {
      if (!head || mapVisibilityPending) return;

      setMapVisibilityPending(true);
      try {
        if (!hidden && (await takeBrush(null)) === false) return;

        const answer = await changeTableMapVisibility(campaignId, hidden);
        if (answer.kind === "rejected") {
          show(answer.message);
          return;
        }

        setVisibility({ hidden, revealMap: null, writtenAt: Date.now() });
        send({ kind: "map-visibility" });
      } catch {
        show("Could not change map visibility. Try again.");
      } finally {
        setMapVisibilityPending(false);
        resync();
      }
    },
    [campaignId, head, mapVisibilityPending, resync, send, show, takeBrush],
  );

  /** THE BRUSH GOES DOWN FIRST: the mask holds THIS map's light, and a switch
      replaces those pixels with the next map's. */
  const choose = useCallback(
    (mapId) => {
      const asked = mapId ?? null;

      takeBrush(null);
      setActiveId(asked);
      send({ kind: "map", mapId: asked });

      activateCampaignMap(campaignId, asked).then(
        (answer) => {
          if (answer?.kind === "rejected") {
            show(answer.message);
            resync();
          }
        },
        () => {
          show("That did not reach the table. Try again.");
          resync();
        },
      );
    },
    [campaignId, resync, send, show, takeBrush],
  );

  return (
    <MapsContext.Provider
      value={{
        maps,
        activeId: active?.id ?? null,
        // `campaign_table` resolves the same fallback on the server.
        activeUrl: active?.url ?? (display ? displayUrl : servedWorld) ?? null,
        /* WHICH KIND OF BOARD THIS IS, which is the whole of what may be put
           down on it: the world map takes the party's marker alone and every
           other map takes the faces and the invented pieces. A table with no
           shelf at all is showing its world map — see `activeUrl` above. */
        isWorldMap: world,
        // A painted scene takes no pieces, grid, fog or camera.
        isScene: Boolean(active?.is_scene),
        mapHidden: visibility.hidden,
        mapCovered: !head && Boolean(visibility.hidden || waitingForFog),
        mapVisibilityPending,
        setMapHidden,
        natural,
        resync,
        choose,
        grid,
        ruleGrid,
        commitGrid,
        gridSettled,
        holding,
        hold: setHolding,

        /* The fog. `mask` is the canvas — see use-fog.js. */
        fog,
        brush,
        takeBrush,
        fogSize,
        sizeBrush: setFogSize,
        switchFog,
        paintFog,
        mask,
        reportNatural,
      }}
    >
      {children}
    </MapsContext.Provider>
  );
}
