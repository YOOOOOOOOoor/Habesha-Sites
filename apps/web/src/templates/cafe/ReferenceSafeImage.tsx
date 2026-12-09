import { useState } from "react";

export function ReferenceSafeImage({ src, alt, className = "", fallbackLabel = "No image selected", style }: { src?: string | null; alt: string; className?: string; fallbackLabel?: string; style?: React.CSSProperties }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <div className={`flex items-center justify-center bg-gray-100 px-2 text-center text-xs text-gray-500 ${className}`} role="img" aria-label={alt || fallbackLabel}>{fallbackLabel}</div>;
  return <img src={src} alt={alt} referrerPolicy="no-referrer" onError={() => setFailed(true)} className={className} style={style} />;
}
