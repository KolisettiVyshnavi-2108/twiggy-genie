export const CUISINE_IMAGES: Record<string, string> = {
  "south indian": "/images/cuisine-south-indian.jpg",
  "north indian": "/images/cuisine-north-indian.jpg",
  chinese: "/images/cuisine-asian.jpg",
  asian: "/images/cuisine-asian.jpg",
  biryani: "/images/hero-feast.jpg",
  "street food": "/images/cuisine-south-indian.jpg",
};

export function getCuisineImage(cuisine: string): string {
  const key = cuisine.trim().toLowerCase();
  for (const [pattern, src] of Object.entries(CUISINE_IMAGES)) {
    if (key.includes(pattern)) return src;
  }
  return "/images/hero-feast.jpg";
}

export const ALLERGEN_OPTIONS = [
  "peanut",
  "tree_nut",
  "dairy",
  "egg",
  "gluten",
  "soy",
  "shellfish",
] as const;

export const DIET_OPTIONS = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-Veg" },
] as const;
