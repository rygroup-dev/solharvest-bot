export const economy = {
  rarityDrops: {
    common: 40,
    uncommon: 25,
    rare: 15,
    epic: 10,
    legendary: 5,
    mythic: 3,
    celestial: 2
  },
  cropRates: {
    common: { farm: 0.9, lifeHours: 72, harvestValue: 6 },
    uncommon: { farm: 0.65, lifeHours: 120, harvestValue: 10 },
    rare: { farm: 0.7, lifeHours: 168, harvestValue: 14 },
    epic: { farm: 1.2, lifeHours: 240, harvestValue: 20 },
    legendary: { farm: 2.5, lifeHours: 360, harvestValue: 30 },
    mythic: { farm: 5, lifeHours: 504, harvestValue: 42 },
    celestial: { farm: 10, lifeHours: 720, harvestValue: 60 }
  },
  animalRates: {
    common: { farm: 1.1, lifeHours: 96, harvestValue: 8, animal: "mouse" },
    uncommon: { farm: 0.85, lifeHours: 144, harvestValue: 12, animal: "bunny" },
    rare: { farm: 0.9, lifeHours: 192, harvestValue: 16, animal: "bird" },
    epic: { farm: 1.5, lifeHours: 288, harvestValue: 24, animal: "cat" },
    legendary: { farm: 3, lifeHours: 432, harvestValue: 36, animal: "fox" },
    mythic: { farm: 6, lifeHours: 600, harvestValue: 50, animal: "pig" },
    celestial: { farm: 12, lifeHours: 840, harvestValue: 70, animal: "cow" }
  },
  seasonMods: { spring: 1.1, summer: 1.2, autumn: 1, winter: 0.8 },
  weatherMods: { sunny: 1, rain: 1.15, snow: 0.75, wind: 1 },
  taxes: { deposit: 0.05, withdraw: 0.1 }
};

export function expectedValue(table) {
  const totalWeight = Object.values(economy.rarityDrops).reduce((sum, value) => sum + value, 0);
  return Object.entries(economy.rarityDrops).reduce((sum, [rarity, weight]) => {
    return sum + (table[rarity].harvestValue * weight) / totalWeight;
  }, 0);
}

export function capitalPlan(shopItems = []) {
  const prices = Object.fromEntries(shopItems.map((item) => [item.id, item.price]));
  const seed = prices.seed ?? 50;
  const egg = prices.egg ?? 80;
  const water = prices.water ?? prices.water5 ?? 2;
  const feed = prices.feed ?? prices.feed5 ?? 3;
  const fertilizer = prices.fertilizer ?? 12;
  return {
    minimumCrop: seed,
    starterCrop: seed + water,
    starterCropBoosted: seed + water + fertilizer,
    minimumAnimal: egg,
    starterAnimal: egg + feed,
    recommended: Math.min(seed + water, egg + feed)
  };
}
