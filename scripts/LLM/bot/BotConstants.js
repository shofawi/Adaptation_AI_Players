import { BlockTypes } from "@minecraft/server";

const BOT_NAME = "Ahmad Raja Kegelapan";

const HOSTILE_TYPES = new Set([
    "minecraft:zombie", "minecraft:zombie_villager", "minecraft:husk", "minecraft:drowned",
    "minecraft:skeleton", "minecraft:stray", "minecraft:bogged", "minecraft:spider",
    "minecraft:cave_spider", "minecraft:creeper", "minecraft:witch", "minecraft:pillager",
    "minecraft:vindicator", "minecraft:evocation_illager", "minecraft:vex", "minecraft:ravager",
    "minecraft:breeze", "minecraft:slime", "minecraft:magma_cube", "minecraft:phantom",
    "minecraft:silverfish", "minecraft:blaze", "minecraft:ghast", "minecraft:wither_skeleton",
    "minecraft:piglin_brute", "minecraft:hoglin", "minecraft:zoglin",
    "minecraft:guardian", "minecraft:elder_guardian", "minecraft:wither"
]);

// Mob netral: JANGAN pernah diserang duluan (walau punya EnemyTag dari add-on) kecuali mereka menyerang Ahmad/player lebih dulu!
const NEUTRAL_UNPROVOKED = new Set([
    "minecraft:enderman", "minecraft:zombified_piglin", "minecraft:iron_golem",
    "minecraft:wolf", "minecraft:bee", "minecraft:llama", "minecraft:polar_bear", "minecraft:panda"
]);

const ANIMAL_TYPES = new Set([
    "minecraft:cow", "minecraft:pig", "minecraft:sheep", "minecraft:chicken", "minecraft:rabbit",
    "minecraft:cod", "minecraft:salmon", "minecraft:tropicalfish", "minecraft:pufferfish", "minecraft:squid"
]);

const AQUATIC_TYPES = new Set([
    "minecraft:cod", "minecraft:salmon", "minecraft:tropicalfish", "minecraft:pufferfish",
    "minecraft:squid", "minecraft:glow_squid", "minecraft:dolphin", "minecraft:turtle", "minecraft:drowned"
]);

const ENTITY_FILTER_MAP = {
    fish: ["minecraft:cod", "minecraft:salmon", "minecraft:tropicalfish", "minecraft:pufferfish"],
    ikan: ["minecraft:cod", "minecraft:salmon", "minecraft:tropicalfish", "minecraft:pufferfish"],
    cod: ["minecraft:cod"],
    salmon: ["minecraft:salmon"],
    squid: ["minecraft:squid", "minecraft:glow_squid"],
    glow_squid: ["minecraft:glow_squid"],
    cumi: ["minecraft:squid", "minecraft:glow_squid"],
    cow: ["minecraft:cow", "minecraft:mooshroom"],
    sapi: ["minecraft:cow", "minecraft:mooshroom"],
    steak: ["minecraft:cow", "minecraft:mooshroom"],
    beef: ["minecraft:cow", "minecraft:mooshroom"],
    pig: ["minecraft:pig"],
    babi: ["minecraft:pig"],
    pork: ["minecraft:pig"],
    porkchop: ["minecraft:pig"],
    sheep: ["minecraft:sheep"],
    domba: ["minecraft:sheep"],
    mutton: ["minecraft:sheep"],
    chicken: ["minecraft:chicken"],
    ayam: ["minecraft:chicken"],
    rabbit: ["minecraft:rabbit"],
    kelinci: ["minecraft:rabbit"],
    food: ["minecraft:cow", "minecraft:mooshroom", "minecraft:pig", "minecraft:sheep", "minecraft:chicken", "minecraft:rabbit", "minecraft:salmon", "minecraft:cod"],
    makanan: ["minecraft:cow", "minecraft:mooshroom", "minecraft:pig", "minecraft:sheep", "minecraft:chicken", "minecraft:rabbit", "minecraft:salmon", "minecraft:cod"],
    daging: ["minecraft:cow", "minecraft:mooshroom", "minecraft:pig", "minecraft:sheep", "minecraft:chicken"],
    meat: ["minecraft:cow", "minecraft:mooshroom", "minecraft:pig", "minecraft:sheep", "minecraft:chicken"],
    zombie: ["minecraft:zombie", "minecraft:zombie_villager", "minecraft:husk", "minecraft:drowned"],
    skeleton: ["minecraft:skeleton", "minecraft:stray", "minecraft:bogged"],
    creeper: ["minecraft:creeper"],
    spider: ["minecraft:spider", "minecraft:cave_spider"],
    enderman: ["minecraft:enderman"],
    witch: ["minecraft:witch"],
    pillager: ["minecraft:pillager", "minecraft:vindicator"],
    slime: ["minecraft:slime"],
    drowned: ["minecraft:drowned"],
    blaze: ["minecraft:blaze"]
};

