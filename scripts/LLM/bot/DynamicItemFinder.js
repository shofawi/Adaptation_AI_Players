import { BlockTypes, TicksPerSecond } from "@minecraft/server";
import { LOG_TYPES, ORE_TARGETS, dist3 } from "LLM/bot/BotConstants";

const ID_ALIAS_MAP = {
    "besi": "raw_iron",
    "besi_mentah": "raw_iron",
    "iron": "raw_iron",
    "iron_ingot": "raw_iron",
    "emas": "raw_gold",
    "emas_mentah": "raw_gold",
    "gold": "raw_gold",
    "gold_ingot": "raw_gold",
    "tembaga": "raw_copper",
    "tembaga_mentah": "raw_copper",
    "copper": "raw_copper",
    "copper_ingot": "raw_copper",
    "berlian": "diamond",
    "intan": "diamond",
    "batu_bara": "coal",
    "batubara": "coal",
    "arang": "coal",
    "zamrud": "emerald",
    "kuarsa": "quartz",
    "nether_quartz": "quartz",
    "netherite": "ancient_debris",
    "debris": "ancient_debris",
    "netherite_scrap": "ancient_debris",
    "kayu": "log",
    "wood": "log",
    "batu": "stone",
    "pasir": "sand",
    "tanah_liat": "clay",
    "kerikil": "gravel",
    "mutiara": "ender_pearl",
    "pearl": "ender_pearl",
    "slime": "slime_ball",
    "mesiu": "gunpowder",
    "bubuk_mesiu": "gunpowder",
    "benang": "string",
    "tulang": "bone",
    "kulit": "leather",
    "wol": "wool",
    "madu": "honeycomb",
    "salju": "snowball",
    "tinta": "ink_sac",
    "rumput_laut": "kelp",
    "ametis": "amethyst_shard"
};

