/**
 * "Lite" homepage motion for weaker phones: 4 or fewer CPU cores, 4 GB of memory or less, or Data Saver
 * on. Those get simple quick crossfades instead of the full step animation, and no decorative loops or
 * blur. Reduced motion is separate and stays instant.
 */
export function prefersLiteMotion(nav: Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } } = navigator): boolean {
  const cores = nav.hardwareConcurrency;
  const memory = nav.deviceMemory;
  return (typeof cores === "number" && cores > 0 && cores <= 4) || (typeof memory === "number" && memory <= 4) || nav.connection?.saveData === true;
}