const FOOD_KEYWORDS = [
    "cooked_beef", "cooked_porkchop", "cooked_mutton", "cooked_chicken", "cooked_salmon",
    "cooked_cod", "bread", "baked_potato", "golden_carrot", "pumpkin_pie",
    "apple", "carrot", "sweet_berries", "melon_slice",
    "beef", "porkchop", "mutton", "chicken", "cod", "salmon",
    "golden_apple", "enchanted_golden_apple"
];

const EMERGENCY_FOOD_KEYWORDS = [
    "enchanted_golden_apple", "golden_apple",
    "cooked_beef", "cooked_porkchop", "cooked_mutton", "cooked_chicken", "cooked_salmon",
    "cooked_cod", "golden_carrot", "bread", "baked_potato", "apple"
];

const KEEP_KEYWORDS = [
    "_sword", "_pickaxe", "_axe", "_shovel", "_hoe",
    "_helmet", "_chestplate", "_leggings", "_boots",
    "shield", "totem", "flint_and_steel", "bucket", "sapling", "propagule",
    "bow", "crossbow", "arrow", "torch", "lantern", "obsidian",
    "enchanted_golden_apple", "golden_apple",
    "cooked_", "bread", "apple", "carrot", "potato"
];

const LOG_TO_SAPLING = {
    "minecraft:oak_log": "minecraft:oak_sapling",
    "minecraft:birch_log": "minecraft:birch_sapling",
    "minecraft:spruce_log": "minecraft:spruce_sapling",
    "minecraft:jungle_log": "minecraft:jungle_sapling",
    "minecraft:acacia_log": "minecraft:acacia_sapling",
    "minecraft:dark_oak_log": "minecraft:dark_oak_sapling",
    "minecraft:cherry_log": "minecraft:cherry_sapling",
    "minecraft:pale_oak_log": "minecraft:pale_oak_sapling",
    "minecraft:mangrove_log": "minecraft:mangrove_propagule"
};

const SAPLING_TYPES = new Set(Object.values(LOG_TO_SAPLING));

const SOIL_FOR_SAPLING = new Set([
    "minecraft:dirt", "minecraft:grass_block", "minecraft:podzol",
    "minecraft:coarse_dirt", "minecraft:rooted_dirt", "minecraft:mud", "minecraft:moss_block"
]);

const TORCH_LIGHT_BLOCKS = [
    "minecraft:torch", "minecraft:soul_torch", "minecraft:copper_torch",
    "minecraft:lantern", "minecraft:soul_lantern", "minecraft:glowstone",
    "minecraft:sea_lantern", "minecraft:campfire", "minecraft:soul_campfire",
    "minecraft:lit_pumpkin", "minecraft:jack_o_lantern", "minecraft:shroomlight"
];

