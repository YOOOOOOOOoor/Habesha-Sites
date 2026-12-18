import { useEffect, useState, type ReactNode } from "react";

/**
 * A menu photo with a fixed size (no layout shift), lazy loading, and a designed fallback when the
 * item has no photo or the photo fails to load: never a broken image box.
 * Thumbnails beside an item name pass `alt=""` (decorative); the pop-up passes the item's `imageAlt`.
 */
export function MenuItemPhoto({ src, alt, width, height, className, fallback, loading = "lazy" }: {
  src?: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  fallback: ReactNode;
  loading?: "lazy" | "eager";
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <>{fallback}</>;
  return <img className={className} src={src} alt={alt} width={width} height={height} loading={loading} decoding="async" onError={() => setFailed(true)} />;
}
