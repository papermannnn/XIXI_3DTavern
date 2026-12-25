import type { DrinkMeta, FoodMeta } from '../types'

// Mirrors S1_TAVERN_DRINKS in the xianxia pack (key / icon / price kept identical).
export const TAVERN_DRINKS: DrinkMeta[] = [
  { key: 'orange_juice', name: 'Fresh Orange Juice', icon: '🍊', price: 2, desc: 'Squeezed to order from sun-ripe oranges. Not a drop of alcohol — the sober drinker’s pride.' },
  { key: 'barley_ale', name: 'Barley Ale', icon: '🍺', price: 5, desc: 'A quick pull from the tap, more foam than beer, but cheap and it never runs dry.' },
  { key: 'old_friend_ale', name: 'Old Friend’s Empty Seat', icon: '🕯️', price: 6, desc: 'One kept for the friend who never made it back, and for those still sitting here. The barkeep always charges a little less.' },
  { key: 'apple_cider', name: 'Apple Cider', icon: '🍎', price: 8, desc: 'Farmhouse apples fermented into a lightly sweet cider; crisp bubbles, gentle enough for the faint of head.' },
  { key: 'fallen_sakura_sake', name: 'Fallen Sakura Road', icon: '🌸', price: 9, desc: 'A clear, sweet sake steeped with salted cherry blossom. The petals settle at the bottom and finish the last mile for those who did not return.' },
  { key: 'honey_goat_milk', name: 'Honeyed Goat’s Milk', icon: '🥛', price: 10, desc: 'Warm goat’s milk stirred with a spoon of honey. Settles the stomach and calms the nerves; late arrivals swear by it.' },
  { key: 'lemon_fizz', name: 'Lemon Fizz', icon: '🍋', price: 12, desc: 'A whole lemon squeezed into iced soda. Sharp enough to wake you mid-sentence.' },
  { key: 'ember_vigil_wine', name: 'Ember Vigil', icon: '🔥', price: 14, desc: 'A cloudy wine kept warm by the hearth’s embers; the night watch drinks it one sip at a time until dawn.' },
  { key: 'honey_mead', name: 'Honey Mead', icon: '🍯', price: 15, desc: 'Sticky rice and wild honey fermented together. Sweet and slow, with a kick that arrives late.' },
  { key: 'berry_wine', name: 'Sour Berry Wine', icon: '🍓', price: 18, desc: 'Mountain berries pressed into wine. Sour at the first sip, with a long, quiet sweetness after.' },
  { key: 'sea_rum', name: 'Seabreeze Rum', icon: '⚓', price: 22, desc: 'Strong spirits carried back by the river boatmen, with a faint salt-and-fish tang of the sea.' },
  { key: 'mulled_wine', name: 'Spiced Mulled Wine', icon: '☕', price: 25, desc: 'Red wine simmered with cinnamon, clove and orange peel. The warmest cup in the hall on a winter night.' },
  { key: 'hunter_shochu', name: 'Hunter’s Shochu', icon: '🏹', price: 30, desc: 'Distilled by mountain hunters, rough enough to scrape the throat, but one gulp drives the cold out.' },
  { key: 'rye_spirit', name: 'Rye Spirit', icon: '🥃', price: 40, desc: 'Triple-distilled and clear as spring water. Goes down like a line of fire.' },
  { key: 'mercenary_vodka', name: 'Mercenary Vodka', icon: '⚔️', price: 50, desc: 'Said to have been distilled to clean expedition wounds. It ended up on the menu instead.' },
  { key: 'dwarf_ale', name: 'Dwarven Cellar Stout', icon: '🍻', price: 65, desc: 'A black malt ale aged three years or more. Thick enough to coat a spoon.' },
  { key: 'sand_lizard_tequila', name: 'Sand Lizard Tequila', icon: '🦎', price: 80, desc: 'A desert caravan spirit, served with salt on the rim and a dried sand-lizard fruit.' },
  { key: 'amber_reserve', name: 'Amber Reserve', icon: '🍷', price: 100, desc: 'Rice wine sealed in clay jars for twelve years. Amber in color, soft on the tongue.' },
  { key: 'moonlight_brandy', name: 'Moonlight Brandy', icon: '🌙', price: 120, desc: 'Fruit brandy distilled only on the night of a full moon. Held to the lamplight, the glass shows a silver edge.' },
  { key: 'elf_nectar', name: 'Elfflower Nectar', icon: '🌸', price: 150, desc: 'A sweet wine of a hundred morning dews. The scent is so faint you must lean to the rim to find it.' },
  { key: 'bard_champagne', name: 'Bard’s Champagne', icon: '🥂', price: 180, desc: 'The cork pops like a struck bell, and someone always starts a song when the bubbles rise.' },
  { key: 'witch_brew', name: 'Witch’s Brew', icon: '🧪', price: 220, desc: 'A drink that changes color with the light. No one can name the recipe, and no one dares ask.' },
  { key: 'dragon_flame', name: 'Dragon’s Breath', icon: '🔥', price: 250, desc: 'It catches fire on the way down, a line of flame from throat to dantian. A cultivator’s favorite.' },
  { key: 'frost_icewine', name: 'Frostwhisper Icewine', icon: '❄️', price: 300, desc: 'Pressed from the first frozen fruit after frostfall. Restrained sweetness; the glass wears frost all year.' },
  { key: 'royal_gold', name: 'Royal Gold', icon: '👑', price: 350, desc: 'True gold leaf sinks to the bottom. The last sip is where the imperial aura shows.' },
  { key: 'phoenix_feather', name: 'Phoenix Feather Cup', icon: '🍷', price: 420, desc: 'The wine throws a red, feather-shaped shimmer. A single drop is said to restore half a day’s vigor.' },
  { key: 'abyss_tear', name: 'Tear of the Abyss', icon: '🌌', price: 500, desc: 'The most expensive cup on the list. Black as if the whole night sky had been poured in.' },
]

