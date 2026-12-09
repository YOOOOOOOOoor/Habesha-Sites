export const previewDevicePresets = {
  desktop: { width: 1000, height: 1485 },
  tablet: { width: 800, height: 1190 },
  mobile: { width: 375, height: 812 },
} as const;

export const previewFrame = { width: 428, height: 636 } as const;

export type PreviewDevice = keyof typeof previewDevicePresets;

/** Scale the fixed outer preview frame to fit the available panel width. */
export function calculatePreviewScale(availableWidth: number, frameWidth: number): number {
  if (!Number.isFinite(availableWidth) || !Number.isFinite(frameWidth) || frameWidth <= 0 || availableWidth <= 0) return 1;
  return Math.min(1, availableWidth / frameWidth);
}