const STRUCTURE_SPECS = {
    village: {
        label: "Village (Desa)",
        locateId: "village",
        entities: ["minecraft:villager", "minecraft:villager_v2", "minecraft:iron_golem"],
        blocks: ["minecraft:bell", "minecraft:hay_block", "minecraft:composter", "minecraft:lectern"],
        aquatic: false
    },
    pillager_outpost: {
        label: "Pillager Outpost",
        locateId: "pillager_outpost",
        entities: ["minecraft:pillager"],
        blocks: ["minecraft:target", "minecraft:dark_oak_fence", "minecraft:carved_pumpkin"],
        aquatic: false
    },
    monument: {
        label: "Ocean Monument",
        locateId: "monument",
        entities: ["minecraft:guardian", "minecraft:elder_guardian"],
        blocks: ["minecraft:prismarine", "minecraft:dark_prismarine", "minecraft:prismarine_bricks", "minecraft:sea_lantern"],
        aquatic: true
    },
    mansion: {
        label: "Woodland Mansion",
        locateId: "mansion",
        entities: ["minecraft:vindicator", "minecraft:evocation_illager", "minecraft:allay"],
        blocks: ["minecraft:dark_oak_planks", "minecraft:cobblestone_wall"],
        aquatic: false
    },
    ruined_portal: {
        label: "Ruined Portal",
        locateId: "ruined_portal",
        entities: [],
        blocks: ["minecraft:crying_obsidian", "minecraft:magma", "minecraft:netherrack", "minecraft:gold_block"],
        aquatic: false
    },
    temple: {
        label: "Temple / Pyramid / Witch Hut",
        locateId: "temple",
        entities: ["minecraft:witch"],
        blocks: ["minecraft:chiseled_sandstone", "minecraft:orange_terracotta", "minecraft:mossy_cobblestone", "minecraft:dispenser", "minecraft:cauldron"],
        aquatic: false
    },
    shipwreck: {
        label: "Shipwreck (Kapal Karam)",
        locateId: "shipwreck",
        entities: [],
        blocks: ["minecraft:chest", "minecraft:barrel"],
        aquatic: true
    },
    mineshaft: {
        label: "Mineshaft",
        locateId: "mineshaft",
        entities: ["minecraft:cave_spider"],
        blocks: ["minecraft:rail", "minecraft:web"],
        aquatic: false
    },
    stronghold: {
        label: "Stronghold",
        locateId: "stronghold",
        entities: ["minecraft:silverfish"],
        blocks: ["minecraft:end_portal_frame", "minecraft:iron_bars", "minecraft:stonebrick"],
        aquatic: false
    },
    ancient_city: {
        label: "Ancient City",
        locateId: "ancient_city",
        entities: ["minecraft:warden"],
        blocks: ["minecraft:sculk_shrieker", "minecraft:reinforced_deepslate", "minecraft:sculk_catalyst"],
        aquatic: false
    },
    trial_chambers: {
        label: "Trial Chambers",
        locateId: "trial_chambers",
        entities: ["minecraft:breeze", "minecraft:bogged"],
        blocks: ["minecraft:trial_spawner", "minecraft:vault", "minecraft:copper_bulb", "minecraft:tuff_bricks"],
        aquatic: false
    },
    igloo: {
        label: "Igloo",
        locateId: "igloo",
        entities: [],
        blocks: ["minecraft:red_carpet", "minecraft:snow"],
        aquatic: false
    },
    fortress: {
        label: "Nether Fortress",
        locateId: "fortress",
        entities: ["minecraft:blaze", "minecraft:wither_skeleton"],
        blocks: ["minecraft:nether_brick", "minecraft:nether_brick_fence"],
        aquatic: false
    },
    bastion_remnant: {
        label: "Bastion Remnant",
        locateId: "bastion_remnant",
        entities: ["minecraft:piglin_brute"],
        blocks: ["minecraft:gilded_blackstone", "minecraft:polished_blackstone_bricks"],
        aquatic: false
    }
};

const ORE_TARGETS = {
    mining_stone: ["minecraft:stone", "minecraft:deepslate", "minecraft:cobblestone"],
    mining_coal: ["minecraft:coal_ore", "minecraft:deepslate_coal_ore"],
    mining_copper: ["minecraft:copper_ore", "minecraft:deepslate_copper_ore"],
    mining_iron: ["minecraft:iron_ore", "minecraft:deepslate_iron_ore"],
    mining_gold: ["minecraft:gold_ore", "minecraft:deepslate_gold_ore"],
    mining_diamond: ["minecraft:diamond_ore", "minecraft:deepslate_diamond_ore"],
    mining_redstone: ["minecraft:redstone_ore", "minecraft:deepslate_redstone_ore"],
    mining_lapis: ["minecraft:lapis_ore", "minecraft:deepslate_lapis_ore"],
    mining_emerald: ["minecraft:emerald_ore", "minecraft:deepslate_emerald_ore"]
};

