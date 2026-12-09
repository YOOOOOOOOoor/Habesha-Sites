/** Customer-facing timestamps use the application's persisted UTC convention. */
export function formatCustomerUtcDate(value: Date | string): string {
  const date = new Date(value);
  return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)} UTC`;
}