// Mirrors ADVENTURER_S1_TAVERN_FOODS in the xianxia pack (key / icon / price / timings kept identical).
export const TAVERN_FOODS: FoodMeta[] = [
  { key: 'butter_roll', name: 'Buttered Flatbread', icon: '🥖', price: 10, duration_minutes: 15, stamina_restore: 6, hp_restore: 0, desc: 'A golden flatbread brushed with clear oil. Plain, warm, and kind to an empty stomach.' },
  { key: 'shrimp_dumplings', name: 'Shrimp Dumplings', icon: '🥟', price: 12, duration_minutes: 20, stamina_restore: 8, hp_restore: 0, desc: 'Translucent wrappers around sweet shrimp, served steaming in a bamboo basket.' },
  { key: 'caramel_pudding', name: 'Osmanthus Sweet Cake', icon: '🍮', price: 15, duration_minutes: 20, stamina_restore: 0, hp_restore: 5, desc: 'A silky rice cake under osmanthus syrup; sweet enough to comfort the aches of the road.' },
  { key: 'mushroom_soup', name: 'Wild Mushroom Soup', icon: '🍲', price: 18, duration_minutes: 25, stamina_restore: 0, hp_restore: 6, desc: 'Forest mushrooms simmered slowly in clear broth. Warm and mellow; made for slow recovery.' },
  { key: 'honey_crepe', name: 'Honey Fruit Crepe', icon: '🥞', price: 22, duration_minutes: 30, stamina_restore: 10, hp_restore: 3, desc: 'A thin crepe rolled with seasonal fruit and honey. Light, soft, and filling enough.' },
  { key: 'cloud_souffle', name: 'Cloud Souffle', icon: '🧁', price: 36, duration_minutes: 40, stamina_restore: 14, hp_restore: 6, desc: 'It rises like a cloud out of the oven and must be eaten patiently, while it is still soft and sweet.' },
  { key: 'herb_roast_chicken', name: 'Herb-Roasted Pheasant', icon: '🍗', price: 45, duration_minutes: 45, stamina_restore: 16, hp_restore: 8, desc: 'Crisp skin, rich juices. The most dependable meal after a hard expedition.' },
  { key: 'harbor_seafood_rice', name: 'Harbor Seafood Rice', icon: '🥘', price: 60, duration_minutes: 60, stamina_restore: 20, hp_restore: 10, desc: 'Seafood, stock and spices cooked down into the rice. The richest — and slowest — meal in the hall.' },
]