// Kedalaman optimal (Minecraft 1.18+ / 1.26) untuk staircase shaft & branch strip-mining
const ORE_TARGET_Y = {
    mining_iron: 16,
    mining_lapis: 0,
    mining_gold: -16,
    mining_redstone: -54,
    mining_diamond: -54,
    mining_coal: 48,
    mining_copper: 48,
    mining_emerald: 48
};

const MINE_DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

const LOG_TYPES = new Set([
    "minecraft:oak_log", "minecraft:birch_log", "minecraft:spruce_log", "minecraft:jungle_log",
    "minecraft:acacia_log", "minecraft:dark_oak_log", "minecraft:mangrove_log",
    "minecraft:cherry_log", "minecraft:pale_oak_log"
]);

const SOFT_OBSTACLES = new Set([
    "minecraft:dirt", "minecraft:grass_block", "minecraft:coarse_dirt", "minecraft:rooted_dirt",
    "minecraft:podzol", "minecraft:mycelium", "minecraft:mud", "minecraft:clay",
    "minecraft:sand", "minecraft:red_sand", "minecraft:gravel", "minecraft:snow",
    "minecraft:soul_sand", "minecraft:soul_soil"
]);

const ROCK_OBSTACLES = new Set([
    "minecraft:stone", "minecraft:deepslate", "minecraft:andesite", "minecraft:diorite",
    "minecraft:granite", "minecraft:tuff", "minecraft:calcite", "minecraft:sandstone",
    "minecraft:red_sandstone", "minecraft:netherrack", "minecraft:dripstone_block"
]);

const JUNK_ITEMS = new Set([
    "minecraft:rotten_flesh", "minecraft:poisonous_potato", "minecraft:spider_eye",
    "minecraft:wheat_seeds", "minecraft:beetroot_seeds", "minecraft:melon_seeds",
    "minecraft:pumpkin_seeds", "minecraft:torchflower_seeds", "minecraft:pitcher_pod",
    "minecraft:deadbush", "minecraft:short_grass", "minecraft:tall_grass", "minecraft:fern",
    "minecraft:dandelion", "minecraft:poppy", "minecraft:blue_orchid", "minecraft:allium",
    "minecraft:azure_bluet", "minecraft:oxeye_daisy", "minecraft:cornflower",
    "minecraft:lily_of_the_valley", "minecraft:sunflower", "minecraft:lilac",
    "minecraft:rose_bush", "minecraft:peony", "minecraft:kelp", "minecraft:seagrass",
    "minecraft:waterlily", "minecraft:vine", "minecraft:snowball", "minecraft:bowl",
    "minecraft:glow_lichen", "minecraft:hanging_roots"
]);

const BULK_CAP_ITEMS = new Set([
    "minecraft:dirt", "minecraft:cobblestone", "minecraft:cobbled_deepslate",
    "minecraft:andesite", "minecraft:diorite", "minecraft:granite", "minecraft:tuff",
    "minecraft:gravel", "minecraft:sand", "minecraft:red_sand", "minecraft:netherrack",
    "minecraft:deepslate", "minecraft:calcite"
]);

const CHEST_BLOCK_TYPES = ["minecraft:chest", "minecraft:trapped_chest", "minecraft:barrel"];

// Fallback ID pintu valid Bedrock (TANPA minecraft:oak_door karena di Bedrock namanya minecraft:wooden_door!)
const FALLBACK_DOOR_TYPES = [
    "minecraft:wooden_door", "minecraft:spruce_door", "minecraft:birch_door",
    "minecraft:jungle_door", "minecraft:acacia_door", "minecraft:dark_oak_door", "minecraft:mangrove_door",
    "minecraft:cherry_door", "minecraft:bamboo_door", "minecraft:crimson_door", "minecraft:warped_door",
    "minecraft:pale_oak_door", "minecraft:copper_door", "minecraft:exposed_copper_door",
    "minecraft:weathered_copper_door", "minecraft:oxidized_copper_door",
    "minecraft:waxed_copper_door", "minecraft:waxed_exposed_copper_door",
    "minecraft:waxed_weathered_copper_door", "minecraft:waxed_oxidized_copper_door",
    "minecraft:fence_gate", "minecraft:spruce_fence_gate", "minecraft:birch_fence_gate",
    "minecraft:jungle_fence_gate", "minecraft:acacia_fence_gate", "minecraft:dark_oak_fence_gate",
    "minecraft:mangrove_fence_gate", "minecraft:cherry_fence_gate", "minecraft:bamboo_fence_gate",
    "minecraft:crimson_fence_gate", "minecraft:warped_fence_gate", "minecraft:pale_oak_fence_gate"
];

