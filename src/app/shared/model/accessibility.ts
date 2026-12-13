/**
 * What makes the place of a plan accessible (HU-046), as its organizer declares it: a closed list about the place,
 * never about the people who come. In the order of the service.
 */
export const ACCESSIBILITY_FEATURES = [
  'WHEELCHAIR_ACCESSIBLE',
  'STEP_FREE_ACCESS',
  'ACCESSIBLE_TOILET',
  'ACCESSIBLE_PARKING',
] as const;

export type AccessibilityFeature = (typeof ACCESSIBILITY_FEATURES)[number];

/** Translation key of a feature, the same for the form, the plan and the filter. */
export const accessibilityKey = (feature: AccessibilityFeature): string =>
  `accessibility.features.${feature}`;

/**
 * The features the web knows how to tell, once and in the order of the list. An older service sends no list: the
 * place then has nothing declared, which is not the same as «not accessible», so nothing is shown.
 */
export const accessibilityOf = (
  point: { accessibility?: readonly string[] | null } | null | undefined,
): AccessibilityFeature[] => {
  const declared = point?.accessibility ?? [];
  return ACCESSIBILITY_FEATURES.filter((feature) => declared.includes(feature));
};