const KNOWN_ITEM_SOURCES = {
    raw_iron: {
        blocks: ["minecraft:iron_ore", "minecraft:deepslate_iron_ore", "minecraft:raw_iron_block"],
        itemKeywords: ["raw_iron", "iron_ore", "iron_ingot"],
        mineMode: "mining_iron",
        targetY: 16,
        reqPickTier: 2,
        toolClass: "pickaxe"
    },
    raw_gold: {
        blocks: ["minecraft:gold_ore", "minecraft:deepslate_gold_ore", "minecraft:nether_gold_ore", "minecraft:raw_gold_block"],
        itemKeywords: ["raw_gold", "gold_ore", "gold_nugget", "gold_ingot"],
        mineMode: "mining_gold",
        targetY: -16,
        reqPickTier: 3,
        toolClass: "pickaxe"
    },
    raw_copper: {
        blocks: ["minecraft:copper_ore", "minecraft:deepslate_copper_ore", "minecraft:raw_copper_block"],
        itemKeywords: ["raw_copper", "copper_ore", "copper_ingot"],
        mineMode: "mining_copper",
        targetY: 48,
        reqPickTier: 2,
        toolClass: "pickaxe"
    },
    diamond: {
        blocks: ["minecraft:diamond_ore", "minecraft:deepslate_diamond_ore"],
        itemKeywords: ["diamond"],
        mineMode: "mining_diamond",
        targetY: -54,
        reqPickTier: 3,
        toolClass: "pickaxe"
    },
    coal: {
        blocks: ["minecraft:coal_ore", "minecraft:deepslate_coal_ore"],
        itemKeywords: ["coal"],
        mineMode: "mining_coal",
        targetY: 48,
        reqPickTier: 1,
        toolClass: "pickaxe"
    },
    redstone: {
        blocks: ["minecraft:redstone_ore", "minecraft:deepslate_redstone_ore", "minecraft:lit_redstone_ore", "minecraft:lit_deepslate_redstone_ore"],
        itemKeywords: ["redstone"],
        mineMode: "mining_redstone",
        targetY: -50,
        reqPickTier: 3,
        toolClass: "pickaxe"
    },
    lapis: {
        blocks: ["minecraft:lapis_ore", "minecraft:deepslate_lapis_ore"],
        itemKeywords: ["lapis_lazuli", "lapis"],
        mineMode: "mining_lapis",
        targetY: -16,
        reqPickTier: 2,
        toolClass: "pickaxe"
    },
    emerald: {
        blocks: ["minecraft:emerald_ore", "minecraft:deepslate_emerald_ore"],
        itemKeywords: ["emerald"],
        mineMode: "mining_emerald",
        targetY: 64,
        reqPickTier: 3,
        toolClass: "pickaxe"
    },
    quartz: {
        blocks: ["minecraft:quartz_ore"],
        itemKeywords: ["quartz"],
        mineMode: null,
        targetY: 48,
        reqPickTier: 1,
        toolClass: "pickaxe"
    },
    ancient_debris: {
        blocks: ["minecraft:ancient_debris"],
        itemKeywords: ["ancient_debris", "netherite_scrap"],
        mineMode: null,
        targetY: 15,
        reqPickTier: 4,
        toolClass: "pickaxe"
    },
    obsidian: {
        blocks: ["minecraft:obsidian", "minecraft:crying_obsidian"],
        itemKeywords: ["obsidian"],
        mineMode: null,
        targetY: -50,
        reqPickTier: 4,
        toolClass: "pickaxe"
    },
    amethyst_shard: {
        blocks: ["minecraft:amethyst_cluster", "minecraft:large_amethyst_bud", "minecraft:amethyst_block"],
        itemKeywords: ["amethyst"],
        mineMode: null,
        targetY: 10,
        reqPickTier: 2,
        toolClass: "pickaxe"
    },
    glowstone: {
        blocks: ["minecraft:glowstone"],
        itemKeywords: ["glowstone_dust", "glowstone"],
        mineMode: null,
        targetY: null,
        reqPickTier: 0,
        toolClass: "pickaxe"
    },
    flint: {
        blocks: ["minecraft:gravel"],
        itemKeywords: ["flint", "gravel"],
        mineMode: null,
        targetY: null,
        reqPickTier: 0,
        toolClass: "shovel"
    },
    clay: {
        blocks: ["minecraft:clay"],
        itemKeywords: ["clay_ball", "clay"],
        mineMode: null,
        targetY: null,
        reqPickTier: 0,
        toolClass: "shovel"
    },
    sand: {
        blocks: ["minecraft:sand", "minecraft:red_sand"],
        itemKeywords: ["sand"],
        mineMode: null,
        targetY: null,
        reqPickTier: 0,
        toolClass: "shovel"
    },
    gravel: {
        blocks: ["minecraft:gravel"],
        itemKeywords: ["gravel", "flint"],
        mineMode: null,
        targetY: null,
        reqPickTier: 0,
        toolClass: "shovel"
    },
    stone: {
        blocks: ["minecraft:stone", "minecraft:deepslate", "minecraft:cobblestone"],
        itemKeywords: ["cobblestone", "cobbled_deepslate", "stone"],
        mineMode: "mining_stone",
        targetY: null,
        reqPickTier: 1,
        toolClass: "pickaxe"
    },
    log: {
        blocks: [...LOG_TYPES],
        itemKeywords: ["_log", "_stem"],
        mineMode: null,
        targetY: null,
        reqPickTier: 0,
        toolClass: "axe"
    },
    kelp: {
        blocks: ["minecraft:kelp"],
        itemKeywords: ["kelp"],
        mineMode: null,
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    },
    ender_pearl: {
        blocks: [],
        mobs: ["minecraft:enderman"],
        itemKeywords: ["ender_pearl"],
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    },
    blaze_rod: {
        blocks: [],
        mobs: ["minecraft:blaze"],
        itemKeywords: ["blaze_rod"],
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    },
    slime_ball: {
        blocks: [],
        mobs: ["minecraft:slime"],
        itemKeywords: ["slime_ball"],
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    },
    gunpowder: {
        blocks: [],
        mobs: ["minecraft:creeper", "minecraft:ghast", "minecraft:witch"],
        itemKeywords: ["gunpowder"],
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    },
    string: {
        blocks: ["minecraft:web"],
        mobs: ["minecraft:spider", "minecraft:cave_spider"],
        itemKeywords: ["string"],
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    },
    bone: {
        blocks: ["minecraft:bone_block"],
        mobs: ["minecraft:skeleton", "minecraft:stray", "minecraft:bogged"],
        itemKeywords: ["bone"],
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    },
    leather: {
        blocks: [],
        mobs: ["minecraft:cow", "minecraft:mooshroom", "minecraft:horse", "minecraft:hoglin"],
        itemKeywords: ["leather"],
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    },
    wool: {
        blocks: [],
        mobs: ["minecraft:sheep"],
        itemKeywords: ["wool"],
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    },
    ink_sac: {
        blocks: [],
        mobs: ["minecraft:squid", "minecraft:glow_squid"],
        itemKeywords: ["ink_sac", "glow_ink_sac"],
        targetY: null,
        reqPickTier: 0,
        toolClass: "sword"
    }
};