let CACHED_DOOR_TYPES = null;
let DYNAMIC_REGISTRY_DONE = false;

function initDynamicBlockRegistry() {
    if (DYNAMIC_REGISTRY_DONE) return;
    DYNAMIC_REGISTRY_DONE = true;
    try {
        const all = BlockTypes.getAll();
        const dynamicDoors = [];
        for (const bt of all) {
            const id = bt?.id || "";
            if (!id) continue;
            const low = id.toLowerCase();
            // 1. Pintu & fence gate dinamis (tahan update versi Minecraft baru!)
            if (!low.includes("iron_door") && !low.includes("trapdoor")
                && (low.endsWith("_door") || low.endsWith("_fence_gate") || low === "minecraft:fence_gate")) {
                dynamicDoors.push(id);
            }
            // 2. Jenis kayu/batang baru (*_log / *_stem, bukan stripped_*)
            if (!low.includes("stripped_") && (low.endsWith("_log") || low.endsWith("_stem"))) {
                LOG_TYPES.add(id);
            }
            // 3. Jenis ore baru (*_ore) otomatis masuk ORE_TARGETS yang cocok
            if (low.endsWith("_ore")) {
                const oreMap = [
                    ["diamond", "mining_diamond"], ["iron", "mining_iron"], ["gold", "mining_gold"],
                    ["coal", "mining_coal"], ["copper", "mining_copper"], ["redstone", "mining_redstone"],
                    ["lapis", "mining_lapis"], ["emerald", "mining_emerald"]
                ];
                for (const [kw, key] of oreMap) {
                    if (low.includes(kw) && ORE_TARGETS[key] && !ORE_TARGETS[key].includes(id)) {
                        ORE_TARGETS[key].push(id);
                    }
                }
            }
        }
        if (dynamicDoors.length > 0) CACHED_DOOR_TYPES = dynamicDoors;
    } catch {}
}

function getValidDoorBlockTypes() {
    if (!DYNAMIC_REGISTRY_DONE) initDynamicBlockRegistry();
    if (CACHED_DOOR_TYPES) return CACHED_DOOR_TYPES;
    CACHED_DOOR_TYPES = FALLBACK_DOOR_TYPES.filter((id) => {
        try { return !!BlockTypes.get(id); } catch { return true; }
    });
    return CACHED_DOOR_TYPES;
}

let CACHED_LIGHT_TYPES = null;

function getValidLightBlockTypes() {
    if (CACHED_LIGHT_TYPES) return CACHED_LIGHT_TYPES;
    const valid = TORCH_LIGHT_BLOCKS.filter((id) => {
        try { return !!BlockTypes.get(id); } catch { return false; }
    });
    CACHED_LIGHT_TYPES = valid.length > 0 ? valid : ["minecraft:torch", "minecraft:soul_torch", "minecraft:lantern"];
    return CACHED_LIGHT_TYPES;
}

function dist3(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export {
    BOT_NAME,
    HOSTILE_TYPES,
    NEUTRAL_UNPROVOKED,
    ANIMAL_TYPES,
    AQUATIC_TYPES,
    ENTITY_FILTER_MAP,
    FOOD_KEYWORDS,
    EMERGENCY_FOOD_KEYWORDS,
    KEEP_KEYWORDS,
    LOG_TO_SAPLING,
    SAPLING_TYPES,
    SOIL_FOR_SAPLING,
    TORCH_LIGHT_BLOCKS,
    STRUCTURE_SPECS,
    ORE_TARGETS,
    ORE_TARGET_Y,
    MINE_DIRS,
    LOG_TYPES,
    SOFT_OBSTACLES,
    ROCK_OBSTACLES,
    JUNK_ITEMS,
    BULK_CAP_ITEMS,
    CHEST_BLOCK_TYPES,
    FALLBACK_DOOR_TYPES,
    initDynamicBlockRegistry,
    getValidDoorBlockTypes,
    getValidLightBlockTypes,
    dist3
};
