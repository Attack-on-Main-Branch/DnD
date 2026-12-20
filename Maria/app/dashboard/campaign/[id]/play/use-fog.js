"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { FOG_MASK_WIDTH } from "sina/rules/fog";
import { paintFogStroke } from "@/lib/fog-paint";

/**
 * One offscreen canvas per board, holding where the light has been painted.
 * Opaque is revealed, transparent is dark — so an empty canvas is a map nobody
 * has opened, which is what a map with no mask row is.
 *
 * NOT REACT STATE. A stroke is thirty stamps a second, so the pixels live in a
 * ref and anything drawing from them subscribes; nothing here sets state at all.
 * It lives in the provider because the ribbon that paints and the board it
 * paints are in different subtrees.
 *
 * CROSS-ORIGIN IS LOAD-BEARING: a canvas that has had an image without CORS
 * drawn into it is TAINTED, and `toBlob` then throws instead of returning the
 * stroke just painted. `crossOrigin` before `src` is the only order that counts.
 */

const pending = () => false;

export function useFogMask({ mapId, maskUrl, natural, own = null }) {
  const maskRef = useRef(null);
  const pixelsRef = useRef(null);
  const listeners = useRef(new Set());
  const loadedMap = useRef(null);
  const applied = useRef(null);

  const announce = useCallback((options) => {
    for (const listener of listeners.current) {
      listener(options);
    }
  }, []);

  const subscribe = useCallback((listener) => {
    listeners.current.add(listener);

    return () => listeners.current.delete(listener);
  }, []);

  /** Made on first use, remade when the picture's ratio changes. The ratio has
      to be the map's, or a circle painted here is an ellipse over there. */
  const ensure = useCallback((size) => {
    if (!size?.width || !size?.height) {
      return null;
    }

    const width = FOG_MASK_WIDTH;
    const height = Math.max(
      1,
      Math.round((FOG_MASK_WIDTH * size.height) / size.width),
    );

    const standing = maskRef.current;

    if (standing?.width === width && standing?.height === height) {
      return standing;
    }

    const canvas = document.createElement("canvas");

    canvas.width = width;
    canvas.height = height;
    maskRef.current = canvas;
    pixelsRef.current = canvas
      .getContext("2d", { willReadFrequently: true })
      .createImageData(width, height);

    return canvas;
  }, []);

  /**
   * What the database says has been revealed. Keyed on the URL, which is what
   * the stamp is for: the object is upserted in place, so only the stamp says a
   * new mask has landed.
   *
   * A map with no mask is CLEARED — switching to an unopened map must not leave
   * the last one's light on it.
   */
  useEffect(() => {
    const canvas = ensure(natural);

    if (!canvas) {
      return undefined;
    }

    const context = canvas.getContext("2d");

    const switched = loadedMap.current !== mapId;
    loadedMap.current = mapId;
    function clear() {
      context.clearRect(0, 0, canvas.width, canvas.height);
      pixelsRef.current = context.createImageData(canvas.width, canvas.height);
    }

    if (switched && maskUrl) {
      clear();
      announce({ immediate: true, pixels: pixelsRef.current });
    }

    /* The painter does not fetch back their own stroke: those pixels are
       already on this canvas, and the object is served with no cache. */
    if (!maskUrl || (!switched && own?.current === maskUrl)) {
      if (!maskUrl) clear();
      applied.current = { mapId, maskUrl };
      announce({ immediate: switched, pixels: pixelsRef.current });
      return undefined;
    }

    let live = true;
    const image = new Image();

    // Before `src`, which is the only order in which it counts. See above.
    image.crossOrigin = "anonymous";

    image.onload = () => {
      if (!live || maskRef.current !== canvas) {
        return;
      }

      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      pixelsRef.current = context.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      );
      applied.current = { mapId, maskUrl };
      announce({ pixels: pixelsRef.current });
    };

    image.onerror = () => {
      if (!live || maskRef.current !== canvas) return;

      clear();
      applied.current = { mapId, maskUrl };
      announce({ immediate: true, pixels: pixelsRef.current });
    };
    image.src = maskUrl;

    return () => {
      live = false;
    };
    // `own` is a ref and deliberately not a dependency: it is read at the
    // moment a URL arrives, and changing what this browser last painted is not
    // a reason to go and load anything.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announce, ensure, mapId, maskUrl, natural]);

  /**
   * One continuous stroke, both points in fractions of the picture.
   */
  const stroke = useCallback(
    (from, to, mode, brush) => {
      const canvas = maskRef.current;

      if (!canvas || !to) {
        return;
      }

      const change = paintFogStroke(
        canvas,
        from,
        to,
        mode,
        brush,
        pixelsRef.current,
      );
      if (change) announce({ ...change, immediate: true });
    },
    [announce],
  );

  /** WebP if the browser will write one: `toBlob` falls back to PNG and says so
      in the blob's type, which is what names the object. */
  const serialise = useCallback(
    () =>
      new Promise((resolve) => {
        const canvas = maskRef.current;

        if (!canvas) {
          resolve(null);
          return;
        }

        try {
          canvas.toBlob((blob) => resolve(blob), "image/webp", 0.85);
        } catch {
          // A tainted canvas, which `crossOrigin` above is what prevents.
          resolve(null);
        }
      }),
    [],
  );

  const ready = useSyncExternalStore(
    subscribe,
    () =>
      applied.current?.mapId === mapId && applied.current?.maskUrl === maskUrl,
    pending,
  );
  return useMemo(
    () => ({ maskRef, pixelsRef, subscribe, stroke, serialise, ready }),
    [ready, serialise, stroke, subscribe],
  );
}
