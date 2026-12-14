"use client";

import { useEffect, useState } from "react";
import { localLogo } from "@/lib/logos";
import { safeImage } from "@/lib/montra";
import { TriMark } from "./TriMark";

const RETRIES = 2;

/**
 * A token's picture: the logo we host for the assets we list, else the creator's image from Montra's
 * metadata host, else a triangle mark drawn from its address (or symbol) so it is never blank.
 */
export function TokenAvatar({
  src,
  symbol,
  address,
  size = 40,
}: {
  src?: string | null;
  symbol: string;
  /** the token's address: picks our hosted logo and seeds the triangle mark */
  address?: string | null;
  size?: number;
}) {
  const url = localLogo(address) ?? safeImage(src);
  // Montra's image host turns busy away (429) when a whole board loads at once: show the mark, then ask
  // again a little later, spread out so the retries do not all land together.
  const [miss, setMiss] = useState({ url, n: 0, waiting: false });
  const state = miss.url === url ? miss : { url, n: 0, waiting: false };

  useEffect(() => {
    if (!state.waiting) return;
    const t = setTimeout(() => setMiss((m) => ({ ...m, waiting: false })), 2000 + Math.random() * 4000);
    return () => clearTimeout(t);
  }, [state.waiting, state.n]);

  const show = url && !state.waiting && state.n <= RETRIES;
  return (
    <span className="tk-av" style={{ width: size, height: size }} aria-hidden="true">
      {show ? (
        // Our own file, or a creator-supplied image from a host we allow: no referrer, lazy, sized by the box.
        <img
          key={state.n}
          src={url}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setMiss({ url, n: state.n + 1, waiting: state.n < RETRIES })}
        />
      ) : (
        <TriMark seed={address || symbol || "?"} size={size} />
      )}
    </span>
  );
}
