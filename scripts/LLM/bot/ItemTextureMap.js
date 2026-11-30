/**
 * Resolves Minecraft item typeIds to vanilla Bedrock UI texture paths
 * so the 9x6 Bot Inventory Grid displays crisp icons across Bedrock 1.26+.
 */

const EXACT_TEXTURES = {
    "aaip:console_device": "textures/items/aaip_console_device",
    // Weapons & tools whose texture names differ from their typeId
    "minecraft:wooden_sword": "textures/items/wood_sword",
    "minecraft:wooden_pickaxe": "textures/items/wood_pickaxe",
    "minecraft:wooden_axe": "textures/items/wood_axe",
    "minecraft:wooden_shovel": "textures/items/wood_shovel",
    "minecraft:wooden_hoe": "textures/items/wood_hoe",
    "minecraft:golden_sword": "textures/items/gold_sword",
    "minecraft:golden_pickaxe": "textures/items/gold_pickaxe",
    "minecraft:golden_axe": "textures/items/gold_axe",
    "minecraft:golden_shovel": "textures/items/gold_shovel",
    "minecraft:golden_hoe": "textures/items/gold_hoe",
    "minecraft:golden_helmet": "textures/items/gold_helmet",
    "minecraft:golden_chestplate": "textures/items/gold_chestplate",
    "minecraft:golden_leggings": "textures/items/gold_leggings",
    "minecraft:golden_boots": "textures/items/gold_boots",
    "minecraft:golden_apple": "textures/items/apple_golden",
    "minecraft:enchanted_golden_apple": "textures/items/apple_golden",
    "minecraft:golden_carrot": "textures/items/carrot_golden",
    "minecraft:bow": "textures/items/bow_standby",
    "minecraft:crossbow": "textures/items/crossbow_standby",
    "minecraft:shield": "textures/items/iron_chestplate",
    "minecraft:totem_of_undying": "textures/items/totem",
    "minecraft:cooked_beef": "textures/items/beef_cooked",
    "minecraft:beef": "textures/items/beef_raw",
    "minecraft:cooked_porkchop": "textures/items/porkchop_cooked",
    "minecraft:porkchop": "textures/items/porkchop_raw",
    "minecraft:cooked_chicken": "textures/items/chicken_cooked",
    "minecraft:chicken": "textures/items/chicken_raw",
    "minecraft:cooked_mutton": "textures/items/mutton_cooked",
    "minecraft:mutton": "textures/items/mutton_raw",
    "minecraft:cooked_cod": "textures/items/fish_cooked",
    "minecraft:cod": "textures/items/fish_raw",
    "minecraft:cooked_salmon": "textures/items/fish_salmon_cooked",
    "minecraft:salmon": "textures/items/fish_salmon_raw",
    "minecraft:baked_potato": "textures/items/potato_baked",
    "minecraft:water_bucket": "textures/items/bucket_water",
    "minecraft:lava_bucket": "textures/items/bucket_lava",
    "minecraft:milk_bucket": "textures/items/bucket_milk",
    "minecraft:bucket": "textures/items/bucket_empty",
    "minecraft:firework_rocket": "textures/items/fireworks",
    "minecraft:splash_potion": "textures/items/potion_bottle_splash_heal",
    "minecraft:potion": "textures/items/potion_bottle_heal",
    "minecraft:lapis_lazuli": "textures/items/dye_powder_blue",
    "minecraft:redstone": "textures/items/redstone_dust",
    "minecraft:wheat_seeds": "textures/items/seeds_wheat",
    "minecraft:torch": "textures/blocks/torch_on",
    "minecraft:soul_torch": "textures/blocks/soul_torch",
    "minecraft:chest": "textures/blocks/chest_front",
    "minecraft:barrel": "textures/blocks/barrel_side",
    "minecraft:crafting_table": "textures/blocks/crafting_table_top",
    "minecraft:furnace": "textures/blocks/furnace_front_off",
    "minecraft:blast_furnace": "textures/blocks/blast_furnace_front_off",
    "minecraft:smoker": "textures/blocks/smoker_front_off",
    "minecraft:bed": "textures/items/bed_red",
    "minecraft:oak_log": "textures/blocks/log_oak",
    "minecraft:spruce_log": "textures/blocks/log_spruce",
    "minecraft:birch_log": "textures/blocks/log_birch",
    "minecraft:jungle_log": "textures/blocks/log_jungle",
    "minecraft:acacia_log": "textures/blocks/log_acacia",
    "minecraft:dark_oak_log": "textures/blocks/log_big_oak",
    "minecraft:mangrove_log": "textures/blocks/mangrove_log_side",
    "minecraft:cherry_log": "textures/blocks/cherry_log_side",
    "minecraft:oak_planks": "textures/blocks/planks_oak",
    "minecraft:spruce_planks": "textures/blocks/planks_spruce",
    "minecraft:birch_planks": "textures/blocks/planks_birch",
    "minecraft:jungle_planks": "textures/blocks/planks_jungle",
    "minecraft:acacia_planks": "textures/blocks/planks_acacia",
    "minecraft:dark_oak_planks": "textures/blocks/planks_big_oak",
    "minecraft:cobblestone": "textures/blocks/cobblestone",
    "minecraft:cobbled_deepslate": "textures/blocks/deepslate/cobbled_deepslate",
    "minecraft:deepslate": "textures/blocks/deepslate/deepslate",
    "minecraft:stone": "textures/blocks/stone",
    "minecraft:dirt": "textures/blocks/dirt",
    "minecraft:grass_block": "textures/blocks/grass_side_carried",
    "minecraft:sand": "textures/blocks/sand",
    "minecraft:gravel": "textures/blocks/gravel",
    "minecraft:obsidian": "textures/blocks/obsidian",
    "minecraft:netherrack": "textures/blocks/netherrack",
    "minecraft:ancient_debris": "textures/blocks/ancient_debris_side",
    "minecraft:oak_sapling": "textures/blocks/sapling_oak",
    "minecraft:spruce_sapling": "textures/blocks/sapling_spruce",
    "minecraft:birch_sapling": "textures/blocks/sapling_birch",
    "minecraft:jungle_sapling": "textures/blocks/sapling_jungle",
    "minecraft:acacia_sapling": "textures/blocks/sapling_acacia",
    "minecraft:dark_oak_sapling": "textures/blocks/sapling_roofed_oak",
    "minecraft:white_wool": "textures/blocks/wool_colored_white",
    "minecraft:black_wool": "textures/blocks/wool_colored_black",
    "minecraft:red_wool": "textures/blocks/wool_colored_red",
    "minecraft:blue_wool": "textures/blocks/wool_colored_blue",
    "minecraft:blue_harness": "textures/items/saddle",
    "minecraft:red_harness": "textures/items/saddle"
};

