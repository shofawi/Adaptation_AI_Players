import { BlockVolume, EnchantmentTypes, EquipmentSlot, ItemStack, system, TicksPerSecond, world } from "@minecraft/server";
import EnemyData from "Data/EnemyData";
import {
    FOOD_KEYWORDS,
    LOG_TYPES,
    JUNK_ITEMS,
    BULK_CAP_ITEMS,
    dist3
} from "LLM/bot/BotConstants";

export const InventoryAndCrafting = {
    getInventorySummary() {
        if (!this.isOnline()) return "offline";
        try {
            const container = this.bot.getComponent("minecraft:inventory")?.container;
            if (!container) return "kosong";
            const counts = new Map();
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (!it) continue;
                const k = it.typeId.replace("minecraft:", "");
                counts.set(k, (counts.get(k) || 0) + it.amount);
            }
            if (counts.size === 0) return "kosong";
            return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => k + " x" + v).join(", ");
        } catch {
            return "tidak diketahui";
        }
    },

    // Pilih slot hotbar (0..8) yang BERBEDA dari selectedSlotIndex saat ini agar Bedrock SimulatedPlayer 100% mengirim paket visual senjata baru ke client!
    pickFreshHotbarSlot(container, preferredFallback = 0) {
        if (!container) return preferredFallback;
        const cur = this.bot?.selectedSlotIndex ?? 0;
        // 1. Cari slot hotbar kosong yang berbeda dari slot sekarang
        for (let i = 0; i < 9; i++) {
            if (i !== cur && !container.getItem(i)) return i;
        }
        // 2. Jika hanya slot sekarang yang kosong
        if (!container.getItem(cur)) return cur;
        // 3. Jika hotbar penuh -> pilih 0 atau 1 yang berbeda dari cur agar selectedSlotIndex benar-benar berubah tick ini!
        return cur === preferredFallback ? ((preferredFallback + 1) % 2) : preferredFallback;
    },

    // Paksa sinkronisasi visual senjata di tangan (0% bobbing & 100% terlihat di client Bedrock!)
    refreshHeldSlotVisual(slot, item = null) {
        if (!this.isOnline() || typeof slot !== "number" || slot < 0 || slot > 8) return;
        try {
            const wasSame = this.bot.selectedSlotIndex === slot;
            if (!wasSame) {
                this.bot.selectedSlotIndex = slot;
            }
            // Sinkronkan Mainhand secara langsung agar client pasti menerima paket perubahan item!
            if (item) {
                try {
                    const eq = this.bot.getComponent("minecraft:equippable");
                    if (eq) eq.setEquipment(EquipmentSlot.Mainhand, item);
                } catch {}
            }
            // Jika kebetulan terpaksa menimpa slot yang sama & bukan sedang tarik busur/trident -> geser 1 tick lalu balik untuk paksa diff packet!
            if (wasSame && !this.rangedDrawing && !this.aquaticChargingTrident && !this.eatingFoodId) {
                const alt = (slot + 1) % 9;
                this.bot.selectedSlotIndex = alt;
                system.runTimeout(() => {
                    try {
                        if (this.isOnline() && this.bot.selectedSlotIndex === alt) {
                            this.bot.selectedSlotIndex = slot;
                        }
                    } catch {}
                }, 1);
            }
        } catch {}
    },

    selectBestItem(keywords) {
        if (!this.isOnline()) return -1;
        const container = this.bot.getComponent("minecraft:inventory")?.container;
        if (!container) return -1;
        for (const kw of keywords) {
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && it.typeId.toLowerCase().includes(kw)) {
                    if (i < 9) {
                        if (this.bot.selectedSlotIndex !== i) this.bot.selectedSlotIndex = i;
                        return i;
                    }
                    const dst = this.pickFreshHotbarSlot(container, 0);
                    const oldDst = container.getItem(dst);
                    container.setItem(dst, it);
                    container.setItem(i, oldDst);
                    this.refreshHeldSlotVisual(dst, it);
                    return dst;
                }
            }
        }
        return -1;
    },

    getPickaxeTier() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return 0;
        let best = 0;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            const id = it.typeId;
            if (id === "minecraft:netherite_pickaxe") best = Math.max(best, 5);
            else if (id === "minecraft:diamond_pickaxe") best = Math.max(best, 4);
            else if (id === "minecraft:iron_pickaxe") best = Math.max(best, 3);
            else if (id === "minecraft:stone_pickaxe") best = Math.max(best, 2);
            else if (id === "minecraft:wooden_pickaxe" || id === "minecraft:golden_pickaxe") best = Math.max(best, 1);
        }
        return best;
    },

    getSwordTier() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return 0;
        let best = 0;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            const id = it.typeId;
            if (id === "minecraft:netherite_sword") best = Math.max(best, 5);
            else if (id === "minecraft:diamond_sword") best = Math.max(best, 4);
            else if (id === "minecraft:iron_sword") best = Math.max(best, 3);
            else if (id === "minecraft:stone_sword") best = Math.max(best, 2);
            else if (id === "minecraft:wooden_sword" || id === "minecraft:golden_sword") best = Math.max(best, 1);
        }
        return best;
    },

    getAxeTier() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return 0;
        let best = 0;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            const id = it.typeId;
            if (id === "minecraft:netherite_axe") best = Math.max(best, 5);
            else if (id === "minecraft:diamond_axe") best = Math.max(best, 4);
            else if (id === "minecraft:iron_axe") best = Math.max(best, 3);
            else if (id === "minecraft:stone_axe") best = Math.max(best, 2);
            else if (id === "minecraft:wooden_axe" || id === "minecraft:golden_axe") best = Math.max(best, 1);
        }
        return best;
    },

    countItems(predicate) {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return 0;
        let total = 0;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && predicate(it.typeId)) total += it.amount;
        }
        return total;
    },

    consumeItems(predicate, amountNeeded) {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return false;
        if (this.countItems(predicate) < amountNeeded) return false;
        let remaining = amountNeeded;
        for (let i = 0; i < container.size && remaining > 0; i++) {
            const it = container.getItem(i);
            if (!it || !predicate(it.typeId)) continue;
            if (it.amount > remaining) {
                it.amount -= remaining;
                container.setItem(i, it);
                remaining = 0;
            } else {
                remaining -= it.amount;
                container.setItem(i, undefined);
            }
        }
        return remaining === 0;
    },

    giveItem(typeId, amount = 1) {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return false;
        try {
            container.addItem(new ItemStack(typeId, amount));
            return true;
        } catch {
            return false;
        }
    },

    ensureSticks(needed = 2) {
        const isStick = (id) => id === "minecraft:stick";
        const isPlank = (id) => id.endsWith("_planks");
        const isLog = (id) => LOG_TYPES.has(id);

        if (this.countItems(isStick) >= needed) return true;
        if (this.countItems(isPlank) < 2 && this.countItems(isLog) >= 1) {
            if (this.consumeItems(isLog, 1)) this.giveItem("minecraft:oak_planks", 4);
        }
        while (this.countItems(isStick) < needed && this.countItems(isPlank) >= 2) {
            if (this.consumeItems(isPlank, 2)) this.giveItem("minecraft:stick", 4);
            else break;
        }
        return this.countItems(isStick) >= needed;
    },

    ensurePlanks(needed = 3) {
        const isPlank = (id) => id.endsWith("_planks");
        const isLog = (id) => LOG_TYPES.has(id);
        while (this.countItems(isPlank) < needed && this.countItems(isLog) >= 1) {
            if (this.consumeItems(isLog, 1)) this.giveItem("minecraft:oak_planks", 4);
            else break;
        }
        return this.countItems(isPlank) >= needed;
    },

    // Otomatis pecah Block -> 9 Item (diamond_block -> 9 diamond, iron_block -> 9 iron_ingot, hay_block -> 9 wheat, dll.),
    // gabung 9 Nugget -> 1 Ingot, atau lebur raw_iron/raw_gold (+ raw_iron_block) jika punya bahan bakar!
    ensureMaterial(targetId, needed = 1) {
        const isTarget = (id) => id === targetId;
        if (this.countItems(isTarget) >= needed) return true;

        const UNCOMPACT_MAP = {
            "minecraft:diamond": "minecraft:diamond_block",
            "minecraft:iron_ingot": "minecraft:iron_block",
            "minecraft:gold_ingot": "minecraft:gold_block",
            "minecraft:copper_ingot": "minecraft:copper_block",
            "minecraft:emerald": "minecraft:emerald_block",
            "minecraft:coal": "minecraft:coal_block",
            "minecraft:redstone": "minecraft:redstone_block",
            "minecraft:lapis_lazuli": "minecraft:lapis_block",
            "minecraft:netherite_ingot": "minecraft:netherite_block",
            "minecraft:wheat": "minecraft:hay_block",
            "minecraft:raw_iron": "minecraft:raw_iron_block",
            "minecraft:raw_gold": "minecraft:raw_gold_block",
            "minecraft:raw_copper": "minecraft:raw_copper_block",
            "minecraft:slime_ball": "minecraft:slime_block"
        };

        const blkId = UNCOMPACT_MAP[targetId];
        if (blkId) {
            while (this.countItems(isTarget) < needed && this.countItems((id) => id === blkId) >= 1) {
                if (this.consumeItems((id) => id === blkId, 1)) {
                    this.giveItem(targetId, 9);
                    console.warn("[RealBotManager] Uncompacted: " + blkId.replace("minecraft:", "") + " -> 9 " + targetId.replace("minecraft:", ""));
                } else break;
            }
        }
        if (this.countItems(isTarget) >= needed) return true;

        // Gabung 9 nugget -> 1 ingot
        const NUGGET_MAP = {
            "minecraft:iron_ingot": "minecraft:iron_nugget",
            "minecraft:gold_ingot": "minecraft:gold_nugget"
        };
        const nugId = NUGGET_MAP[targetId];
        if (nugId) {
            while (this.countItems(isTarget) < needed && this.countItems((id) => id === nugId) >= 9) {
                if (this.consumeItems((id) => id === nugId, 9)) {
                    this.giveItem(targetId, 1);
                } else break;
            }
        }
        if (this.countItems(isTarget) >= needed) return true;

        // Jika butuh iron_ingot / gold_ingot / copper_ingot dan punya raw ore (+ raw_*_block) + fuel -> lebur otomatis!
        const RAW_SMELT_MAP = {
            "minecraft:iron_ingot": "minecraft:raw_iron",
            "minecraft:gold_ingot": "minecraft:raw_gold",
            "minecraft:copper_ingot": "minecraft:raw_copper"
        };
        const rawId = RAW_SMELT_MAP[targetId];
        if (rawId) {
            const deficit = needed - this.countItems(isTarget);
            this.ensureMaterial(rawId, deficit);
            const isCoal = (id) => id === "minecraft:coal" || id === "minecraft:charcoal";
            if (this.countItems(isCoal) < 1) this.ensureMaterial("minecraft:coal", 1);
            while (this.countItems(isTarget) < needed && this.countItems((id) => id === rawId) >= 1 && this.countItems(isCoal) >= 1) {
                const batch = Math.min(8, this.countItems((id) => id === rawId));
                if (this.consumeItems(isCoal, 1) && this.consumeItems((id) => id === rawId, batch)) {
                    this.giveItem(targetId, batch);
                } else break;
            }
        }
        return this.countItems(isTarget) >= needed;
    },

    tryAutoCraft() {
        if (!this.isOnline()) return false;
        if (Main.currentTick - this.lastCraftTick < 40) return false;
        this.lastCraftTick = Main.currentTick;

        const isPlank = (id) => id.endsWith("_planks");
        const isStoneMat = (id) => id === "minecraft:cobblestone" || id === "minecraft:cobbled_deepslate" || id === "minecraft:blackstone";
        const isIron = (id) => id === "minecraft:iron_ingot";
        const isRawIron = (id) => id === "minecraft:raw_iron";
        const isCoal = (id) => id === "minecraft:coal" || id === "minecraft:charcoal";
        const isDiamond = (id) => id === "minecraft:diamond";

        // Auto-pecah block bahan jika diperlukan untuk upgrade alat/armor (misal player kasih diamond_block / iron_block / coal_block!)
        if (this.getPickaxeTier() < 4 && this.countItems((id) => id === "minecraft:diamond_block") >= 1) {
            this.ensureMaterial("minecraft:diamond", 3);
        }
        if (this.getPickaxeTier() < 3 && (this.countItems((id) => id === "minecraft:iron_block") >= 1 || this.countItems((id) => id === "minecraft:raw_iron_block") >= 1)) {
            this.ensureMaterial("minecraft:iron_ingot", 3);
        }
        if (this.countItems(isCoal) < 1 && this.countItems((id) => id === "minecraft:coal_block") >= 1) {
            this.ensureMaterial("minecraft:coal", 1);
        }

        // Auto-Furnace otomatis saat berada dekat furnace (<= 6 blok) dan membawa ore/daging mentah + bahan bakar!
        try {
            const dim = this.bot.dimension || overworld;
            const nearFurn = this.findNearestFurnace(dim, this.bot.location, 6);
            if (nearFurn) {
                const smelted = this.runSmeltAtFurnace(dim, { x: nearFurn.x + 0.5, y: nearFurn.y + 0.5, z: nearFurn.z + 0.5 }, "all");
                if (smelted > 0) return true;
            }
        } catch {}

        let crafted = null;

        // 0. Auto-smelt raw_iron -> iron_ingot jika punya coal/charcoal (1 coal -> hingga 8 ingot)
        if (this.countItems(isRawIron) >= 3 && this.countItems(isCoal) >= 1) {
            const batch = Math.min(8, this.countItems(isRawIron));
            if (this.consumeItems(isCoal, 1) && this.consumeItems(isRawIron, batch)) {
                this.giveItem("minecraft:iron_ingot", batch);
                crafted = batch + " Iron Ingot (smelt)";
            }
        }

        // 1. Upgrade Pickaxe: Diamond -> Iron -> Stone -> Wooden
        const pickTier = this.getPickaxeTier();
        if (!crafted && pickTier < 4 && this.countItems(isDiamond) >= 3 && this.ensureSticks(2)) {
            if (this.consumeItems(isDiamond, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:diamond_pickaxe", 1);
                crafted = "Diamond Pickaxe";
            }
        }
        if (!crafted && pickTier < 3 && this.countItems(isIron) >= 3 && this.ensureSticks(2)) {
            if (this.consumeItems(isIron, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:iron_pickaxe", 1);
                crafted = "Iron Pickaxe";
            }
        }
        if (!crafted && pickTier < 2 && this.countItems(isStoneMat) >= 3 && this.ensureSticks(2)) {
            if (this.consumeItems(isStoneMat, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:stone_pickaxe", 1);
                crafted = "Stone Pickaxe";
            }
        }
        if (!crafted && pickTier < 1 && this.ensurePlanks(5) && this.ensureSticks(2)) {
            if (this.consumeItems(isPlank, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:wooden_pickaxe", 1);
                crafted = "Wooden Pickaxe";
            }
        }
        // 1b. Pickaxe cadangan otomatis saat tambang bawah tanah (Y < 40) agar tidak kehabisan alat di Y:-54!
        if (!crafted && (this.deepMiningActive || this.bot.location.y < 40)) {
            const pickCount = this.countItems((id) => id.endsWith("_pickaxe"));
            if (pickCount < 2) {
                if (this.countItems(isIron) >= 6 && this.ensureSticks(2)) {
                    if (this.consumeItems(isIron, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                        this.giveItem("minecraft:iron_pickaxe", 1);
                        crafted = "Iron Pickaxe (cadangan)";
                    }
                } else if (pickTier <= 2 && this.countItems(isStoneMat) >= 12 && this.ensureSticks(2)) {
                    if (this.consumeItems(isStoneMat, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                        this.giveItem("minecraft:stone_pickaxe", 1);
                        crafted = "Stone Pickaxe (cadangan)";
                    }
                }
            }
        }

        // 2. Upgrade Sword: Diamond -> Iron -> Stone -> Wooden (jika sudah punya pickaxe)
        const swordTier = this.getSwordTier();
        if (!crafted && swordTier < 4 && pickTier >= 4 && this.countItems(isDiamond) >= 2 && this.ensureSticks(1)) {
            if (this.consumeItems(isDiamond, 2) && this.consumeItems((id) => id === "minecraft:stick", 1)) {
                this.giveItem("minecraft:diamond_sword", 1);
                crafted = "Diamond Sword";
            }
        }
        if (!crafted && swordTier < 3 && this.countItems(isIron) >= 2 && this.ensureSticks(1)) {
            if (this.consumeItems(isIron, 2) && this.consumeItems((id) => id === "minecraft:stick", 1)) {
                this.giveItem("minecraft:iron_sword", 1);
                crafted = "Iron Sword";
            }
        }
        if (!crafted && swordTier < 2 && this.countItems(isStoneMat) >= 2 && this.ensureSticks(1)) {
            if (this.consumeItems(isStoneMat, 2) && this.consumeItems((id) => id === "minecraft:stick", 1)) {
                this.giveItem("minecraft:stone_sword", 1);
                crafted = "Stone Sword";
            }
        }
        if (!crafted && swordTier < 1 && pickTier >= 1 && this.ensurePlanks(4) && this.ensureSticks(1)) {
            if (this.consumeItems(isPlank, 2) && this.consumeItems((id) => id === "minecraft:stick", 1)) {
                this.giveItem("minecraft:wooden_sword", 1);
                crafted = "Wooden Sword";
            }
        }

        // 3. Upgrade Axe: Diamond -> Iron -> Stone -> Wooden
        const axeTier = this.getAxeTier();
        if (!crafted && axeTier < 4 && pickTier >= 4 && swordTier >= 4 && this.countItems(isDiamond) >= 3 && this.ensureSticks(2)) {
            if (this.consumeItems(isDiamond, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:diamond_axe", 1);
                crafted = "Diamond Axe";
            }
        }
        if (!crafted && axeTier < 3 && this.countItems(isIron) >= 3 && this.ensureSticks(2)) {
            if (this.consumeItems(isIron, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:iron_axe", 1);
                crafted = "Iron Axe";
            }
        }
        if (!crafted && axeTier < 2 && this.countItems(isStoneMat) >= 3 && this.ensureSticks(2)) {
            if (this.consumeItems(isStoneMat, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:stone_axe", 1);
                crafted = "Stone Axe";
            }
        }
        if (!crafted && axeTier < 1 && pickTier >= 1 && this.ensurePlanks(5) && this.ensureSticks(2)) {
            if (this.consumeItems(isPlank, 3) && this.consumeItems((id) => id === "minecraft:stick", 2)) {
                this.giveItem("minecraft:wooden_axe", 1);
                crafted = "Wooden Axe";
            }
        }

        // 3b. Auto-craft Torch (4 obor dari 1 coal + 1 stick) jika stok obor < 16 agar selalu siap saat masuk gua
        if (!crafted && this.countItems((id) => id === "minecraft:torch") < 16 && this.countItems(isCoal) >= 1 && this.ensureSticks(1)) {
            if (this.consumeItems(isCoal, 1) && this.consumeItems((id) => id === "minecraft:stick", 1)) {
                this.giveItem("minecraft:torch", 4);
                crafted = "4 Torch";
            }
        }

        // 3c. Auto-craft Shield (6 planks + 1 iron_ingot) jika belum punya tameng
        const equippable = this.bot.getComponent("minecraft:equippable");
        const hasShield = this.countItems((id) => id === "minecraft:shield") > 0
            || equippable?.getEquipment(EquipmentSlot.Offhand)?.typeId === "minecraft:shield";
        if (!crafted && !hasShield && this.countItems(isIron) >= 1 && this.ensurePlanks(6)) {
            if (this.consumeItems(isIron, 1) && this.consumeItems(isPlank, 6)) {
                this.giveItem("minecraft:shield", 1);
                crafted = "Shield (Tameng)";
            }
        }
        // 3d. Auto-craft Bow (3 stick + 3 string) jika belum punya busur & sudah punya string + panah/alat dasar
        const hasBow = this.countItems((id) => id === "minecraft:bow" || id === "minecraft:crossbow") > 0;
        if (!crafted && !hasBow && pickTier >= 2 && swordTier >= 2 && this.countItems((id) => id === "minecraft:string") >= 3 && this.ensureSticks(3)) {
            if (this.consumeItems((id) => id === "minecraft:string", 3) && this.consumeItems((id) => id === "minecraft:stick", 3)) {
                this.giveItem("minecraft:bow", 1);
                crafted = "Bow (Busur)";
            }
        }

        // 4. Auto-masak raw_gold & daging/ikan mentah jika punya coal/charcoal
        const isRawGold = (id) => id === "minecraft:raw_gold";
        if (!crafted && this.countItems(isRawGold) >= 3 && this.countItems(isCoal) >= 1) {
            const batch = Math.min(8, this.countItems(isRawGold));
            if (this.consumeItems(isCoal, 1) && this.consumeItems(isRawGold, batch)) {
                this.giveItem("minecraft:gold_ingot", batch);
                crafted = batch + " Gold Ingot (smelt)";
            }
        }
        const rawMeats = [
            ["minecraft:beef", "minecraft:cooked_beef", "Steak"],
            ["minecraft:porkchop", "minecraft:cooked_porkchop", "Cooked Porkchop"],
            ["minecraft:mutton", "minecraft:cooked_mutton", "Cooked Mutton"],
            ["minecraft:chicken", "minecraft:cooked_chicken", "Cooked Chicken"],
            ["minecraft:cod", "minecraft:cooked_cod", "Cooked Cod"],
            ["minecraft:salmon", "minecraft:cooked_salmon", "Cooked Salmon"]
        ];
        if (!crafted && this.countItems(isCoal) >= 1) {
            for (const [rawId, cookedId, label] of rawMeats) {
                const cnt = this.countItems((id) => id === rawId);
                if (cnt >= 1) {
                    const batch = Math.min(8, cnt);
                    if (this.consumeItems(isCoal, 1) && this.consumeItems((id) => id === rawId, batch)) {
                        this.giveItem(cookedId, batch);
                        crafted = batch + " " + label + " (masak)";
                        break;
                    }
                }
            }
        }

        // 5. Auto-craft Diamond Armor (prioritas jika punya banyak diamond) & Iron Armor
        if (!crafted && equippable && this.countItems(isDiamond) >= 4) {
            const dRecipes = [
                [EquipmentSlot.Chest, "minecraft:diamond_chestplate", 8, "Diamond Chestplate"],
                [EquipmentSlot.Legs, "minecraft:diamond_leggings", 7, "Diamond Leggings"],
                [EquipmentSlot.Head, "minecraft:diamond_helmet", 5, "Diamond Helmet"],
                [EquipmentSlot.Feet, "minecraft:diamond_boots", 4, "Diamond Boots"]
            ];
            for (const [eqSlot, armorId, cost, label] of dRecipes) {
                const curRank = this.getArmorRank(equippable.getEquipment(eqSlot)?.typeId);
                if (curRank < 5 && this.countItems(isDiamond) >= cost) {
                    if (this.consumeItems(isDiamond, cost)) {
                        this.giveItem(armorId, 1);
                        crafted = label;
                        break;
                    }
                }
            }
        }
        // Craft Iron Armor segera begitu punya iron cukup (sisakan 3 iron jika belum punya Iron Pickaxe)
        if (!crafted && equippable) {
            const reserveIron = this.getPickaxeTier() < 3 ? 3 : 0;
            const armorRecipes = [
                [EquipmentSlot.Chest, "minecraft:iron_chestplate", 8, "Iron Chestplate"],
                [EquipmentSlot.Legs, "minecraft:iron_leggings", 7, "Iron Leggings"],
                [EquipmentSlot.Head, "minecraft:iron_helmet", 5, "Iron Helmet"],
                [EquipmentSlot.Feet, "minecraft:iron_boots", 4, "Iron Boots"]
            ];
            for (const [eqSlot, armorId, cost, label] of armorRecipes) {
                const curRank = this.getArmorRank(equippable.getEquipment(eqSlot)?.typeId);
                if (curRank < 4 && this.countItems(isIron) >= cost + reserveIron) {
                    if (this.consumeItems(isIron, cost)) {
                        this.giveItem(armorId, 1);
                        crafted = label;
                        break;
                    }
                }
            }
        }

        if (crafted) {
            this.notify("§6[Craft] §5" + this.getBotName() + " §fmembuat §e" + crafted + "§f!");
            console.warn("[RealBotManager] Crafted: " + crafted);
            this.recordEvent("craft " + crafted);
            this.lastArmorTick = 0;
            this.lastOffhandTick = 0;
            this.tryAutoEquipArmor();
            // Jika baru upgrade alat/armor -> bersihkan alat tier lebih rendah agar tas selalu rapi!
            if (/(Pickaxe|Sword|Axe|Chestplate|Leggings|Helmet|Boots)/.test(crafted) && !crafted.includes("cadangan")) {
                this.declutterInventory(false);
            }
            this.saveInventorySnapshot();
            return true;
        }
        return false;
    },

    // Crafting berdasarkan perintah langsung player (misal: "diamond_armor", "iron_armor", "shield", "diamond_sword", "torch", "flint_and_steel", dll.)
    craftItemByOrder(itemQuery, player = null) {
        if (!this.isOnline()) return false;
        const q = String(itemQuery || "").toLowerCase().trim().replace(/[\s-]+/g, "_");
        if (!q || q === "all") {
            const ok = this.tryAutoCraft();
            if (!ok) this.notify("§e[Craft] §5" + this.getBotName() + " §fbelum punya bahan cukup untuk craft otomatis.");
            return ok;
        }

        const isPlank = (id) => id.endsWith("_planks");
        const isStick = (id) => id === "minecraft:stick";
        const isStone = (id) => id === "minecraft:cobblestone" || id === "minecraft:cobbled_deepslate" || id === "minecraft:blackstone";
        const isIron = (id) => id === "minecraft:iron_ingot";
        const isGold = (id) => id === "minecraft:gold_ingot";
        const isDiamond = (id) => id === "minecraft:diamond";
        const isLeather = (id) => id === "minecraft:leather";
        const isCoal = (id) => id === "minecraft:coal" || id === "minecraft:charcoal";
        const isWool = (id) => id.endsWith("_wool");

        const matSpec = (key) => {
            if (key.includes("diamond") || key.includes("berlian")) return { name: "Diamond", prefix: "diamond", itemId: "minecraft:diamond", pred: isDiamond };
            if (key.includes("iron") || key.includes("besi")) return { name: "Iron", prefix: "iron", itemId: "minecraft:iron_ingot", pred: isIron };
            if (key.includes("gold") || key.includes("emas")) return { name: "Golden", prefix: "golden", itemId: "minecraft:gold_ingot", pred: isGold };
            if (key.includes("leather") || key.includes("kulit")) return { name: "Leather", prefix: "leather", itemId: "minecraft:leather", pred: isLeather };
            if (key.includes("stone") || key.includes("batu")) return { name: "Stone", prefix: "stone", itemId: "minecraft:cobblestone", pred: isStone };
            if (key.includes("wood") || key.includes("kayu")) return { name: "Wooden", prefix: "wooden", itemId: "minecraft:oak_planks", pred: isPlank };
            return null;
        };

        // 1. FULLSET ARMOR (misal: diamond_armor / fullset_diamond / armor_besi / armor_gold)
        if ((q.includes("armor") || q.includes("fullset") || q.includes("full_set") || q.includes("zireh") || q.includes("baju_besi"))
            && !q.includes("helmet") && !q.includes("helm") && !q.includes("chestplate") && !q.includes("baju")
            && !q.includes("leggings") && !q.includes("celana") && !q.includes("boots") && !q.includes("sepatu")) {
            // Auto-pecah block bahan dulu jika player kasih diamond_block / iron_block / gold_block!
            const explicitMat = matSpec(q);
            if (explicitMat?.itemId) this.ensureMaterial(explicitMat.itemId, 24);
            else {
                if (this.countItems((id) => id === "minecraft:diamond_block") > 0) this.ensureMaterial("minecraft:diamond", 24);
                else if (this.countItems((id) => id === "minecraft:iron_block") > 0) this.ensureMaterial("minecraft:iron_ingot", 24);
                else if (this.countItems((id) => id === "minecraft:gold_block") > 0) this.ensureMaterial("minecraft:gold_ingot", 24);
            }
            const mat = explicitMat || (this.countItems(isDiamond) >= 4 ? matSpec("diamond")
                : (this.countItems(isIron) >= 4 ? matSpec("iron")
                    : (this.countItems(isGold) >= 4 ? matSpec("gold") : matSpec("leather"))));
            if (!mat || (mat.prefix !== "diamond" && mat.prefix !== "iron" && mat.prefix !== "golden" && mat.prefix !== "leather")) {
                this.notify("§e[Craft] Bahan armor harus diamond, iron, gold, atau leather.");
                return false;
            }
            const pieces = [
                ["chestplate", 8, mat.name + " Chestplate"],
                ["leggings", 7, mat.name + " Leggings"],
                ["helmet", 5, mat.name + " Helmet"],
                ["boots", 4, mat.name + " Boots"]
            ];
            const equippable = this.bot.getComponent("minecraft:equippable");
            const slotMap = { helmet: EquipmentSlot.Head, chestplate: EquipmentSlot.Chest, leggings: EquipmentSlot.Legs, boots: EquipmentSlot.Feet };
            const made = [];
            const missing = [];
            for (const [piece, cost, label] of pieces) {
                const itemId = "minecraft:" + mat.prefix + "_" + piece;
                const alreadyWearing = equippable?.getEquipment(slotMap[piece])?.typeId === itemId;
                const alreadyInBag = this.countItems((id) => id === itemId) > 0;
                if (alreadyWearing || alreadyInBag) continue;
                if (this.countItems(mat.pred) >= cost) {
                    if (this.consumeItems(mat.pred, cost)) {
                        this.giveItem(itemId, 1);
                        made.push(label);
                    }
                } else {
                    missing.push(piece + " (butuh " + cost + ")");
                }
            }
            this.lastArmorTick = 0;
            this.tryAutoEquipArmor();
            if (made.length > 0) {
                const rem = missing.length > 0 ? " §7| Kurang bahan untuk: " + missing.join(", ") : " §a(Fullset lengkap & dipakai!)";
                this.notify("§6[Craft] §5" + this.getBotName() + " §fmembuat §e" + made.join(", ") + "§f!" + rem);
                console.warn("[RealBotManager] Ordered craft fullset: " + made.join(", "));
                return true;
            }
            const have = this.countItems(mat.pred);
            this.notify("§e[Craft] §5" + this.getBotName() + " §fbutuh " + mat.name + " (sekarang punya " + have + ", fullset butuh 24) atau armor sudah lengkap!");
            return false;
        }

        // Helper craft resep tunggal
        const doSingle = (label, itemId, qty, reqs) => {
            // Siapkan bahan dasar dulu: pecah *_block -> 9 item, gabung nugget, smelt raw ore, buat planks & stick!
            const KIND_TO_ID = {
                diamond: "minecraft:diamond",
                iron: "minecraft:iron_ingot",
                iron_ingot: "minecraft:iron_ingot",
                golden: "minecraft:gold_ingot",
                gold_ingot: "minecraft:gold_ingot",
                coal: "minecraft:coal",
                "coal/charcoal": "minecraft:coal",
                wheat: "minecraft:wheat"
            };
            for (const [pred, need, kind] of reqs) {
                const k = String(kind || "").toLowerCase().replace(/\s+/g, "_");
                if (k === "plank") this.ensurePlanks(need);
                else if (k === "stick") this.ensureSticks(need);
                else if (KIND_TO_ID[k]) this.ensureMaterial(KIND_TO_ID[k], need);
            }
            for (const [pred, need, kind] of reqs) {
                if (this.countItems(pred) < need) {
                    this.notify("§e[Craft] Bahan kurang untuk §e" + label + "§f (butuh " + need + " " + kind + ", punya " + this.countItems(pred) + ").");
                    return false;
                }
            }
            for (const [pred, need] of reqs) {
                if (!this.consumeItems(pred, need)) return false;
            }
            this.giveItem(itemId, qty);
            this.notify("§6[Craft] §5" + this.getBotName() + " §fmembuat §e" + (qty > 1 ? qty + "x " : "") + label + "§f!");
            console.warn("[RealBotManager] Ordered craft: " + label);
            this.lastArmorTick = 0;
            this.lastOffhandTick = 0;
            this.tryAutoEquipArmor();
            this.tryAutoEquipOffhand();
            return true;
        };

        // 2. Single Armor Piece
        const m = matSpec(q);
        if (m && (m.prefix === "diamond" || m.prefix === "iron" || m.prefix === "golden" || m.prefix === "leather")) {
            if (q.includes("helmet") || q.includes("helm")) return doSingle(m.name + " Helmet", "minecraft:" + m.prefix + "_helmet", 1, [[m.pred, 5, m.name]]);
            if (q.includes("chestplate") || q.includes("baju")) return doSingle(m.name + " Chestplate", "minecraft:" + m.prefix + "_chestplate", 1, [[m.pred, 8, m.name]]);
            if (q.includes("legging") || q.includes("celana")) return doSingle(m.name + " Leggings", "minecraft:" + m.prefix + "_leggings", 1, [[m.pred, 7, m.name]]);
            if (q.includes("boot") || q.includes("sepatu")) return doSingle(m.name + " Boots", "minecraft:" + m.prefix + "_boots", 1, [[m.pred, 4, m.name]]);
        }

        // 3. Tools & Weapons
        if (m && (q.includes("pickaxe") || q.includes("beliung") || q.includes("cangkul_batu"))) {
            return doSingle(m.name + " Pickaxe", "minecraft:" + m.prefix + "_pickaxe", 1, [[m.pred, 3, m.prefix === "wooden" ? "plank" : m.name], [isStick, 2, "stick"]]);
        }
        if (m && (q.includes("sword") || q.includes("pedang"))) {
            return doSingle(m.name + " Sword", "minecraft:" + m.prefix + "_sword", 1, [[m.pred, 2, m.prefix === "wooden" ? "plank" : m.name], [isStick, 1, "stick"]]);
        }
        if (m && (q.includes("axe") || q.includes("kapak"))) {
            return doSingle(m.name + " Axe", "minecraft:" + m.prefix + "_axe", 1, [[m.pred, 3, m.prefix === "wooden" ? "plank" : m.name], [isStick, 2, "stick"]]);
        }
        if (m && (q.includes("shovel") || q.includes("sekop"))) {
            return doSingle(m.name + " Shovel", "minecraft:" + m.prefix + "_shovel", 1, [[m.pred, 1, m.prefix === "wooden" ? "plank" : m.name], [isStick, 2, "stick"]]);
        }
        if (m && (q.includes("hoe") || q.includes("cangkul"))) {
            return doSingle(m.name + " Hoe", "minecraft:" + m.prefix + "_hoe", 1, [[m.pred, 2, m.prefix === "wooden" ? "plank" : m.name], [isStick, 2, "stick"]]);
        }

        // 4. Utility & Offhand & Smelt
        if (q.includes("shield") || q.includes("tameng") || q.includes("perisai")) {
            return doSingle("Shield (Tameng)", "minecraft:shield", 1, [[isPlank, 6, "plank"], [isIron, 1, "Iron Ingot"]]);
        }
        if (q.includes("torch") || q.includes("obor")) {
            return doSingle("Torch (Obor)", "minecraft:torch", 4, [[isCoal, 1, "Coal/Charcoal"], [isStick, 1, "stick"]]);
        }
        if (q.includes("flint") || q.includes("korek") || q.includes("pemantik")) {
            return doSingle("Flint and Steel", "minecraft:flint_and_steel", 1, [[isIron, 1, "Iron Ingot"], [(id) => id === "minecraft:flint", 1, "Flint"]]);
        }
        if (q.includes("bucket") || q.includes("ember")) {
            return doSingle("Bucket", "minecraft:bucket", 1, [[isIron, 3, "Iron Ingot"]]);
        }
        if (q.includes("bow") || q.includes("busur")) {
            return doSingle("Bow", "minecraft:bow", 1, [[isStick, 3, "stick"], [(id) => id === "minecraft:string", 3, "String"]]);
        }
        if (q.includes("crafting_table") || q.includes("meja_craft")) {
            return doSingle("Crafting Table", "minecraft:crafting_table", 1, [[isPlank, 4, "plank"]]);
        }
        if (q.includes("furnace") || q.includes("tungku")) {
            return doSingle("Furnace", "minecraft:furnace", 1, [[isStone, 8, "Cobblestone"]]);
        }
        if (q.includes("chest") || q.includes("peti")) {
            return doSingle("Chest", "minecraft:chest", 1, [[isPlank, 8, "plank"]]);
        }
        if (q.includes("bed") || q.includes("kasur")) {
            return doSingle("Bed", "minecraft:white_bed", 1, [[isWool, 3, "Wool"], [isPlank, 3, "plank"]]);
        }
        if (q.includes("bread") || q.includes("roti")) {
            return doSingle("Bread", "minecraft:bread", 1, [[(id) => id === "minecraft:wheat", 3, "Wheat"]]);
        }
        if (q.includes("golden_apple") || q.includes("apel_emas")) {
            return doSingle("Golden Apple", "minecraft:golden_apple", 1, [[(id) => id === "minecraft:apple", 1, "Apple"], [isGold, 8, "Gold Ingot"]]);
        }
        if (q.includes("plank") || q.includes("papan")) {
            return doSingle("Oak Planks", "minecraft:oak_planks", 4, [[(id) => LOG_TYPES.has(id), 1, "Log"]]);
        }
        if (q.includes("stick") || q.includes("tongkat")) {
            return doSingle("Stick", "minecraft:stick", 4, [[isPlank, 2, "plank"]]);
        }
        if (q.includes("charcoal") || q.includes("arang")) {
            return doSingle("Charcoal", "minecraft:charcoal", 1, [[(id) => LOG_TYPES.has(id), 1, "Log"], [isPlank, 1, "plank"]]);
        }
        if (q.includes("iron_ingot") || q.includes("smelt_iron") || q.includes("bakar_iron")) {
            if (this.countItems((id) => id === "minecraft:iron_block") >= 1) {
                return doSingle("Iron Ingot (dari Iron Block)", "minecraft:iron_ingot", 9, [[(id) => id === "minecraft:iron_block", 1, "Iron Block"]]);
            }
            this.ensureMaterial("minecraft:raw_iron", 1);
            const cnt = Math.min(8, this.countItems((id) => id === "minecraft:raw_iron"));
            if (cnt < 1) { this.notify("§e[Craft] Tidak ada Raw Iron / Iron Block di tas untuk diolah."); return false; }
            return doSingle("Iron Ingot (smelt)", "minecraft:iron_ingot", cnt, [[(id) => id === "minecraft:raw_iron", cnt, "Raw Iron"], [isCoal, 1, "Coal"]]);
        }
        if (q.includes("gold_ingot") || q.includes("smelt_gold")) {
            if (this.countItems((id) => id === "minecraft:gold_block") >= 1) {
                return doSingle("Gold Ingot (dari Gold Block)", "minecraft:gold_ingot", 9, [[(id) => id === "minecraft:gold_block", 1, "Gold Block"]]);
            }
            this.ensureMaterial("minecraft:raw_gold", 1);
            const cnt = Math.min(8, this.countItems((id) => id === "minecraft:raw_gold"));
            if (cnt < 1) { this.notify("§e[Craft] Tidak ada Raw Gold / Gold Block di tas untuk diolah."); return false; }
            return doSingle("Gold Ingot (smelt)", "minecraft:gold_ingot", cnt, [[(id) => id === "minecraft:raw_gold", cnt, "Raw Gold"], [isCoal, 1, "Coal"]]);
        }

        // 5. Compact (9 item -> 1 block) & Uncompact (1 block -> 9 item) langsung berdasarkan perintah!
        const BLOCK_PAIRS = [
            ["diamond", "berlian", "minecraft:diamond", "minecraft:diamond_block", "Diamond"],
            ["iron", "besi", "minecraft:iron_ingot", "minecraft:iron_block", "Iron"],
            ["gold", "emas", "minecraft:gold_ingot", "minecraft:gold_block", "Gold"],
            ["emerald", "zamrud", "minecraft:emerald", "minecraft:emerald_block", "Emerald"],
            ["coal", "batubara", "minecraft:coal", "minecraft:coal_block", "Coal"],
            ["copper", "tembaga", "minecraft:copper_ingot", "minecraft:copper_block", "Copper"],
            ["redstone", "redstone", "minecraft:redstone", "minecraft:redstone_block", "Redstone"],
            ["lapis", "lapis", "minecraft:lapis_lazuli", "minecraft:lapis_block", "Lapis"],
            ["wheat", "gandum", "minecraft:wheat", "minecraft:hay_block", "Wheat"]
        ];
        for (const [en, idn, itemId, blockId, label] of BLOCK_PAIRS) {
            if (q === en + "_block" || q === "block_" + en || q === "blok_" + idn || q === idn + "_block") {
                return doSingle(label + " Block", blockId, 1, [[(id) => id === itemId, 9, label]]);
            }
            if (q === en || q === idn || q === "uncompact_" + en || q === "pecah_" + en || q === "pecah_" + idn) {
                const haveBlk = this.countItems((id) => id === blockId);
                if (haveBlk >= 1) {
                    const take = Math.min(haveBlk, 7);
                    return doSingle((take * 9) + " " + label + " (dari Block)", itemId, take * 9, [[(id) => id === blockId, take, label + " Block"]]);
                }
            }
        }

        this.notify("§e[Craft] Resep '" + itemQuery + "' belum dikenali. Coba: diamond_armor, iron_armor, diamond_sword, diamond_pickaxe, diamond, diamond_block, shield, torch, flint_and_steel, bucket, furnace, chest, bed, bread.");
        return false;
    },

    getRequiredPickaxeTierForMode(mode) {
        if (mode === "mining_stone" || mode === "mining_coal") return 1;
        if (mode === "mining_iron" || mode === "mining_copper" || mode === "mining_lapis") return 2;
        if (mode === "mining_gold" || mode === "mining_diamond" || mode === "mining_redstone" || mode === "mining_emerald") return 3;
        return 0;
    },

    selectEmptyOrSafeHand() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return;
        for (let i = 0; i < 9; i++) {
            const it = container.getItem(i);
            if (!it) {
                this.bot.selectedSlotIndex = i;
                return;
            }
        }
    },

    parseItemFilterSpec(rawFilter = "all") {
        let s = String(rawFilter || "all").toLowerCase().trim();
        let maxCount = Infinity;

        // 1. Format "2 stack ..." atau "... 2 stack"
        const stackRe = /\b(\d{1,2})\s*(?:stack|stak)\b/;
        const sm = s.match(stackRe);
        if (sm) {
            maxCount = Math.max(1, parseInt(sm[1], 10) * 64);
            s = s.replace(stackRe, " ").trim();
        }
        // 2. Format "diamond:5", "diamond x5", "5 diamond", "diamond 5"
        if (!Number.isFinite(maxCount)) {
            const colonRe = /:(\d{1,4})\b/;
            const xRe = /\bx\s*(\d{1,4})\b/;
            const numRe = /\b(\d{1,4})\b/;
            let m = s.match(colonRe);
            if (m) {
                maxCount = Math.max(1, parseInt(m[1], 10));
                s = s.replace(colonRe, " ").trim();
            } else if ((m = s.match(xRe))) {
                maxCount = Math.max(1, parseInt(m[1], 10));
                s = s.replace(xRe, " ").trim();
            } else if ((m = s.match(numRe))) {
                maxCount = Math.max(1, parseInt(m[1], 10));
                s = s.replace(numRe, " ").trim();
            }
        }

        if (!s || s === "all" || s === "semua" || s === "barang" || s === "loot" || s === "item") {
            return { mode: "all", tokens: [], maxCount };
        }
        if (s === "all_force" || s === "semua_total" || s === "kosong" || s === "force" || s === "semua_isi") {
            return { mode: "all_force", tokens: [], maxCount };
        }

        const ALIASES = {
            berlian: "diamond", intan: "diamond",
            besi: "iron", emas: "gold",
            batubara: "coal", arang: "coal",
            tembaga: "copper", zamrud: "emerald",
            kayu: "wood", balok: "wood",
            batu: "stone", kerikil: "gravel",
            tambang: "ore", mineral: "ore", bijih: "ore",
            makanan: "food", makan: "food", daging: "food",
            obor: "torch", panah: "arrow", busur: "bow",
            tameng: "shield", perisai: "shield",
            tanah: "dirt", pasir: "sand", kaca: "glass",
            roti: "bread", apel: "apple", wortel: "carrot", kentang: "potato",
            bibit: "sapling", benih: "seeds",
            baju: "armor", zirah: "armor",
            alat: "tool", perkakas: "tool", senjata: "weapon",
            blok: "block", bangunan: "block",
            sampah: "junk", berharga: "valuable", langka: "valuable", harta: "valuable"
        };
        const STOP_WORDS = new Set(["buah", "biji", "pcs", "item", "barang", "ke", "di", "chest", "peti", "barrel", "tong", "dan", "and", "aja", "saja", "dong", "ya"]);

        const rawParts = s.split(/[\s,/+&]+/).filter(Boolean);
        const tokens = [];
        for (const p of rawParts) {
            if (STOP_WORDS.has(p)) continue;
            const mapped = ALIASES[p] || p;
            if (mapped === "all" || mapped === "semua") return { mode: "all", tokens: [], maxCount };
            if (mapped === "all_force") return { mode: "all_force", tokens: [], maxCount };
            if (!tokens.includes(mapped)) tokens.push(mapped);
        }
        if (tokens.length === 0) return { mode: "all", tokens: [], maxCount };
        return { mode: "filtered", tokens, maxCount };
    },

    getItemMatchPriority(typeId, tokens) {
        const id = (typeId || "").toLowerCase();
        const shortId = id.replace("minecraft:", "");
        const compactId = shortId.replace(/_/g, "");
        const isToolOrArmor = /_(sword|pickaxe|axe|shovel|hoe|helmet|chestplate|leggings|boots)$/.test(shortId);
        let best = 0; // 0 = tidak cocok, 1 = cocok kategori/substring, 2 = cocok bahan/ingot, 3 = cocok persis!

        for (const t of tokens) {
            if (t === "wood") {
                if (shortId.includes("log") || shortId.includes("plank") || shortId === "stick" || shortId.includes("wood")) best = Math.max(best, 2);
            } else if (t === "ore") {
                if (shortId.includes("iron") || shortId.includes("coal") || shortId.includes("copper") || shortId.includes("gold")
                    || shortId.includes("diamond") || shortId.includes("redstone") || shortId.includes("lapis") || shortId.includes("emerald")
                    || shortId.includes("quartz") || shortId.includes("amethyst") || shortId.includes("ancient_debris") || shortId.includes("netherite")) {
                    if (!isToolOrArmor) best = Math.max(best, 2);
                }
            } else if (t === "stone") {
                if (!isToolOrArmor && (shortId.includes("stone") || shortId.includes("deepslate") || shortId.includes("andesite") || shortId.includes("diorite") || shortId.includes("granite") || shortId.includes("tuff") || shortId.includes("basalt"))) {
                    best = Math.max(best, 2);
                }
            } else if (t === "food") {
                if (FOOD_KEYWORDS.some((kw) => shortId.includes(kw)) && shortId !== "enchanted_golden_apple") best = Math.max(best, 2);
            } else if (t === "tool") {
                if (/_(pickaxe|axe|shovel|hoe)$/.test(shortId) || shortId === "shears" || shortId === "flint_and_steel" || shortId === "fishing_rod") best = Math.max(best, 2);
            } else if (t === "weapon") {
                if (shortId.endsWith("_sword") || shortId === "bow" || shortId === "crossbow" || shortId === "trident" || shortId === "mace") best = Math.max(best, 2);
            } else if (t === "armor") {
                if (/_(helmet|chestplate|leggings|boots)$/.test(shortId) || shortId === "shield") best = Math.max(best, 2);
            } else if (t === "junk") {
                if (JUNK_ITEMS.has(id)) best = Math.max(best, 2);
            } else if (t === "valuable") {
                if (!isToolOrArmor && (shortId.includes("diamond") || shortId.includes("emerald") || shortId.includes("gold") || shortId.includes("iron") || shortId.includes("netherite") || shortId.includes("obsidian") || shortId.includes("ender_pearl") || shortId.includes("amethyst") || shortId.includes("enchanted_book") || shortId.includes("totem"))) {
                    best = Math.max(best, 2);
                }
            } else if (t === "block") {
                if (this.isScaffoldBlock(id) || shortId.includes("block") || shortId.includes("bricks") || shortId.includes("planks") || shortId.includes("glass") || shortId.includes("wool")) {
                    best = Math.max(best, 2);
                }
            } else {
                const compactT = t.replace(/_/g, "");
                const asksGear = /(sword|pickaxe|axe|shovel|hoe|helmet|chestplate|leggings|boots|armor|tool)/.test(t);
                if (shortId === t || compactId === compactT) {
                    best = Math.max(best, 3);
                } else if (shortId === t + "_ingot" || shortId === "raw_" + t || shortId === t + "_ore" || shortId === "deepslate_" + t + "_ore") {
                    best = Math.max(best, 2);
                } else if (shortId.includes(t) || compactId.includes(compactT)) {
                    // Jangan sampai minta "5 diamond" malah nge-drop diamond_pickaxe / diamond_sword!
                    if (isToolOrArmor && !asksGear) continue;
                    best = Math.max(best, 1);
                }
            }
        }
        return best;
    },

    // Kebijakan Keep-Minimum: SEMUA item di tas (termasuk item baru/langka/addon yang tidak ada di list!) OTOMATIS disimpan ke chest,
    // hanya menahan kuota minimal survival (1 alat terbaik per jenis, 1 stack obor/makanan/blok scaffold, & enchanted_golden_apple)!
    buildKeepAmountsForStore(container, forceAll = false) {
        const keep = new Array(container.size).fill(0);
        const bestToolSlot = { pickaxe: -1, sword: -1, axe: -1, shovel: -1 };
        const bestToolTier = { pickaxe: 0, sword: 0, axe: 0, shovel: 0 };

        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            const id = it.typeId.toLowerCase();
            if (id === "minecraft:enchanted_golden_apple" || id.includes("admin_tool") || id.includes("onboarding_book")) {
                keep[i] = it.amount;
                continue;
            }
            if (forceAll) continue;

            if (id.endsWith("_pickaxe")) {
                const tier = this.getToolTierOf(id, "_pickaxe");
                if (tier > bestToolTier.pickaxe) { bestToolTier.pickaxe = tier; bestToolSlot.pickaxe = i; }
            } else if (id.endsWith("_sword")) {
                const tier = this.getToolTierOf(id, "_sword");
                if (tier > bestToolTier.sword) { bestToolTier.sword = tier; bestToolSlot.sword = i; }
            } else if (id.endsWith("_axe")) {
                const tier = this.getToolTierOf(id, "_axe");
                if (tier > bestToolTier.axe) { bestToolTier.axe = tier; bestToolSlot.axe = i; }
            } else if (id.endsWith("_shovel")) {
                const tier = this.getToolTierOf(id, "_shovel");
                if (tier > bestToolTier.shovel) { bestToolTier.shovel = tier; bestToolSlot.shovel = i; }
            }
        }

        if (forceAll) return keep;

        // Tahan HANYA 1 alat terbaik dari tiap jenis (alat cadangan/tier rendah masuk chest!)
        for (const slot of Object.values(bestToolSlot)) {
            if (slot >= 0) keep[slot] = container.getItem(slot)?.amount || 1;
        }

        let torchKept = 0;
        let foodKept = 0;
        let scaffoldKept = 0;
        let woodKept = 0;
        let ironKept = 0;
        let diamondKept = 0;
        let coalKept = 0;
        let arrowKept = 0;
        let bowKept = false;
        let elytraKept = false;
        let rocketKept = 0;
        let flintKept = false;
        let bucketKept = false;
        const equippable = this.bot.getComponent("minecraft:equippable");
        const hasOffhand = !!equippable?.getEquipment(EquipmentSlot.Offhand);
        let defenseKept = hasOffhand;
        const isCookedFoodId = (id) => id.includes("cooked_") || id === "minecraft:bread" || id === "minecraft:baked_potato"
            || id === "minecraft:golden_carrot" || id === "minecraft:pumpkin_pie" || id === "minecraft:apple";

        // Pass 1: tahan barang esensial prioritas (minimal 20 kayu log, 12 iron_ingot, 5 diamond, 16 coal, 32 obor, 12 makanan matang, 48 scaffold!)
        for (let i = 0; i < container.size; i++) {
            if (keep[i] > 0) continue;
            const it = container.getItem(i);
            if (!it) continue;
            const id = it.typeId.toLowerCase();

            if (LOG_TYPES.has(id)) {
                if (woodKept < 20) {
                    const take = Math.min(it.amount, 20 - woodKept);
                    keep[i] = take;
                    woodKept += take;
                }
            } else if (id === "minecraft:iron_ingot") {
                if (ironKept < 12) {
                    const take = Math.min(it.amount, 12 - ironKept);
                    keep[i] = take;
                    ironKept += take;
                }
            } else if (id === "minecraft:diamond") {
                if (diamondKept < 5) {
                    const take = Math.min(it.amount, 5 - diamondKept);
                    keep[i] = take;
                    diamondKept += take;
                }
            } else if (id === "minecraft:coal" || id === "minecraft:charcoal") {
                if (coalKept < 16) {
                    const take = Math.min(it.amount, 16 - coalKept);
                    keep[i] = take;
                    coalKept += take;
                }
            } else if (id === "minecraft:torch" || id === "minecraft:soul_torch" || id === "minecraft:lantern") {
                if (torchKept < 32) {
                    const take = Math.min(it.amount, 32 - torchKept);
                    keep[i] = take;
                    torchKept += take;
                }
            } else if ((id === "minecraft:bow" || id === "minecraft:crossbow") && !bowKept) {
                keep[i] = 1;
                bowKept = true;
            } else if (id === "minecraft:elytra" && !elytraKept) {
                keep[i] = 1;
                elytraKept = true;
            } else if (id === "minecraft:firework_rocket") {
                if (rocketKept < 32) {
                    const take = Math.min(it.amount, 32 - rocketKept);
                    keep[i] = take;
                    rocketKept += take;
                }
            } else if (id === "minecraft:arrow") {
                if (arrowKept < 32) {
                    const take = Math.min(it.amount, 32 - arrowKept);
                    keep[i] = take;
                    arrowKept += take;
                }
            } else if (id === "minecraft:flint_and_steel" && !flintKept) {
                keep[i] = 1;
                flintKept = true;
            } else if ((id === "minecraft:water_bucket" || id === "minecraft:bucket") && !bucketKept) {
                keep[i] = 1;
                bucketKept = true;
            } else if ((id === "minecraft:totem_of_undying" || id === "minecraft:shield") && !defenseKept) {
                keep[i] = 1;
                defenseKept = true;
            } else if (isCookedFoodId(id)) {
                if (foodKept < 12) {
                    const take = Math.min(it.amount, 12 - foodKept);
                    keep[i] = take;
                    foodKept += take;
                }
            } else if (id === "minecraft:cobblestone" || id === "minecraft:cobbled_deepslate" || id === "minecraft:dirt") {
                if (scaffoldKept < 48) {
                    const take = Math.min(it.amount, 48 - scaffoldKept);
                    keep[i] = take;
                    scaffoldKept += take;
                }
            }
        }
        // Pass 2: jika kayu log masih < 20, lengkapi cadangan kayu dari planks
        if (woodKept < 20) {
            for (let i = 0; i < container.size && woodKept < 20; i++) {
                if (keep[i] > 0) continue;
                const it = container.getItem(i);
                if (!it) continue;
                if (it.typeId.toLowerCase().endsWith("_planks")) {
                    const take = Math.min(it.amount, 20 - woodKept);
                    keep[i] = take;
                    woodKept += take;
                }
            }
        }
        return keep;
    },

    dropLoot(player, filter = "all") {
        if (!this.isOnline()) return 0;
        const container = this.bot.getComponent("minecraft:inventory")?.container;
        if (!container) return 0;

        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        const pLoc = player?.isValid ? player.location : null;
        const dropLoc = (pLoc && dist3(pLoc, bLoc) <= 20)
            ? { x: pLoc.x, y: pLoc.y + 0.5, z: pLoc.z }
            : { x: bLoc.x + 2.5, y: bLoc.y + 0.5, z: bLoc.z };

        const spec = this.parseItemFilterSpec(filter);
        const keepAmounts = spec.mode === "all" ? this.buildKeepAmountsForStore(container, false) : null;

        // Kumpulkan slot kandidat dan urutkan: kecocokan persis (misal minecraft:diamond) didahulukan daripada substring!
        const candidates = [];
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            const id = it.typeId.toLowerCase();
            if (id === "minecraft:enchanted_golden_apple" || id.includes("admin_tool") || id.includes("onboarding_book")) continue;

            let avail = it.amount;
            let prio = 2;
            if (spec.mode === "all") {
                avail = it.amount - (keepAmounts[i] || 0);
                if (avail <= 0) continue;
            } else if (spec.mode === "filtered") {
                prio = this.getItemMatchPriority(id, spec.tokens);
                if (prio <= 0) continue;
            }
            candidates.push({ slot: i, prio, avail });
        }
        candidates.sort((a, b) => b.prio - a.prio);

        let remaining = spec.maxCount;
        let total = 0;
        const dropped = new Map();
        for (const cand of candidates) {
            if (remaining <= 0) break;
            const it = container.getItem(cand.slot);
            if (!it) continue;
            const take = Math.min(cand.avail, it.amount, remaining);
            if (take <= 0) continue;

            try {
                const dropStack = new ItemStack(it.typeId, take);
                const spawned = dim.spawnItem(dropStack, dropLoc);
                if (spawned?.id) this.blacklistEntity(spawned.id, 30);
                if (take >= it.amount) {
                    container.setItem(cand.slot, undefined);
                } else {
                    it.amount -= take;
                    container.setItem(cand.slot, it);
                }
                total += take;
                remaining -= take;
                const shortName = it.typeId.replace("minecraft:", "");
                dropped.set(shortName, (dropped.get(shortName) || 0) + take);
            } catch {}
        }

        if (total === 0) {
            player?.sendMessage("§e[Ahmad] Tidak ada barang yang cocok di tas untuk diserahkan.");
        } else {
            const list = [...dropped.entries()].slice(0, 6).map(([k, v]) => k + " x" + v).join(", ");
            const shortage = (Number.isFinite(spec.maxCount) && total < spec.maxCount)
                ? " §7(stok hanya " + total + ", diminta " + spec.maxCount + ")"
                : "";
            console.warn("[RealBotManager] dropLoot: " + list + (shortage ? " (shortage)" : ""));
            world.sendMessage("§e[Loot] §5" + this.getBotName() + " §fmenyerahkan §a" + list + shortage);
        }
        return total;
    },

    getArmorRank(typeId) {
        if (!typeId) return 0;
        const id = typeId.toLowerCase();
        if (id.includes("netherite_")) return 6;
        if (id.includes("diamond_")) return 5;
        if (id.includes("iron_")) return 4;
        if (id.includes("chainmail_")) return 3;
        if (id.includes("golden_") || id.includes("turtle_")) return 2;
        if (id.includes("leather_")) return 1;
        return 0;
    },

    getArmorSlotForItem(typeId) {
        const id = (typeId || "").toLowerCase();
        if (id.endsWith("_helmet") || id === "minecraft:turtle_helmet") return EquipmentSlot.Head;
        if (id.endsWith("_chestplate")) return EquipmentSlot.Chest;
        if (id.endsWith("_leggings")) return EquipmentSlot.Legs;
        if (id.endsWith("_boots")) return EquipmentSlot.Feet;
        return null;
    },

    tryAutoEquipArmor() {
        if (!this.isOnline() || this.rageModeActive) return false;
        if (Main.currentTick - this.lastArmorTick < 40) return false;
        this.lastArmorTick = Main.currentTick;

        const container = this.bot.getComponent("minecraft:inventory")?.container;
        const equippable = this.bot.getComponent("minecraft:equippable");
        if (!container || !equippable) return false;

        let equippedAny = false;
        for (let i = 0; i < container.size; i++) {
            const item = container.getItem(i);
            if (!item) continue;
            const slot = this.getArmorSlotForItem(item.typeId);
            if (!slot) continue;
            // JANGAN lepas Elytra di tengah udara saat Elytra Aerial Combat sedang aktif!
            if (slot === EquipmentSlot.Chest && this.elytraActive) continue;

            const current = equippable.getEquipment(slot);
            if (this.getArmorRank(item.typeId) > this.getArmorRank(current?.typeId)) {
                try {
                    equippable.setEquipment(slot, item);
                    container.setItem(i, current || undefined);
                    equippedAny = true;
                    const pretty = item.typeId.replace("minecraft:", "").replace(/_/g, " ");
                    try { this.bot.dimension.playSound("armor.equip_generic", this.bot.location); } catch {}
                    this.notify("§b[Armor] §5" + this.getBotName() + " §fmemakai §e" + pretty + "§f!");
                } catch (err) {
                    console.warn("[RealBotManager] equip armor warn:", err?.message || err);
                }
            }
        }
        return equippedAny;
    },

    getOffhandScore(typeId) {
        if (!typeId) return 0;
        const id = typeId.toLowerCase();
        if (id === "minecraft:totem_of_undying") return 100;
        if (id === "minecraft:shield") return 80;
        if (id === "minecraft:arrow" || id === "minecraft:firework_rocket" || id === "minecraft:filled_map" || id === "minecraft:nautilus_shell") return 20;
        return 0;
    },

    isDarkAround(dim, fx, fy, fz) {
        try {
            const tod = world.getTimeOfDay();
            if (tod >= 12500 && tod <= 23500) return true;
        } catch {}
        // 1. Cek cepat dengan getTopmostBlock: ampuh untuk gua raksasa 1.18-1.26 (atap setinggi 20-100 blok tetap terdeteksi!)
        try {
            const top = dim.getTopmostBlock({ x: fx, z: fz });
            if (top && top.y > fy + 2) {
                const tid = (top.typeId || "").toLowerCase();
                if (!tid.includes("leaves") && !tid.includes("glass") && !tid.includes("vine") && !tid.includes("snow")) {
                    return true;
                }
            }
        } catch {}
        // 2. Fallback scan ke atas hingga 48 blok (untuk gua di bawah tajuk pohon/hutan)
        try {
            let dy = 2;
            while (dy <= 48) {
                const b = dim.getBlock({ x: fx, y: fy + dy, z: fz });
                if (b && !b.isAir && !this.isPassableBlock(b)) {
                    const bid = (b.typeId || "").toLowerCase();
                    if (!bid.includes("leaves") && !bid.includes("glass") && !bid.includes("vine")) {
                        return true;
                    }
                }
                dy += dy < 16 ? 1 : 2;
            }
        } catch {}
        // 3. Jika sudah jauh di bawah permukaan laut (Y <= 48) dan bukan lubang langit terbuka -> anggap area gua gelap
        if (fy <= 48) {
            try {
                const top = dim.getTopmostBlock({ x: fx, z: fz });
                if (!top || top.y > fy + 4) return true;
            } catch {
                return true;
            }
        }
        return false;
    },

    equipOffhandFromSlot(slotIndex, announce = true) {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        const equippable = this.bot?.getComponent("minecraft:equippable");
        if (!container || !equippable) return false;
        const item = container.getItem(slotIndex);
        if (!item) return false;
        const lowId = item.typeId.toLowerCase();
        // Bedrock tidak mendukung obor/lentera di offhand -> tolak agar obor tetap di tas & bisa dipasang di lantai gua!
        if (lowId.includes("torch") || lowId.includes("lantern")) return false;
        const current = equippable.getEquipment(EquipmentSlot.Offhand);
        if (current?.typeId === item.typeId) return true;
        try {
            equippable.setEquipment(EquipmentSlot.Offhand, item);
            container.setItem(slotIndex, current || undefined);
            const pretty = item.typeId.replace("minecraft:", "").replace(/_/g, " ");
            try { this.bot.dimension.playSound("armor.equip_generic", this.bot.location); } catch {}
            if (announce) this.notify("§b[Offhand] §5" + this.getBotName() + " §fmemegang §e" + pretty + " §fdi tangan kiri!");
            return true;
        } catch (err) {
            console.warn("[RealBotManager] equip offhand warn (" + item.typeId + "):", err?.message || err);
            return false;
        }
    },

    tryAutoEquipOffhand() {
        if (!this.isOnline()) return false;
        if (this.elytraActive || this.rageModeActive) return false;
        if (Main.currentTick - this.lastOffhandTick < 40) return false;
        this.lastOffhandTick = Main.currentTick;
        if (this.offhandPreference === "clear") return false;

        const container = this.bot.getComponent("minecraft:inventory")?.container;
        const equippable = this.bot.getComponent("minecraft:equippable");
        if (!container || !equippable) return false;

        let current = equippable.getEquipment(EquipmentSlot.Offhand);
        // Bersihkan jika ada sisa torch/lantern nyangkut di offhand dari versi lama -> kembalikan ke tas!
        if (current && (current.typeId.includes("torch") || current.typeId.includes("lantern"))) {
            try {
                equippable.setEquipment(EquipmentSlot.Offhand, undefined);
                container.addItem(current);
                current = undefined;
            } catch {}
        }

        // Jika player menetapkan preferensi offhand tertentu (totem/shield/arrow/map)
        if (this.offhandPreference && this.offhandPreference !== "auto") {
            const pref = this.offhandPreference;
            if (pref === "torch" || pref === "lantern") {
                this.offhandPreference = "auto";
            } else {
                if (current && current.typeId.toLowerCase().includes(pref)) return false;
                for (let i = 0; i < container.size; i++) {
                    const it = container.getItem(i);
                    if (it && it.typeId.toLowerCase().includes(pref)) {
                        return this.equipOffhandFromSlot(i, true);
                    }
                }
                return false;
            }
        }

        const curScore = this.getOffhandScore(current?.typeId);
        let bestIdx = -1;
        let bestScore = curScore;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            const sc = this.getOffhandScore(it.typeId);
            if (sc > bestScore) {
                bestScore = sc;
                bestIdx = i;
            }
        }
        if (bestIdx >= 0) {
            return this.equipOffhandFromSlot(bestIdx, true);
        }
        return false;
    },

    equipOffhandByOrder(itemQuery, player = null) {
        if (!this.isOnline()) return false;
        const q = String(itemQuery || "auto").toLowerCase().trim();
        const container = this.bot.getComponent("minecraft:inventory")?.container;
        const equippable = this.bot.getComponent("minecraft:equippable");
        if (!container || !equippable) return false;

        if (q === "clear" || q === "lepas" || q === "kosong" || q === "none") {
            this.offhandPreference = "clear";
            const cur = equippable.getEquipment(EquipmentSlot.Offhand);
            if (cur) {
                try {
                    equippable.setEquipment(EquipmentSlot.Offhand, undefined);
                    container.addItem(cur);
                    world.sendMessage("§b[Offhand] §5" + this.getBotName() + " §fmelepas item tangan kiri.");
                } catch {}
            }
            return true;
        }

        if (q === "auto" || q === "all") {
            this.offhandPreference = "auto";
            this.lastOffhandTick = 0;
            this.tryAutoEquipOffhand();
            return true;
        }

        if (q.includes("obor") || q.includes("torch") || q.includes("lentera") || q.includes("lantern")) {
            this.offhandPreference = "auto";
            world.sendMessage("§e[Offhand] Bedrock tidak mendukung obor di offhand — Ahmad otomatis memasang obor di lantai gua/area gelap!");
            return false;
        }

        let kw = q;
        if (q.includes("totem")) kw = "totem_of_undying";
        else if (q.includes("tameng") || q.includes("perisai") || q.includes("shield")) kw = "shield";
        else if (q.includes("panah") || q.includes("arrow")) kw = "arrow";
        else if (q.includes("peta") || q.includes("map")) kw = "map";
        else if (q.includes("nautilus")) kw = "nautilus_shell";

        this.offhandPreference = kw;
        const cur = equippable.getEquipment(EquipmentSlot.Offhand);
        if (cur && cur.typeId.toLowerCase().includes(kw)) {
            world.sendMessage("§b[Offhand] §5" + this.getBotName() + " §fsudah memegang §e" + cur.typeId.replace("minecraft:", "") + " §fdi tangan kiri!");
            return true;
        }
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && it.typeId.toLowerCase().includes(kw)) {
                return this.equipOffhandFromSlot(i, true);
            }
        }
        world.sendMessage("§e[Offhand] §5" + this.getBotName() + " §ftidak punya §e" + kw + " §fdi tas.");
        return false;
    },

    countUsedSlots() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return 0;
        let used = 0;
        for (let i = 0; i < container.size; i++) {
            if (container.getItem(i)) used++;
        }
        return used;
    },

    getToolTierOf(typeId, suffix) {
        if (!typeId || !typeId.endsWith(suffix)) return 0;
        if (typeId.includes("netherite_")) return 5;
        if (typeId.includes("diamond_")) return 4;
        if (typeId.includes("iron_")) return 3;
        if (typeId.includes("stone_")) return 2;
        if (typeId.includes("wooden_") || typeId.includes("golden_")) return 1;
        return 0;
    },

    spawnDroppedTrash(dim, item) {
        try {
            const bLoc = this.bot.location;
            const ang = this.roamAngle + Math.PI; // buang ke belakang agar tidak langsung keambil!
            const dropLoc = { x: bLoc.x + Math.cos(ang) * 2.0, y: bLoc.y + 0.6, z: bLoc.z + Math.sin(ang) * 2.0 };
            const ent = dim.spawnItem(item, dropLoc);
            if (ent?.id) this.blacklistEntity(ent.id, 60);
            return true;
        } catch {
            return false;
        }
    },

    // Buang item sampah, alat/armor usang (tier rendah), dan kelebihan blok filler > 64!
    declutterInventory(announce = true) {
        if (!this.isOnline()) return 0;
        const container = this.bot.getComponent("minecraft:inventory")?.container;
        const equippable = this.bot.getComponent("minecraft:equippable");
        if (!container) return 0;
        const dim = this.bot.dimension || overworld;

        const bestPick = this.getPickaxeTier();
        const bestSword = this.getSwordTier();
        const bestAxe = this.getAxeTier();
        let bestShovel = 0;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it) bestShovel = Math.max(bestShovel, this.getToolTierOf(it.typeId, "_shovel"));
        }

        const bulkKept = new Map();
        const droppedMap = new Map();
        let totalDropped = 0;
        const usedSlots = this.countUsedSlots();
        const trimBulk = announce || usedSlots >= 24;

        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            const id = it.typeId;
            if (id === "minecraft:enchanted_golden_apple" || id.includes("admin_tool") || id.includes("onboarding_book")) continue;

            let shouldDrop = false;

            // 1. Sampah murni (rotten flesh, seeds, bunga, spider eye, kelp, dll.)
            if (JUNK_ITEMS.has(id)) {
                shouldDrop = true;
            }
            // 2. Alat usang (sudah punya tier lebih tinggi!)
            else if (id.endsWith("_pickaxe") && this.getToolTierOf(id, "_pickaxe") < bestPick) {
                shouldDrop = true;
            } else if (id.endsWith("_sword") && this.getToolTierOf(id, "_sword") < bestSword) {
                shouldDrop = true;
            } else if (id.endsWith("_axe") && this.getToolTierOf(id, "_axe") < bestAxe) {
                shouldDrop = true;
            } else if (id.endsWith("_shovel") && this.getToolTierOf(id, "_shovel") < bestShovel) {
                shouldDrop = true;
            }
            // 3. Armor lebih lemah dari yang sudah dipakai di slot armornya
            else if (equippable) {
                const eqSlot = this.getArmorSlotForItem(id);
                if (eqSlot) {
                    const wornRank = this.getArmorRank(equippable.getEquipment(eqSlot)?.typeId);
                    if (wornRank > 0 && this.getArmorRank(id) <= wornRank) {
                        shouldDrop = true;
                    }
                }
            }

            // 4. Kelebihan blok filler > 1 stack (64) saat tas mulai penuh / diperintah buang sampah
            if (!shouldDrop && trimBulk && BULK_CAP_ITEMS.has(id)) {
                const prev = bulkKept.get(id) || 0;
                if (prev >= 64) {
                    shouldDrop = true;
                } else {
                    bulkKept.set(id, prev + it.amount);
                }
            }

            if (shouldDrop) {
                if (this.spawnDroppedTrash(dim, it)) {
                    container.setItem(i, undefined);
                    totalDropped += it.amount;
                    const shortName = id.replace("minecraft:", "");
                    droppedMap.set(shortName, (droppedMap.get(shortName) || 0) + it.amount);
                }
            }
        }

        if (totalDropped > 0) {
            const list = [...droppedMap.entries()].slice(0, 6).map(([k, v]) => k + " x" + v).join(", ");
            world.sendMessage("§7[Declutter] §5" + this.getBotName() + " §fmembuang item tak terpakai: §e" + list);
        } else if (announce) {
            world.sendMessage("§7[Declutter] §5" + this.getBotName() + " §ftidak punya item sampah/usang untuk dibuang.");
        }
        return totalDropped;
    },

    tryAutoManageBag(dim, bLoc) {
        if (!this.isOnline()) return false;
        if (this.mode === "afk" || this.mode === "build" || this.mode === "store_chest" || this.mode === "fetch_chest"
            || this.mode === "smelt_base" || this.mode === "surface" || this.mode === "bodyguard"
            || this.mode === "guard_base" || this.mode === "farm" || this.mode === "haul_return"
            || this.mode === "haul_goback" || this.mode === "recover_loot") return false;
        if (Main.currentTick - this.lastBagCheckTick < 100) return false;
        this.lastBagCheckTick = Main.currentTick;

        const used = this.countUsedSlots();
        if (used >= 24) {
            this.declutterInventory(false);
        }
        // Jangan timpa tugas utama dari player dengan auto-store_chest!
        if (!this.playerCommandActive && this.countUsedSlots() >= 28) {
            const chest = this.findNearestChestWithSpace(dim, bLoc, 18);
            if (chest) {
                return this.startStoreChest("all", this.targetPlayer);
            }
        }
        return false;
    },

    // AUTO-SMELT FURNACE DI BASE (smelt_base): jalan ke furnace terdekat lalu lebur ore / masak daging memakai bahan bakar asli!
    findNearestFurnace(dim, center, radius = 18) {
        const cx = Math.floor(center.x);
        const cy = Math.floor(center.y);
        const cz = Math.floor(center.z);
        const safeR = Math.min(radius, 18);
        const furnaceTypes = [
            "minecraft:furnace", "minecraft:lit_furnace",
            "minecraft:blast_furnace", "minecraft:lit_blast_furnace",
            "minecraft:smoker", "minecraft:lit_smoker"
        ];
        let best = null;
        let bestDist = Infinity;
        try {
            const vol = new BlockVolume(
                { x: cx - safeR, y: Math.max(-60, cy - 8), z: cz - safeR },
                { x: cx + safeR, y: Math.min(315, cy + 8), z: cz + safeR }
            );
            const found = dim.getBlocks(vol, { includeTypes: furnaceTypes }, true);
            for (const pos of found.getBlockLocationIterator()) {
                if (this.isBlockBlacklisted(pos)) continue;
                const d = dist3(center, { x: pos.x + 0.5, y: pos.y + 0.5, z: pos.z + 0.5 });
                if (d < bestDist) {
                    bestDist = d;
                    best = { x: pos.x, y: pos.y, z: pos.z };
                }
            }
        } catch {}
        return best;
    },

    runSmeltAtFurnace(dim, fCenter, filter = "all") {
        const SMELT_MAP = [
            ["minecraft:raw_iron", "minecraft:iron_ingot"],
            ["minecraft:raw_gold", "minecraft:gold_ingot"],
            ["minecraft:raw_copper", "minecraft:copper_ingot"],
            ["minecraft:beef", "minecraft:cooked_beef"],
            ["minecraft:porkchop", "minecraft:cooked_porkchop"],
            ["minecraft:mutton", "minecraft:cooked_mutton"],
            ["minecraft:chicken", "minecraft:cooked_chicken"],
            ["minecraft:cod", "minecraft:cooked_cod"],
            ["minecraft:salmon", "minecraft:cooked_salmon"],
            ["minecraft:potato", "minecraft:baked_potato"],
            ["minecraft:sand", "minecraft:glass"]
        ];
        const spec = this.parseItemFilterSpec(filter);
        const isCoal = (id) => id === "minecraft:coal" || id === "minecraft:charcoal";
        const isWoodFuel = (id) => id.endsWith("_planks") || LOG_TYPES.has(id);

        let fuelCredits = 0;
        const consumeFuelFor = (needed) => {
            while (fuelCredits < needed) {
                if (this.consumeItems(isCoal, 1)) fuelCredits += 8;
                else if (this.consumeItems(isWoodFuel, 1)) fuelCredits += 2;
                else return false;
            }
            return true;
        };

        let totalSmelted = 0;
        const outMap = new Map();
        for (const [rawId, outId] of SMELT_MAP) {
            if (spec.mode === "filtered" && this.getItemMatchPriority(rawId, spec.tokens) <= 0 && this.getItemMatchPriority(outId, spec.tokens) <= 0) {
                continue;
            }
            const have = this.countItems((id) => id === rawId);
            if (have <= 0) continue;
            const cap = Number.isFinite(spec.maxCount) ? Math.min(have, spec.maxCount - totalSmelted) : Math.min(have, 32);
            if (cap <= 0) continue;

            let canDo = 0;
            for (let k = 1; k <= cap; k++) {
                if (consumeFuelFor(1)) {
                    fuelCredits -= 1;
                    canDo++;
                } else break;
            }
            if (canDo > 0 && this.consumeItems((id) => id === rawId, canDo)) {
                this.giveItem(outId, canDo);
                totalSmelted += canDo;
                const shortName = outId.replace("minecraft:", "");
                outMap.set(shortName, (outMap.get(shortName) || 0) + canDo);
            }
        }

        if (totalSmelted > 0) {
            try { dim.playSound("block.furnace.lit", fCenter); } catch {}
            const list = [...outMap.entries()].slice(0, 6).map(([k, v]) => k + " x" + v).join(", ");
            this.notify("§6[Furnace] §5" + this.getBotName() + " §fmelebur/memasak §e" + list + " §fdi furnace!");
        }
        return totalSmelted;
    },

    // AUTO-MASAK MAKANAN MENTAH (Steak / Cooked Porkchop / Mutton / Chicken / Fish / Baked Potato):
    // Memakai furnace di dekat Base, atau furnace portabel di tas (otomatis craft dari 8 cobblestone jika perlu) + bahan bakar coal/kayu!
    tryAutoCookMeat(dim, bLoc, allowPortable = true) {
        const RAW_FOOD_MAP = [
            ["minecraft:beef", "minecraft:cooked_beef"],
            ["minecraft:porkchop", "minecraft:cooked_porkchop"],
            ["minecraft:mutton", "minecraft:cooked_mutton"],
            ["minecraft:chicken", "minecraft:cooked_chicken"],
            ["minecraft:rabbit", "minecraft:cooked_rabbit"],
            ["minecraft:salmon", "minecraft:cooked_salmon"],
            ["minecraft:cod", "minecraft:cooked_cod"],
            ["minecraft:potato", "minecraft:baked_potato"]
        ];
        let totalRaw = 0;
        for (const [rawId] of RAW_FOOD_MAP) totalRaw += this.countItems((id) => id === rawId);
        if (totalRaw <= 0) return 0;

        const nearFurnace = this.findNearestFurnace(dim, bLoc, 16);
        let hasFurnaceReady = !!nearFurnace;
        if (!hasFurnaceReady && allowPortable) {
            if (this.countItems((id) => id === "minecraft:furnace" || id === "minecraft:smoker") > 0) {
                hasFurnaceReady = true;
            } else if (this.countItems((id) => id === "minecraft:cobblestone" || id === "minecraft:cobbled_deepslate") >= 8) {
                if (this.consumeItems((id) => id === "minecraft:cobblestone" || id === "minecraft:cobbled_deepslate", 8)) {
                    this.giveItem("minecraft:furnace", 1);
                    hasFurnaceReady = true;
                }
            }
        }
        if (!hasFurnaceReady) return 0;

        const isCoal = (id) => id === "minecraft:coal" || id === "minecraft:charcoal";
        const isPlank = (id) => id.endsWith("_planks");
        const isLog = (id) => LOG_TYPES.has(id);
        let fuelCredits = 0;
        const consumeFuel = (needed) => {
            while (fuelCredits < needed) {
                if (this.consumeItems(isCoal, 1)) fuelCredits += 8;
                else if (this.consumeItems(isPlank, 1)) fuelCredits += 2;
                else if (this.countItems(isLog) > 1 && this.consumeItems(isLog, 1)) fuelCredits += 6;
                else return false;
            }
            return true;
        };

        let cookedTotal = 0;
        const cookedMap = new Map();
        for (const [rawId, outId] of RAW_FOOD_MAP) {
            const have = this.countItems((id) => id === rawId);
            if (have <= 0) continue;
            let canCook = 0;
            for (let k = 1; k <= Math.min(have, 48); k++) {
                if (consumeFuel(1)) { fuelCredits -= 1; canCook++; }
                else break;
            }
            if (canCook > 0 && this.consumeItems((id) => id === rawId, canCook)) {
                this.giveItem(outId, canCook);
                cookedTotal += canCook;
                const label = outId === "minecraft:cooked_beef" ? "steak" : outId.replace("minecraft:", "");
                cookedMap.set(label, (cookedMap.get(label) || 0) + canCook);
            }
        }
        if (cookedTotal > 0) {
            try { dim.playSound("block.furnace.lit", nearFurnace || bLoc); } catch {}
            const list = [...cookedMap.entries()].slice(0, 5).map(([k, v]) => k + " x" + v).join(", ");
            this.notify("§6[Masak] §5" + this.getBotName() + " §fmemasak makanan matang: §e" + list + "§f!");
        }
        return cookedTotal;
    },

    startSmeltBase(filter = "all", player = null) {
        if (!this.isOnline()) return false;
        const dim = this.bot.dimension || overworld;
        const fPos = this.findNearestFurnace(dim, this.bot.location, 18);
        if (!fPos) {
            this.notify("§e[Furnace] §5" + this.getBotName() + " §ftidak menemukan furnace dalam radius 18 blok!");
            return false;
        }
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.smeltTargetPos = fPos;
        this.storeChestFilter = String(filter || "all").toLowerCase().trim() || "all";
        this.lastSmeltNavTick = 0;
        this.targetPlayer = player || this.targetPlayer;
        this.mode = "smelt_base";
        this.modeExpiresTick = Main.currentTick + 75 * TicksPerSecond;
        this.idleTicks = 0;
        this.notify("§6[Furnace] §5" + this.getBotName() + " §fmenuju furnace di X:" + fPos.x + " Y:" + fPos.y + " Z:" + fPos.z + " untuk melebur/memasak...");
        return true;
    },

    tickSmeltBaseMode(dim, bLoc) {
        if (!this.smeltTargetPos) {
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        const fPos = this.smeltTargetPos;
        const fCenter = { x: fPos.x + 0.5, y: fPos.y + 0.5, z: fPos.z + 0.5 };
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
        const d = dist3(eyeLoc, fCenter);
        this.lastActionLabel = "smelt_base(" + Math.round(d) + "m)";

        if (d > 4.6) {
            if (Main.currentTick - this.lastSmeltNavTick >= 25) {
                this.lastSmeltNavTick = Main.currentTick;
                const stand = this.findStandSpotNear(dim, fPos, bLoc.y);
                const ok = stand
                    ? this.navigateSmart(dim, stand.x, stand.z, stand.y, 1.0, false)
                    : this.navigateSmart(dim, fCenter.x, fCenter.z, bLoc.y, 1.0, false);
                if (!ok) {
                    this.blacklistBlock(fPos, 40);
                    this.smeltTargetPos = null;
                    this.setMode("free", this.targetPlayer, 0, "all", false);
                }
            }
            return;
        }

        try {
            this.bot.stopMoving();
            this.bot.lookAtBlock(fPos);
            const done = this.runSmeltAtFurnace(dim, fCenter, this.storeChestFilter || "all");
            if (done === 0) {
                this.notify("§e[Furnace] Tidak ada bahan mentah atau bahan bakar (coal/kayu) di tas untuk dilebur.");
            }
        } catch {}
        this.smeltTargetPos = null;
        if (this.planQueue.length > 0) this.advancePlan(true);
        else this.setMode("free", this.targetPlayer, 0, "all", false);
    },

    // Item bawaan wajib: tepat 1 stack rapi (64) Enchanted Golden Apple agar Ahmad tidak mati konyol!
    ensureStarterGapple(forceFull = false) {
        if (!this.isOnline()) return;
        try {
            const container = this.bot.getComponent("minecraft:inventory")?.container;
            if (!container) return;

            let firstSlot = -1;
            let total = 0;
            const extraSlots = [];
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && it.typeId === "minecraft:enchanted_golden_apple") {
                    if (firstSlot < 0) firstSlot = i;
                    else extraSlots.push(i);
                    total += it.amount;
                }
            }

            // Gabungkan jika terpencar ke lebih dari 1 slot agar selalu tepat 1 stack rapi!
            for (const s of extraSlots) {
                try { container.setItem(s, undefined); } catch {}
            }

            if (firstSlot >= 0) {
                const desired = (forceFull || total <= 16) ? 64 : Math.min(64, total);
                const curAmt = container.getItem(firstSlot)?.amount || 0;
                if (curAmt !== desired || extraSlots.length > 0) {
                    container.setItem(firstSlot, new ItemStack("minecraft:enchanted_golden_apple", desired));
                }
                return;
            }

            // Belum punya sama sekali -> tambahkan tepat 1 stack (64)
            if (container.emptySlotsCount === 0) {
                this.declutterInventory(false);
            }
            const leftover = container.addItem(new ItemStack("minecraft:enchanted_golden_apple", 64));
            if (leftover) {
                // Jika tas masih 36/36 penuh total, taruh rapi di slot 8 (hotbar kanan)
                container.setItem(8, new ItemStack("minecraft:enchanted_golden_apple", 64));
            }
        } catch (err) {
            console.warn("[RealBotManager] ensureStarterGapple warn:", err?.message || err);
        }
    },

    saveInventorySnapshot(forceSave = false) {
        if (!this.isOnline() || !this.invRestoredAfterBoot || this.bootRestorePending) return;
        // Transactional Guard: jangan menimpa snapshot saat memegang gear sementara (Rage / Sky-Rider / Dreadnought / Resync)
        if (!forceSave && (this.rageModeActive || this.elytraActive || this.skyRiderGhastActive || this.destrGhastActive || this.resyncInProgress)) return;
        try {
            const container = this.bot.getComponent("minecraft:inventory")?.container;
            const equippable = this.bot.getComponent("minecraft:equippable");
            if (!container) return;
            const packItem = (it) => {
                let dmg = 0;
                try { dmg = it.getComponent("minecraft:durability")?.damage || 0; } catch {}
                let encs = null;
                try {
                    const ec = it.getComponent("minecraft:enchantable");
                    const list = ec?.getEnchantments?.() || [];
                    if (list.length > 0) {
                        encs = list
                            .map((e) => [String(e.type?.id || "").replace("minecraft:", ""), Number(e.level) || 1])
                            .filter((x) => x[0]);
                    }
                } catch {}
                if (encs && encs.length > 0) return [it.typeId, it.amount, dmg, encs];
                return dmg > 0 ? [it.typeId, it.amount, dmg] : [it.typeId, it.amount];
            };
            const items = [];
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (!it) continue;
                if (it.typeId.includes("onboarding_book") || it.typeId.includes("admin_tool")) continue;
                items.push([i, ...packItem(it)]);
            }
            const eq = {};
            if (equippable) {
                const slots = [
                    ["H", EquipmentSlot.Head], ["C", EquipmentSlot.Chest],
                    ["L", EquipmentSlot.Legs], ["F", EquipmentSlot.Feet],
                    ["O", EquipmentSlot.Offhand]
                ];
                for (const [k, s] of slots) {
                    const it = equippable.getEquipment(s);
                    if (it) eq[k] = packItem(it);
                }
            }
            // Jangan timpa save lama jika tas kosong total tanpa armor (misal sesaat setelah mati sebelum respawn selesai)
            if (items.length === 0 && Object.keys(eq).length === 0) return;

            const saveKey = this.getInvSaveKey(false);
            const bkKey = this.getInvSaveKey(true);
            const newScore = items.length + Object.keys(eq).length * 2;
            const prevRaw = world.getDynamicProperty(saveKey);
            if (!forceSave && typeof prevRaw === "string" && prevRaw.length > 20) {
                try {
                    const prevData = JSON.parse(prevRaw);
                    const prevScore = (Array.isArray(prevData?.items) ? prevData.items.length : 0)
                        + (prevData?.eq ? Object.keys(prevData.eq).length * 2 : 0);
                    // Anti-Wipe Guard: jika tiba-tiba isi tas anjlok >70% di luar mode setor chest/drop/mati -> jangan rusak backup utama!
                    const intentionalDrop = this.mode === "store_chest" || this.mode === "drop_loot" || (Main.currentTick - (this.lastDeathTick || 0) < 200);
                    if (!intentionalDrop && prevScore >= 8 && newScore <= Math.max(2, Math.floor(prevScore * 0.25))) {
                        console.warn("[RealBotManager] Anti-Wipe Guard: blokir saveInventorySnapshot mendadak (" + prevScore + " -> " + newScore + ").");
                        return;
                    }
                    // Rotasi 2-Slot Ring Backup: simpan versi sehat sebelumnya ke slot cadangan sebelum menimpa utama
                    if (prevScore >= 3 && prevRaw.length <= 24000) {
                        world.setDynamicProperty(bkKey, prevRaw);
                    }
                } catch {}
            }

            const payload = JSON.stringify({ v: 3, t: Main.currentTick, items, eq });
            if (payload.length <= 24000) {
                world.setDynamicProperty(saveKey, payload);
            }
        } catch {}
    },

    restoreInventorySnapshot(forceOnBoot = false) {
        if (!this.isOnline()) return;
        try {
            const parseValidSnapshot = (propKey) => {
                const raw = world.getDynamicProperty(propKey);
                if (typeof raw !== "string" || !raw) return null;
                try {
                    const d = JSON.parse(raw);
                    const cnt = (Array.isArray(d?.items) ? d.items.length : 0) + (d?.eq ? Object.keys(d.eq).length : 0);
                    if (cnt > 0) return { data: d, source: propKey };
                } catch {}
                return null;
            };
            const snap = parseValidSnapshot(this.getInvSaveKey(false)) || parseValidSnapshot(this.getInvSaveKey(true));
            if (!snap) return;
            const data = snap.data;
            const container = this.bot.getComponent("minecraft:inventory")?.container;
            const equippable = this.bot.getComponent("minecraft:equippable");
            if (!container) return;

            // Cek apakah Ahmad sudah punya gear asli (bukan cuma gapple/onboarding_book bawaan spawn baru!)
            if (!forceOnBoot) {
                let hasRealGear = false;
                for (let i = 0; i < container.size; i++) {
                    const it = container.getItem(i);
                    if (!it) continue;
                    const id = it.typeId.toLowerCase();
                    if (id !== "minecraft:enchanted_golden_apple" && !id.includes("onboarding_book") && !id.includes("admin_tool")) {
                        hasRealGear = true;
                        break;
                    }
                }
                if (hasRealGear) return;
            }

            const buildStack = (id, amt, dmg = 0, encs = null) => {
                const st = new ItemStack(id, Math.max(1, Math.min(64, Number(amt) || 1)));
                if (dmg > 0) {
                    try {
                        const dur = st.getComponent("minecraft:durability");
                        if (dur) dur.damage = Math.min(dur.maxDurability - 1, Math.max(0, Number(dmg) || 0));
                    } catch {}
                }
                if (Array.isArray(encs) && encs.length > 0) {
                    try {
                        const ec = st.getComponent("minecraft:enchantable");
                        if (ec) {
                            for (const pair of encs) {
                                if (!Array.isArray(pair) || !pair[0]) continue;
                                const et = EnchantmentTypes.get(String(pair[0]));
                                if (et) {
                                    const lvl = Math.max(1, Math.min(et.maxLevel || 5, Number(pair[1]) || 1));
                                    try { ec.addEnchantment({ type: et, level: lvl }); } catch {}
                                }
                            }
                        }
                    } catch {}
                }
                return st;
            };

            // Bersihkan slot sementara (misal onboarding_book / gapple duplikat) sebelum menaruh snapshot asli
            for (let i = 0; i < container.size; i++) {
                try { container.setItem(i, undefined); } catch {}
            }

            let restoredCount = 0;
            if (Array.isArray(data.items)) {
                for (const entry of data.items) {
                    try {
                        if ((data.v === 2 || data.v === 3) && typeof entry[0] === "number") {
                            const [slotIdx, id, amt, dmg, encs] = entry;
                            const st = buildStack(id, amt, dmg || 0, encs || null);
                            if (slotIdx >= 0 && slotIdx < container.size) container.setItem(slotIdx, st);
                            else container.addItem(st);
                        } else {
                            const [id, amt, dmg, encs] = entry;
                            container.addItem(buildStack(id, amt, dmg || 0, encs || null));
                        }
                        restoredCount++;
                    } catch {}
                }
            }
            if (equippable && data.eq) {
                const slotMap = {
                    H: EquipmentSlot.Head, C: EquipmentSlot.Chest,
                    L: EquipmentSlot.Legs, F: EquipmentSlot.Feet, O: EquipmentSlot.Offhand
                };
                for (const [k, slot] of Object.entries(slotMap)) {
                    const entry = data.eq[k];
                    if (entry && entry[0]) {
                        try {
                            equippable.setEquipment(slot, buildStack(entry[0], entry[1], entry[2] || 0, entry[3] || null));
                            restoredCount++;
                        } catch {}
                    }
                }
            }
            if (restoredCount > 0) {
                console.warn("[RealBotManager] Restored " + restoredCount + " saved stacks/armor/offhand (" + snap.source + ", v" + (data.v || 1) + ") for " + this.getBotName() + "!");
            }
        } catch (err) {
            console.warn("[RealBotManager] restoreInv warn:", err?.message || err);
        }
    }
};