function toolListForClass(toolClass, reqPickTier = 0) {
    if (toolClass === "axe") {
        return ["netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "wooden_axe"];
    }
    if (toolClass === "shovel") {
        return ["netherite_shovel", "diamond_shovel", "iron_shovel", "stone_shovel", "wooden_shovel"];
    }
    if (toolClass === "sword") {
        return ["netherite_sword", "diamond_sword", "iron_sword", "stone_sword", "wooden_sword"];
    }
    if (reqPickTier >= 4) return ["netherite_pickaxe", "diamond_pickaxe"];
    if (reqPickTier >= 3) return ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe"];
    if (reqPickTier >= 2) return ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe", "stone_pickaxe"];
    return ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe", "stone_pickaxe", "wooden_pickaxe"];
}

export const DynamicItemFinder = {
    getAllRegisteredBlockIds() {
        if (Array.isArray(this._allRegisteredBlockIds) && this._allRegisteredBlockIds.length > 0) {
            return this._allRegisteredBlockIds;
        }
        const out = [];
        try {
            for (const bt of BlockTypes.getAll()) {
                if (bt?.id) out.push(bt.id);
            }
        } catch {}
        this._allRegisteredBlockIds = out;
        return out;
    },

    parseDynamicFindQuery(rawInput) {
        let raw = String(rawInput || "").trim();
        let targetQty = 0;
        const qtyMatch = raw.match(/[:\s]+(\d{1,4})$/);
        if (qtyMatch) {
            targetQty = Math.max(1, Math.min(2304, parseInt(qtyMatch[1], 10) || 0));
            raw = raw.slice(0, qtyMatch.index).trim();
        }
        const norm = raw.toLowerCase()
            .replace(/^minecraft:/, "")
            .replace(/[\s\-]+/g, "_")
            .replace(/[^a-z0-9_:]/g, "")
            .replace(/^_+|_+$/g, "");
        return { raw: raw || norm, norm, targetQty };
    },

    resolveDynamicItemSources(rawQuery) {
        const parsed = this.parseDynamicFindQuery(rawQuery);
        let key = ID_ALIAS_MAP[parsed.norm] || parsed.norm;
        if (key.includes(":")) key = key.split(":").pop();

        const known = KNOWN_ITEM_SOURCES[key];
        const blocks = new Set(known?.blocks || []);
        const mobs = new Set(known?.mobs || []);
        const itemKeywords = new Set(known?.itemKeywords || [key]);
        let mineMode = known?.mineMode || null;
        let targetY = known ? known.targetY : null;
        let reqPickTier = known?.reqPickTier ?? 0;
        let toolClass = known?.toolClass || "pickaxe";

        // Stem dasar untuk auto-discovery blok vanilla & addon (misal raw_mithril -> stem "mithril" -> cocok *:mithril_ore, *:deepslate_mithril_ore, *:raw_mithril_block!)
        const stem = key.replace(/^raw_/, "").replace(/_(ingot|ore|block|shard|dust|nugget|gem|crystal)$/, "");
        if (stem && stem.length >= 3) {
            itemKeywords.add(stem);
            const allBlocks = this.getAllRegisteredBlockIds();
            for (const bid of allBlocks) {
                const low = bid.toLowerCase();
                const shortId = low.includes(":") ? low.split(":").pop() : low;
                if (shortId === key || shortId === stem
                    || shortId === stem + "_ore"
                    || shortId === "deepslate_" + stem + "_ore"
                    || shortId === "nether_" + stem + "_ore"
                    || shortId === "raw_" + stem + "_block"
                    || (key.startsWith("raw_") && shortId.endsWith("_" + stem + "_ore"))) {
                    blocks.add(bid);
                }
            }
        }

        // Inferensi otomatis tool & kedalaman Y jika ini blok/ore dinamis (termasuk ore addon!)
        const blockArr = [...blocks];
        if (!known && blockArr.length > 0) {
            const hasOre = blockArr.some((b) => b.toLowerCase().includes("_ore") || b.toLowerCase().includes("raw_"));
            const hasWood = blockArr.some((b) => b.toLowerCase().includes("_log") || b.toLowerCase().includes("_stem") || b.toLowerCase().includes("_wood"));
            const hasSoil = blockArr.some((b) => /sand|gravel|clay|dirt|snow|mud/.test(b.toLowerCase()));
            if (hasOre) {
                toolClass = "pickaxe";
                reqPickTier = Math.max(reqPickTier, 2);
                if (targetY === null) targetY = 12;
            } else if (hasWood) {
                toolClass = "axe";
            } else if (hasSoil) {
                toolClass = "shovel";
            }
        }

        return {
            query: parsed.raw || key,
            key,
            stem: stem || key,
            targetQty: parsed.targetQty || 0,
            blocks: blockArr,
            mobs: [...mobs],
            itemKeywords: [...itemKeywords],
            mineMode,
            targetY,
            reqPickTier,
            toolClass
        };
    },

    countDynamicFindItems(spec) {
        if (!spec || !Array.isArray(spec.itemKeywords)) return 0;
        return this.countItems((id) => {
            const low = String(id || "").toLowerCase();
            return spec.itemKeywords.some((kw) => kw && low.includes(kw));
        });
    },

    startDynamicItemFind(rawQuery, player = null, durationSeconds = 360) {
        if (!this.isOnline()) return false;
        const spec = this.resolveDynamicItemSources(rawQuery);
        if (!spec || (!spec.blocks.length && !spec.mobs.length && !spec.key)) {
            this.notify("§e[Dynamic Finder] §fItem §c" + String(rawQuery || "?") + " §ftidak dikenali sumbernya.");
            return false;
        }
        const beforeCount = this.countDynamicFindItems(spec);
        this.dynamicFindSpec = {
            ...spec,
            startCount: beforeCount,
            goalCount: spec.targetQty > 0 ? beforeCount + spec.targetQty : 0,
            memoryTarget: null,
            memoryArrived: false,
            startedTick: Main.currentTick
        };
        this.mode = "find_item";
        this.targetPlayer = player || this.targetPlayer;
        this.playerCommandActive = !!player;
        this.playerCommandOwner = player?.name || this.playerCommandOwner || "";
        this.modeExpiresTick = Main.currentTick + Math.max(240, Math.min(900, Number(durationSeconds) || 360)) * TicksPerSecond;
        this.noBlockTicks = 0;
        this.deepMiningActive = false;
        this.surfaceShaftAnchor = null;

        const srcDesc = [];
        if (spec.blocks.length > 0) srcDesc.push(spec.blocks.length + " jenis blok (" + spec.blocks.slice(0, 3).map((b) => b.replace("minecraft:", "")).join(", ") + ")");
        if (spec.mobs.length > 0) srcDesc.push("mob (" + spec.mobs.slice(0, 2).map((m) => m.replace("minecraft:", "")).join(", ") + ")");
        const qtyLabel = spec.targetQty > 0 ? " target +" + spec.targetQty : "";
        const yLabel = typeof spec.targetY === "number" ? " | Y≈" + spec.targetY : "";
        this.notify("§b🔎 [Dynamic Finder] §5" + this.getBotName() + " §fmencari §e" + spec.query + qtyLabel + " §7[" + (srcDesc.join(" + ") || "drop bebas") + yLabel + "]");
        return true;
    },

    tickDynamicItemFind(dim, bLoc) {
        const spec = this.dynamicFindSpec;
        if (!spec) {
            this.setMode("free", this.targetPlayer, 0, "all", false, false);
            return true;
        }

        // 0. Cek apakah target jumlah sudah terpenuhi!
        if (spec.goalCount > 0) {
            const curCnt = this.countDynamicFindItems(spec);
            if (curCnt >= spec.goalCount) {
                const gained = curCnt - spec.startCount;
                this.notify("§a✅ [Dynamic Finder] §5" + this.getBotName() + " §fselesai mengumpulkan §e+" + gained + " " + spec.query + "§f!");
                this.dynamicFindSpec = null;
                if (this.planQueue && this.planQueue.length > 0) this.advancePlan(true);
                else this.setMode("free", this.targetPlayer, 0, "all", false, false);
                return true;
            }
        }

        // 1. LAYER 1: Cek apakah item sudah tergeletak (drop) dalam radius 24 blok!
        try {
            const drops = dim.getEntities({ type: "minecraft:item", location: bLoc, maxDistance: 24 });
            let nearestDrop = null;
            let bestD = Infinity;
            for (const ent of drops) {
                if (!ent?.isValid) continue;
                const stack = ent.getComponent("minecraft:item")?.itemStack;
                const tid = String(stack?.typeId || "").toLowerCase();
                if (!tid) continue;
                if (spec.itemKeywords.some((kw) => kw && tid.includes(kw))) {
                    const d = dist3(bLoc, ent.location);
                    if (d < bestD) { bestD = d; nearestDrop = ent; }
                }
            }
            if (nearestDrop) {
                this.lastActionLabel = "find_pickup:" + spec.key;
                this.bot.moveToLocation(nearestDrop.location, { speed: 1.0 });
                return true;
            }
        } catch {}

        // 2. LAYER 2: Cek Spatial World Memory apakah pernah menemukan spot ore/resource ini!
        if (!spec.memoryArrived && typeof this.findNearestMemory === "function") {
            if (!spec.memoryTarget) {
                const mem = this.findNearestMemory(dim?.id || "minecraft:overworld", bLoc, "mine", spec.stem, 200)
                    || this.findNearestMemory(dim?.id || "minecraft:overworld", bLoc, "resource", spec.stem, 200);
                if (mem && mem.dist >= 20 && mem.dist <= 180) {
                    spec.memoryTarget = mem;
                    this.notify("§d🧠 [Memori Spasial] §5" + this.getBotName() + " §fingat lokasi §e" + mem.l + " §fdi §aX:" + mem.x + " Y:" + mem.y + " Z:" + mem.z + " §7(" + mem.dist + "m) → langsung menuju ke sana!");
                } else {
                    spec.memoryArrived = true;
                }
            }
            if (spec.memoryTarget && !spec.memoryArrived) {
                const mt = spec.memoryTarget;
                const dMem = Math.hypot(bLoc.x - mt.x, bLoc.z - mt.z);
                if (dMem <= 10) {
                    spec.memoryArrived = true;
                } else {
                    this.lastActionLabel = "find_mem:" + spec.key + "(" + Math.round(dMem) + "m)";
                    if (!this.navigateSmart(dim, mt.x, mt.z, mt.y || bLoc.y, 1.0, false, (mt.y || bLoc.y) < bLoc.y - 3)) {
                        spec.memoryArrived = true;
                    }
                    return true;
                }
            }
        }

        // 3. LAYER 3A: Sumber berupa BLOK (ore natural, raw_*_block, obsidian, quartz, custom addon ore, dll.)
        if (spec.blocks.length > 0) {
            const curTier = this.getPickaxeTier();
            if (spec.toolClass === "pickaxe" && spec.reqPickTier > 0 && curTier < spec.reqPickTier) {
                if (curTier < 1) {
                    const okWood = this.workOnBlock(dim, (id) => LOG_TYPES.has(id), ["netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "wooden_axe"], 16, true, [...LOG_TYPES]);
                    if (!okWood) this.roamExplore(bLoc, false);
                    return true;
                }
                if (spec.reqPickTier >= 2 && curTier < 2) {
                    const stoneSet = new Set(ORE_TARGETS.mining_stone);
                    const okStone = this.workOnBlock(dim, (id) => stoneSet.has(id), toolListForClass("pickaxe", 1), 16, false, ORE_TARGETS.mining_stone);
                    if (!okStone && !this.digCleanEntryToStone(dim, bLoc)) this.roamExplore(bLoc, false);
                    return true;
                }
                if (spec.reqPickTier >= 3 && curTier < 3) {
                    const ironArr = ORE_TARGETS.mining_iron;
                    const ironSet = new Set(ironArr);
                    const okIron = this.workOnBlock(dim, (id) => ironSet.has(id), toolListForClass("pickaxe", 2), 16, false, ironArr);
                    if (!okIron && !this.tickDeepOreMining(dim, bLoc, "mining_iron")) this.roamExplore(bLoc, true, true);
                    return true;
                }
                if (spec.reqPickTier >= 4 && curTier < 4) {
                    if (Main.currentTick - (this.lastPrereqAnnounceTick || 0) > 400) {
                        this.lastPrereqAnnounceTick = Main.currentTick;
                        this.notify("§e[Dynamic Finder] §fButuh §bDiamond Pickaxe §funtuk menambang §e" + spec.query + "§f → cari Diamond dulu!");
                    }
                    const diaArr = ORE_TARGETS.mining_diamond;
                    const diaSet = new Set(diaArr);
                    const okDia = this.workOnBlock(dim, (id) => diaSet.has(id), toolListForClass("pickaxe", 3), 16, false, diaArr);
                    if (!okDia && !this.tickDeepOreMining(dim, bLoc, "mining_diamond")) this.roamExplore(bLoc, true, true);
                    return true;
                }
            }

            const targetSet = new Set(spec.blocks);
            const tools = toolListForClass(spec.toolClass, spec.reqPickTier);
            const onlyGround = spec.toolClass === "axe";
            const radius = this.isLowPowerMode?.() ? 10 : 18;
            this.lastActionLabel = "find_block:" + spec.key;
            const okBlock = this.workOnBlock(dim, (id) => targetSet.has(id), tools, radius, onlyGround, spec.blocks);
            if (okBlock) {
                this.recordSubsystemSuccess?.("dynamic_find");
                return true;
            }
            // VEIN DEPLETION: jika tadi datang dari memori tambang tapi tidak ketemu bloknya di sekitar situ -> tandai HABIS!
            if (spec.memoryTarget && spec.memoryArrived && !spec.memoryDepletedMarked && this.noBlockTicks >= 20) {
                spec.memoryDepletedMarked = true;
                this.markMemoryDepleted?.(dim?.id || "minecraft:overworld", spec.memoryTarget, spec.stem);
            }

            // Jika belum ketemu di dekat sini & item punya kedalaman Y (misal raw_iron, raw_gold, diamond, addon ore) -> turun menggali otomatis!
            if (typeof spec.targetY === "number") {
                const deepKey = spec.mineMode || (spec.targetY <= -30 ? "mining_diamond" : (spec.targetY <= 0 ? "mining_gold" : "mining_iron"));
                if (this.tickDeepOreMining(dim, bLoc, deepKey)) {
                    return true;
                }
            }
        }

        // 4. LAYER 3B: Sumber berupa MOB (misal ender_pearl -> enderman, blaze_rod -> blaze, slime_ball -> slime, dll.)
        if (spec.mobs.length > 0) {
            const mobSet = new Set(spec.mobs);
            let prey = null;
            let bestD = Infinity;
            try {
                for (const e of dim.getEntities({ location: bLoc, maxDistance: 44 })) {
                    if (!e?.isValid || e.id === this.bot.id || this.isEntityBlacklisted(e.id)) continue;
                    if (!mobSet.has(e.typeId)) continue;
                    if (Math.abs(e.location.y - bLoc.y) > 14) continue;
                    const d = dist3(bLoc, e.location);
                    if (d < bestD) { bestD = d; prey = e; }
                }
            } catch {}
            if (prey) {
                this.lastActionLabel = "find_mob:" + prey.typeId.replace("minecraft:", "") + "(" + Math.round(bestD) + "m)";
                this.selectBestItem(toolListForClass("sword"));
                try {
                    this.bot.lookAtEntity(prey);
                    if (bestD <= 3.6) {
                        if (Main.currentTick - this.lastCombatTick >= 10) {
                            this.lastCombatTick = Main.currentTick;
                            this.bot.attackEntity(prey);
                        }
                    } else if (Main.currentTick - this.lastHuntNavTick >= 12) {
                        this.lastHuntNavTick = Main.currentTick;
                        this.navigateSmart(dim, prey.location.x, prey.location.z, prey.location.y, 1.0, false);
                    }
                } catch {}
                return true;
            }
        }

        // 5. Fallback jelajah cari area baru
        const preferCave = typeof spec.targetY === "number" && spec.targetY <= 32;
        this.roamExplore(bLoc, preferCave, preferCave);
        return true;
    }
};
