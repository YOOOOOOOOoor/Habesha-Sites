export interface PublicItemMetadataInput {
  businessName: string;
  websiteDescription: string;
  item: {
    name: string;
    description?: string;
    fallbackDescription?: string;
    categoryName?: string;
    imageUrl?: string;
    imageAlt?: string;
  };
}

export interface PublicItemMetadata {
  title: string;
  description: string;
  imageUrl?: string;
  imageAlt?: string;
}

export function resolvePublicItemMetadata(input: PublicItemMetadataInput): PublicItemMetadata {
  const { name, description, fallbackDescription, categoryName, imageUrl, imageAlt } = input.item;
  const suffix = ` | ${input.businessName}`;
  let title = `${name}${suffix}`;
  if (title.length > 70) {
    const business = input.businessName.slice(0, 24).trimEnd();
    const nameLimit = Math.max(20, 66 - business.length);
    title = `${name.slice(0, nameLimit - 1).trimEnd()}… | ${business}`;
  }
  const contextualFallback = categoryName
    ? `${name} on the ${categoryName} menu at ${input.businessName}.`
    : `${name} at ${input.businessName}.`;
  const summary = description?.trim() || fallbackDescription?.trim() || input.websiteDescription.trim() || contextualFallback;
  return {
    title,
    description: summary.length > 200 ? `${summary.slice(0, 197).trimEnd()}…` : summary,
    ...(imageUrl?.trim() ? { imageUrl: imageUrl.trim() } : {}),
    ...(imageAlt?.trim() ? { imageAlt: imageAlt.trim() } : {}),
  };
}