const KNOWN_ITEM_BASENAMES = new Set([
    "stone_sword", "stone_pickaxe", "stone_axe", "stone_shovel", "stone_hoe",
    "iron_sword", "iron_pickaxe", "iron_axe", "iron_shovel", "iron_hoe",
    "diamond_sword", "diamond_pickaxe", "diamond_axe", "diamond_shovel", "diamond_hoe",
    "netherite_sword", "netherite_pickaxe", "netherite_axe", "netherite_shovel", "netherite_hoe",
    "leather_helmet", "leather_chestplate", "leather_leggings", "leather_boots",
    "chainmail_helmet", "chainmail_chestplate", "chainmail_leggings", "chainmail_boots",
    "iron_helmet", "iron_chestplate", "iron_leggings", "iron_boots",
    "diamond_helmet", "diamond_chestplate", "diamond_leggings", "diamond_boots",
    "netherite_helmet", "netherite_chestplate", "netherite_leggings", "netherite_boots",
    "mace", "trident", "wind_charge", "arrow", "ender_pearl", "ender_eye", "snowball",
    "coal", "charcoal", "diamond", "emerald", "iron_ingot", "gold_ingot", "copper_ingot",
    "netherite_ingot", "netherite_scrap", "raw_iron", "raw_gold", "raw_copper",
    "stick", "flint", "flint_and_steel", "string", "feather", "leather", "bone", "bone_meal",
    "gunpowder", "rotten_flesh", "spider_eye", "blaze_rod", "blaze_powder", "echo_shard",
    "amethyst_shard", "quartz", "glowstone_dust", "slime_ball", "magma_cream", "ghast_tear",
    "apple", "bread", "carrot", "potato", "wheat", "melon_slice", "cookie", "pumpkin_pie",
    "saddle", "lead", "name_tag", "compass", "clock", "spyglass", "shears", "fishing_rod",
    "book", "enchanted_book", "paper", "map", "experience_bottle", "elytra", "fire_charge",
    "bundle", "iron_horse_armor", "diamond_horse_armor", "gold_horse_armor"
]);

export function getItemTexturePath(typeId) {
    if (!typeId) return "";
    if (EXACT_TEXTURES[typeId]) return EXACT_TEXTURES[typeId];

    const shortId = typeId.replace(/^minecraft:/, "");
    if (KNOWN_ITEM_BASENAMES.has(shortId)) {
        return "textures/items/" + shortId;
    }
    if (shortId.endsWith("_ore")) {
        if (shortId.startsWith("deepslate_")) return "textures/blocks/deepslate/" + shortId;
        return "textures/blocks/" + shortId;
    }
    if (shortId.endsWith("_planks")) return "textures/blocks/planks_oak";
    if (shortId.endsWith("_log")) return "textures/blocks/log_oak";
    if (shortId.endsWith("_wool")) return "textures/blocks/wool_colored_white";
    if (shortId.endsWith("_sapling")) return "textures/blocks/sapling_oak";
    if (shortId.endsWith("_bed")) return "textures/items/bed_red";
    if (shortId.endsWith("_sword")) return "textures/items/iron_sword";
    if (shortId.endsWith("_pickaxe")) return "textures/items/iron_pickaxe";
    if (shortId.endsWith("_axe")) return "textures/items/iron_axe";
    if (shortId.endsWith("_shovel")) return "textures/items/iron_shovel";
    if (shortId.endsWith("_hoe")) return "textures/items/iron_hoe";
    if (shortId.endsWith("_helmet")) return "textures/items/iron_helmet";
    if (shortId.endsWith("_chestplate")) return "textures/items/iron_chestplate";
    if (shortId.endsWith("_leggings")) return "textures/items/iron_leggings";
    if (shortId.endsWith("_boots")) return "textures/items/iron_boots";
    if (shortId.includes("potion")) return "textures/items/potion_bottle_heal";
    if (shortId.includes("bucket")) return "textures/items/bucket_empty";
    if (shortId.includes("spawn_egg")) return "textures/items/egg";
    if (shortId.includes("door")) return "textures/items/door_wood";
    if (shortId.includes("boat")) return "textures/items/boat_oak";
    return "textures/items/bundle";
}

export function formatItemDisplayName(item) {
    if (!item) return "Kosong";
    if (item.nameTag && item.nameTag.trim()) return item.nameTag.trim();
    const raw = (item.typeId || "item").replace(/^minecraft:/, "");
    return raw.split("_").map((w) => w ? (w[0].toUpperCase() + w.slice(1)) : "").join(" ");
}
