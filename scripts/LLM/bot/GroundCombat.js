// GroundCombat: melee fighting, shield blocking, auto-eat, anti-creeper knockback, and Warden cave kiting.
import { BlockVolume, EquipmentSlot, system, world } from "@minecraft/server";
import EnemyData from "Data/EnemyData";
import WarManager from "LLM/WarManager";
import {
    HOSTILE_TYPES,
    NEUTRAL_UNPROVOKED,
    ANIMAL_TYPES,
    FOOD_KEYWORDS,
    EMERGENCY_FOOD_KEYWORDS,
    ORE_TARGETS,
    LOG_TYPES,
    JUNK_ITEMS,
    CHEST_BLOCK_TYPES,
    getValidDoorBlockTypes,
    dist3
} from "LLM/bot/BotConstants";

export const GroundCombat = {
    // MODE BODYGUARD CO-OP: kawal ketat player (jarak 3.5-6.5m di belakang/samping, tidak mengganggu crosshair mining), pasang obor di gua gelap, & prioritas habisi ancaman!
    tickBodyguardMode(dim, bLoc) {
        const p = this.targetPlayer;
        if (!p?.isValid) {
            this.setMode("free", null, 0, "all", false);
            return;
        }
        const pLoc = p.location;
        const d = dist3(bLoc, pLoc);
        this.lastActionLabel = "bodyguard(" + Math.round(d) + "m)";
        this.idleTicks = 0;

        const playerRiding = !!p.getComponent("minecraft:riding");
        const hardTpDist = playerRiding ? 90 : 65;
        if (d > hardTpDist) {
            this.teleportToPlayer(p);
            return;
        }
        // WINGMAN HAPPY GHAST & HORSE COMPANION (Bodyguard): ikut naik Happy Ghast jika player terbang Elytra, atau berkuda sinkron jika player berkuda/lari jauh!
        if (p.isGliding && this.startGhastTravelTo(dim, bLoc, pLoc.x, pLoc.y, pLoc.z, p.name, p, false, false)) {
            return;
        }
        if (!p.isGliding && (d >= 24 || (playerRiding && d >= 6.5)) && this.startTravelHorseTo(dim, bLoc, pLoc.x, pLoc.z, p.name, p)) {
            return;
        }
        // Jika sempat terpisah jauh atau beda lantai > 6.5 blok (ketika tidak berkuda) -> TP Ender Pearl terverifikasi aman ke dekat player!
        const pearlLim = playerRiding ? 34.0 : 24.0;
        if ((d > pearlLim || (d > 14.0 && Math.abs(bLoc.y - pLoc.y) > 6.5)) && this.tryBodyguardPearlRecall(dim, bLoc, p, this.guardPriorityThreat, false)) {
            return;
        }

        // CO-OP WORK ASSIST (Bodyguard): saat aman (0 ancaman prioritas) & player sedang tebang kayu/tambang ore di dekat bot -> bantu kerja!
        if (!this.guardPriorityThreat && !playerRiding && !p.isGliding && d <= 15.0 && this.tryCoopAssistWork?.(dim, bLoc, p)) {
            return;
        }

        // Jaga jarak ideal di belakang player (~4 blok) agar tidak menghalangi saat mining!
        if (d > 5.2) {
            if (Main.currentTick - this.lastFollowNavTick >= 16) {
                this.lastFollowNavTick = Main.currentTick;
                let tx = pLoc.x;
                let tz = pLoc.z;
                try {
                    const vd = p.getViewDirection();
                    if (vd) {
                        tx = pLoc.x - vd.x * 3.0;
                        tz = pLoc.z - vd.z * 3.0;
                    }
                } catch {}
                if (!this.navigateSmart(dim, tx, tz, pLoc.y, 1.0, true)) {
                    try { this.bot.navigateToEntity(p, 1.0); } catch {}
                }
            }
        } else if (d < 2.2) {
            try { this.bot.stopMoving(); } catch {}
        } else {
            try { this.bot.stopMoving(); } catch {}
        }
    },

    // MODE GUARD BASE: patroli radius 12-16 blok di sekitar Base permanen untuk melindungi rumah/chest dari creeper & mob!
    tickGuardBaseMode(dim, bLoc) {
        const post = this.guardPostLoc || this.homeLocation;
        if (!post) {
            this.guardPostLoc = { x: Math.floor(bLoc.x), y: Math.floor(bLoc.y), z: Math.floor(bLoc.z) };
            return;
        }
        const distFromPost = Math.hypot(bLoc.x - post.x, bLoc.z - post.z);
        this.lastActionLabel = "guard_base(" + Math.round(distFromPost) + "m)";
        this.idleTicks = 0;

        // Jika tadi otomatis berjaga malam di Base & sekarang sudah pagi -> kembali lanjut survival bebas!
        if (this.autoNightGuard) {
            const tod = world.getTimeOfDay();
            if (tod < 12000 || tod > 23300) {
                this.autoNightGuard = false;
                this.notify("§e[Pagi] §5" + this.getBotName() + " §fsudah pagi — lanjut survival bebas!");
                this.setMode("free", this.targetPlayer, 0, "all", false);
                return;
            }
        }

        if (bLoc.y < post.y - 3 && this.digStaircaseUp(dim, bLoc, post.x, post.z, post.y)) {
            return;
        }
        if (distFromPost > 22) {
            this.trySmartTravelToward(dim, bLoc, post.x, post.y ?? 64, post.z, "Pos Base");
            return;
        }
        if (Main.currentTick - this.lastGuardNavTick >= 70) {
            this.lastGuardNavTick = Main.currentTick;
            this.guardPatrolAngle = (this.guardPatrolAngle + 1.05) % (Math.PI * 2);
            const px = post.x + Math.cos(this.guardPatrolAngle) * 11;
            const pz = post.z + Math.sin(this.guardPatrolAngle) * 11;
            this.navigateSmart(dim, px, pz, post.y, 0.95, false);
        }
    },

    // Refleks kabur HANYA saat benar-benar sekarat kritis (HP <= 4 tanpa gapple/makanan/totem/shield!)
    tryFleeDanger(dim, bLoc) {
        if (this.mode === "afk" || this.mode === "follow" || this.mode === "recover_loot") return false;
        const hpVal = this.bot.getComponent("minecraft:health")?.currentValue ?? 20;
        const hasGapple = this.countItems((id) => id === "minecraft:enchanted_golden_apple" || id === "minecraft:golden_apple") > 0;
        if (hasGapple) return false;
        const hasFood = this.countItems((id) => FOOD_KEYWORDS.some((kw) => id.toLowerCase().includes(kw))) > 0;
        const equippable = this.bot.getComponent("minecraft:equippable");
        const offId = equippable?.getEquipment(EquipmentSlot.Offhand)?.typeId || "";
        const hasDefense = offId === "minecraft:totem_of_undying" || offId === "minecraft:shield";
        const criticalHp = this.playerCommandActive ? 4 : 5;
        if (hpVal > criticalHp || hasFood || hasDefense) return false;

        try {
            const nearby = dim.getEntities({ location: bLoc, maxDistance: 9 });
            let threatCount = 0;
            let avgX = 0, avgZ = 0;
            for (const e of nearby) {
                if (!e?.isValid || e.id === this.bot.id) continue;
                if (!HOSTILE_TYPES.has(e.typeId)) continue;
                if (Math.abs(e.location.y - bLoc.y) > 4.0) continue;
                if (!this.hasLineOfSightToEntity(dim, bLoc, e)) continue;
                threatCount++;
                avgX += e.location.x;
                avgZ += e.location.z;
            }
            if (threatCount === 0) return false;
            if (hpVal > 7 && threatCount < 2) return false;

            avgX /= threatCount;
            avgZ /= threatCount;
            this.lastActionLabel = "flee(HP" + Math.round(hpVal) + ")";
            if (Main.currentTick - this.lastFleeNavTick >= 20) {
                this.lastFleeNavTick = Main.currentTick;
                if (this.homeLocation && Math.hypot(bLoc.x - this.homeLocation.x, bLoc.z - this.homeLocation.z) > 8) {
                    this.walkTowardPoint(dim, bLoc, this.homeLocation.x + 0.5, this.homeLocation.z + 0.5);
                } else {
                    const awayAngle = Math.atan2(bLoc.z - avgZ, bLoc.x - avgX);
                    const fx = bLoc.x + Math.cos(awayAngle) * 14;
                    const fz = bLoc.z + Math.sin(awayAngle) * 14;
                    this.walkTowardPoint(dim, bLoc, fx, fz);
                }
            }
            return true;
        } catch {
            return false;
        }
    },

    getEnvironmentPerception() {
        if (!this.isOnline()) return "offline";
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        const cx = Math.floor(bLoc.x);
        const cy = Math.floor(bLoc.y);
        const cz = Math.floor(bLoc.z);

        // 1. Cek langit terbuka vs atap tertutup (gua / ruangan)
        let openSky = true;
        let roofType = "";
        try {
            for (let dy = 2; dy <= 24; dy++) {
                const b = dim.getBlock({ x: cx, y: cy + dy, z: cz });
                if (b && !b.isAir && !this.isPassableBlock(b) && !(b.typeId || "").includes("leaves")) {
                    openSky = false;
                    roofType = b.typeId.replace("minecraft:", "");
                    break;
                }
            }
        } catch {}

        // 2. Radar blok penting dalam radius 16 horizontal x ±10 vertikal (33x21x33 = 22.869 < 32.768!)
        const minY = Math.max(-60, cy - 10);
        const maxY = Math.min(315, cy + 10);
        const vol = new BlockVolume({ x: cx - 16, y: minY, z: cz - 16 }, { x: cx + 16, y: maxY, z: cz + 16 });

        const countGroup = (types, maxCap = 60) => {
            try {
                const res = dim.getBlocks(vol, { includeTypes: types }, true);
                let cnt = 0;
                let minD = Infinity;
                for (const p of res.getBlockLocationIterator()) {
                    cnt++;
                    const d = dist3(bLoc, p);
                    if (d < minD) minD = d;
                    if (cnt >= maxCap) break;
                }
                return { cnt, minD: cnt > 0 ? Math.round(minD) : -1 };
            } catch {
                return { cnt: 0, minD: -1 };
            }
        };

        const diamond = countGroup(ORE_TARGETS.mining_diamond, 30);
        const iron = countGroup(ORE_TARGETS.mining_iron, 40);
        const coal = countGroup(ORE_TARGETS.mining_coal, 40);
        const gold = countGroup(ORE_TARGETS.mining_gold, 30);
        const copper = countGroup(ORE_TARGETS.mining_copper, 30);
        const redstone = countGroup(ORE_TARGETS.mining_redstone, 20);
        const lapis = countGroup(ORE_TARGETS.mining_lapis, 20);
        const logs = countGroup([...LOG_TYPES], 50);
        const stone = countGroup(["minecraft:stone", "minecraft:deepslate"], 60);
        const deepslate = countGroup(["minecraft:deepslate"], 40);
        const water = countGroup(["minecraft:water", "minecraft:flowing_water"], 50);
        const lava = countGroup(["minecraft:lava", "minecraft:flowing_lava"], 30);
        const chests = countGroup(CHEST_BLOCK_TYPES, 10);
        const doors = countGroup(getValidDoorBlockTypes(), 12);
        const benches = countGroup(["minecraft:crafting_table", "minecraft:furnace", "minecraft:bed", "minecraft:white_bed"], 10);
        const villageBlk = countGroup(["minecraft:bell", "minecraft:hay_block", "minecraft:composter"], 10);
        const portalBlk = countGroup(["minecraft:crying_obsidian", "minecraft:portal", "minecraft:obsidian"], 10);
        const sand = countGroup(["minecraft:sand", "minecraft:red_sand"], 40);

        // Klasifikasi lingkungan nyata (termasuk deteksi air, kepala tenggelam, & terjepit blok / kehabisan napas!)
        let inWaterNow = !!this.bot.isInWater;
        let headSubmergedNow = false;
        let suffocatingBlock = "";
        let wedgedUnderwater = false;
        try {
            const fBlk = dim.getBlock({ x: cx, y: cy, z: cz });
            const hBlk = dim.getBlock({ x: cx, y: cy + 1, z: cz });
            if (this.isWaterBlock(fBlk) || this.isWaterBlock(hBlk)) inWaterNow = true;
            if (this.isWaterBlock(hBlk)) headSubmergedNow = true;
            const headSolid = hBlk && !hBlk.isAir && !this.isPassableBlock(hBlk) && !this.isWaterBlock(hBlk);
            const feetSolid = fBlk && !fBlk.isAir && !this.isPassableBlock(fBlk) && !this.isWaterBlock(fBlk);
            if (headSolid && this.isWaterBlock(fBlk)) {
                wedgedUnderwater = true;
                suffocatingBlock = (hBlk.typeId || "block").replace("minecraft:", "");
            } else if (headSolid) {
                suffocatingBlock = (hBlk.typeId || "block").replace("minecraft:", "");
            } else if (feetSolid && !this.bot.isSwimming) {
                suffocatingBlock = (fBlk.typeId || "block").replace("minecraft:", "");
            }
        } catch {}

        const bodyAlerts = [];
        if (wedgedUnderwater) bodyAlerts.push("TERJEPIT CELAH 1-BLOK BAWAH AIR (" + suffocatingBlock + ") - KEHABISAN NAPAS!");
        else if (suffocatingBlock) bodyAlerts.push("TERJEPIT/SESAK DI DALAM BLOK (" + suffocatingBlock + ") - KEHABISAN NAPAS!");
        if (headSubmergedNow) bodyAlerts.push("KEPALA TENGGELAM DI AIR (" + Math.round((this.submergedTicks || 0) / 20) + "d, KEHABISAN NAPAS!)");
        else if (inWaterNow) bodyAlerts.push("SEDANG DI DALAM AIR!");
        else if (water.cnt > 0 && !openSky) bodyAlerts.push("Ada Air/Genangan");
        const bodyNote = bodyAlerts.length > 0 ? (" [" + bodyAlerts.join(" | ") + "]") : "";

        const inSafeZoneNow = this.isPosProtected(bLoc, dim?.id);
        let envType = "Daratan Terbuka";
        if (!openSky) {
            if (inWaterNow && (inSafeZoneNow || roofType.includes("plank") || roofType.includes("slab") || roofType.includes("wood"))) {
                envType = "Bawah Lantai Rumah/Dermaga (atap " + roofType + ")" + bodyNote;
            } else if (deepslate.cnt >= 20 || cy < 5) envType = "Gua Dalam Deepslate (atap " + roofType + ")" + bodyNote;
            else if (stone.cnt >= 25 && !inSafeZoneNow) envType = "Gua Batu (atap " + roofType + ")" + bodyNote;
            else envType = "Dalam Ruangan/Shelter (atap " + roofType + ")" + bodyNote;
        } else if (inWaterNow || water.cnt >= 40) {
            envType = "Perairan/Tepi Sungai" + bodyNote;
        } else if (logs.cnt >= 12) {
            envType = "Hutan Terbuka" + bodyNote;
        } else if (sand.cnt >= 30) {
            envType = "Gurun/Pantai" + bodyNote;
        } else if (stone.cnt >= 35) {
            envType = "Bukit/Tebing Batu" + bodyNote;
        } else {
            envType += bodyNote;
        }

        const blockParts = [];
        if (diamond.cnt > 0) blockParts.push("diamond_ore x" + diamond.cnt + "(" + diamond.minD + "m)");
        if (iron.cnt > 0) blockParts.push("iron_ore x" + iron.cnt + "(" + iron.minD + "m)");
        if (coal.cnt > 0) blockParts.push("coal_ore x" + coal.cnt + "(" + coal.minD + "m)");
        if (gold.cnt > 0) blockParts.push("gold_ore x" + gold.cnt + "(" + gold.minD + "m)");
        if (copper.cnt > 0) blockParts.push("copper_ore x" + copper.cnt);
        if (redstone.cnt > 0) blockParts.push("redstone_ore x" + redstone.cnt);
        if (lapis.cnt > 0) blockParts.push("lapis_ore x" + lapis.cnt);
        if (logs.cnt > 0) blockParts.push("pohon/log x" + logs.cnt + "(" + logs.minD + "m)");
        if (stone.cnt > 0) blockParts.push("batu terekspos");
        if (chests.cnt > 0) blockParts.push("chest x" + chests.cnt + "(" + chests.minD + "m)");
        if (doors.cnt > 0) blockParts.push("pintu x" + doors.cnt + "(" + doors.minD + "m)");
        if (inSafeZoneNow) blockParts.push("DALAM_ZONA_AMAN");
        if (benches.cnt > 0) blockParts.push("base_bench");
        if (villageBlk.cnt > 0) blockParts.push("ciri_village(" + villageBlk.minD + "m)");
        if (portalBlk.cnt > 0) blockParts.push("obsidian/portal(" + portalBlk.minD + "m)");
        if (water.cnt > 0) blockParts.push("AIR/WATER x" + water.cnt + "(" + water.minD + "m)");
        if (lava.cnt > 0) blockParts.push("BAHAYA_LAVA x" + lava.cnt + "(" + lava.minD + "m)");

        // 3. Radar entitas radius 24 blok (TETAP X-RAY, tapi bedakan musuh terlihat vs musuh di balik fullblock agar tidak panik/loop!)
        const visibleHostiles = new Map();
        const hiddenHostiles = new Map();
        const animals = new Map();
        let villagers = 0;
        let droppedItems = 0;
        try {
            const ents = dim.getEntities({ location: bLoc, maxDistance: 24 });
            for (const e of ents) {
                if (!e?.isValid || e.id === this.bot.id) continue;
                const id = e.typeId;
                if (id === "minecraft:item") { droppedItems++; continue; }
                if (id === "minecraft:villager" || id === "minecraft:villager_v2" || id === "minecraft:iron_golem") { villagers++; continue; }
                const short = id.replace("minecraft:", "");
                if (HOSTILE_TYPES.has(id)) {
                    const visible = this.hasLineOfSightToEntity(dim, bLoc, e);
                    const mapRef = visible ? visibleHostiles : hiddenHostiles;
                    mapRef.set(short, (mapRef.get(short) || 0) + 1);
                } else if (ANIMAL_TYPES.has(id)) {
                    animals.set(short, (animals.get(short) || 0) + 1);
                }
            }
        } catch {}

        const entParts = [];
        if (visibleHostiles.size > 0) entParts.push("musuh_terlihat:[" + [...visibleHostiles.entries()].slice(0, 4).map(([k, v]) => k + "x" + v).join(",") + "]");
        if (hiddenHostiles.size > 0) entParts.push("musuh_balik_tembok(aman):[" + [...hiddenHostiles.entries()].slice(0, 4).map(([k, v]) => k + "x" + v).join(",") + "]");
        if (animals.size > 0) entParts.push("hewan:[" + [...animals.entries()].slice(0, 4).map(([k, v]) => k + "x" + v).join(",") + "]");
        if (villagers > 0) entParts.push("villager x" + villagers);
        if (droppedItems > 0) entParts.push("item_jatuh x" + droppedItems);

        const usedSlots = this.countUsedSlots();
        const homeInfo = this.homeLocation
            ? "X:" + this.homeLocation.x + " Z:" + this.homeLocation.z + "(" + Math.round(Math.hypot(bLoc.x - this.homeLocation.x, bLoc.z - this.homeLocation.z)) + "m)"
            : "belum_diset";

        const equippable = this.bot.getComponent("minecraft:equippable");
        const offhand = equippable?.getEquipment(EquipmentSlot.Offhand)?.typeId?.replace("minecraft:", "") || "kosong";

        const prog = this.getProgressionInfo();
        const haulTxt = this.haulConfig ? (" | SiklusHaul:" + this.haulConfig.mineMode + "(" + this.haulConfig.phase + ",#" + this.haulConfig.cyclesDone + ")") : "";

        return "Lingkungan: " + envType + " (Y:" + cy + ", " + (openSky ? "langit_terbuka" : "bawah_atap") + ")"
            + " | Progres: " + prog.stage + " (" + prog.note + ")"
            + " | Blok16m: " + (blockParts.length > 0 ? blockParts.join(", ") : "kosong/tanah")
            + " | Entitas24m: " + (entParts.length > 0 ? entParts.join(", ") : "sepi")
            + " | SlotTas: " + usedSlots + "/36 | PickTier:" + this.getPickaxeTier() + " | Offhand:" + offhand
            + " | Base:" + homeInfo + haulTxt
            + " | EventTerakhir: " + this.getRecentEventsSummary();
    },

    // WATCHDOG REALTIME (tiap 5 detik): pantau anomali lapangan & picu otak LLM secara event-driven — TIDAK PERNAH MENIMPA PERINTAH PLAYER!
    runWatchdog(dim, bLoc) {
        if (Main.currentTick - this.lastWatchdogTick < 100) return;
        this.lastWatchdogTick = Main.currentTick;
        if (!this.urgentThinkCallback) return;
        if (Main.currentTick - this.lastWatchdogUrgentTick < 700) return; // maks 1x per 35 detik

        // PRIORITAS MUTLAK: jika tugas datang dari player (misal Bereake), sedang bersihkan musuh, atau sedang aktif menggali terowongan tambang -> DILARANG membatalkan!
        if (this.playerCommandActive || this.clearingThreatsActive || this.deepMiningActive || this.surfaceShaftAnchor) return;

        // Hormati juga mode khusus yang sedang berjalan
        const userProtected = this.mode === "afk" || this.mode === "follow" || this.mode === "build"
            || this.mode === "find_structure" || this.mode === "goto" || this.mode === "recover_loot"
            || this.mode === "store_chest" || this.mode === "fetch_chest" || this.mode === "smelt_base"
            || this.mode === "surface" || this.mode === "bodyguard" || this.mode === "guard_base"
            || this.mode === "farm" || this.mode === "haul_return" || this.mode === "haul_goback" || this.mode === "go_home" || this.mode === "milestone_return";
        if (userProtected) return;

        let anomaly = null;
        if (this.mode !== "free" && this.noBlockTicks >= 420) {
            anomaly = "20 detik tidak menemukan blok target untuk " + this.mode + " di area sekitar";
            this.recordEvent("buntu: " + this.mode + " tak ketemu");
            this.noBlockTicks = 0;
            this.setMode("free", this.targetPlayer, 0, "all", false);
        } else if (this.mode === "free" && this.countUsedSlots() >= 28) {
            anomaly = "tas hampir penuh (" + this.countUsedSlots() + "/36)";
        }

        if (anomaly) {
            this.lastWatchdogUrgentTick = Main.currentTick;
            try {
                this.urgentThinkCallback(anomaly);
            } catch {}
        }
    },

    getFoodStats(typeId) {
        const id = (typeId || "").toLowerCase();
        if (id.includes("enchanted_golden_apple")) return { hunger: 4, heal: 12 };
        if (id.includes("golden_apple")) return { hunger: 4, heal: 8 };
        if (id.includes("cooked_beef") || id.includes("cooked_porkchop") || id.includes("pumpkin_pie")) return { hunger: 8, heal: 6 };
        if (id.includes("cooked_mutton") || id.includes("cooked_salmon") || id.includes("golden_carrot")) return { hunger: 6, heal: 5 };
        if (id.includes("cooked_chicken") || id.includes("cooked_cod") || id.includes("bread") || id.includes("baked_potato")) return { hunger: 5, heal: 4 };
        if (id.includes("apple") || id.includes("carrot") || id.includes("sweet_berries") || id.includes("melon")) return { hunger: 3, heal: 3 };
        return { hunger: 3, heal: 2 };
    },

    applyFoodEffects(foodId) {
        const id = (foodId || "").toLowerCase();
        if (id.includes("enchanted_golden_apple")) {
            try { this.bot.addEffect("regeneration", 600, { amplifier: 1, showParticles: true }); } catch {}
            try { this.bot.addEffect("absorption", 2400, { amplifier: 3, showParticles: true }); } catch {}
            try { this.bot.addEffect("resistance", 6000, { amplifier: 0, showParticles: true }); } catch {}
            try { this.bot.addEffect("fire_resistance", 6000, { amplifier: 0, showParticles: true }); } catch {}
        } else if (id.includes("golden_apple")) {
            try { this.bot.addEffect("regeneration", 100, { amplifier: 1, showParticles: true }); } catch {}
            try { this.bot.addEffect("absorption", 2400, { amplifier: 0, showParticles: true }); } catch {}
        }
    },

    tryAutoEat() {
        if (!this.isOnline()) return false;

        if (Main.currentTick < this.eatingUntilTick) {
            this.lastActionLabel = "eating";
            if (this.mode !== "free" && this.mode !== "afk") {
                this.idleTicks = 0;
                if (this.modeExpiresTick > 0) this.modeExpiresTick += 10;
            }
            // ANTI-PATUNG DEPAN RAVAGER / CREEPER / MUSUH BERBAHAYA: saat mengunyah makanan di darat, tetap mundur cerdas agar tidak ditubruk!
            if (!this.isAirCombatActive() && !this.skyRiderGhastActive && !this.destrGhastActive && !this.cavalryActive && !this.aquaticCombatActive) {
                try {
                    const dim = this.bot.dimension || overworld;
                    const bLoc = this.bot.location;
                    const nearby = dim.getEntities({ location: bLoc, maxDistance: 7.5 });
                    let nearestThreat = null, bestTd = Infinity;
                    for (const e of nearby) {
                        if (!e?.isValid || e.id === this.bot.id) continue;
                        const id = e.typeId;
                        if (id !== "minecraft:creeper" && id !== "minecraft:ravager" && id !== "minecraft:vindicator"
                            && id !== "minecraft:piglin_brute" && id !== "minecraft:wither_skeleton" && id !== "minecraft:warden") continue;
                        const td = dist3(bLoc, e.location);
                        if (td < bestTd) { bestTd = td; nearestThreat = e; }
                    }
                    if (nearestThreat) {
                        const ret = this.computeSmartRetreatSpot(dim, bLoc, nearestThreat.location, 6.5);
                        if (ret.spot) {
                            this.bot.moveToLocation(ret.spot, { speed: 1.0 });
                        }
                    }
                } catch {}
            }
            return true;
        }
        if (this.eatingFoodId) {
            const foodId = this.eatingFoodId;
            const beforeCount = this.eatingBeforeCount;
            this.eatingFoodId = null;
            this.eatingBeforeCount = 0;
            try { this.bot.stopUsingItem(); } catch {}

            const afterCount = this.countItems((id) => id === foodId);
            const stats = this.getFoodStats(foodId);
            const hp = this.bot.getComponent("minecraft:health");
            const hunger = this.bot.getComponent("minecraft:player.hunger");

            if (afterCount >= beforeCount) {
                if (this.consumeItems((id) => id === foodId, 1)) {
                    if (hunger) {
                        try { hunger.setCurrentValue(Math.min(hunger.effectiveMax, hunger.currentValue + stats.hunger)); } catch {}
                    }
                    if (hp && hp.currentValue < hp.effectiveMax) {
                        try { hp.setCurrentValue(Math.min(hp.effectiveMax, hp.currentValue + stats.heal)); } catch {}
                    }
                    this.applyFoodEffects(foodId);
                    try { this.bot.dimension.playSound("random.burp", this.bot.location); } catch {}
                }
            } else {
                if (hp && hp.currentValue < hp.effectiveMax) {
                    try { hp.setCurrentValue(Math.min(hp.effectiveMax, hp.currentValue + Math.ceil(stats.heal / 2))); } catch {}
                }
                this.applyFoodEffects(foodId);
            }
            return false;
        }

        const hp = this.bot.getComponent("minecraft:health");
        const hunger = this.bot.getComponent("minecraft:player.hunger");
        const hpVal = hp?.currentValue ?? 20;
        const maxHp = hp?.effectiveMax ?? 20;

        // Cek apakah ada creeper dekat (<=6.5m) atau gerombolan musuh agresif (abaikan mob netral!)
        let hostileCount = 0;
        let hasCloseCreeper = false;
        try {
            const dim = this.bot.dimension || overworld;
            const bLoc = this.bot.location;
            const nearby = dim.getEntities({ location: bLoc, maxDistance: 10 });
            for (const e of nearby) {
                if (!e?.isValid || e.id === this.bot.id) continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                if (!HOSTILE_TYPES.has(e.typeId) && !e.hasTag(EnemyData.EnemyTag)) continue;
                if (Math.abs(e.location.y - bLoc.y) > 4.5) continue;
                if (!this.hasLineOfSightToEntity(dim, bLoc, e)) continue;
                hostileCount++;
                if (e.typeId === "minecraft:creeper" && dist3(bLoc, e.location) <= 6.5) hasCloseCreeper = true;
            }
        } catch {}

        let hasAbsorption = false;
        let hasBadEffect = false;
        try {
            hasAbsorption = !!this.bot.getEffect("absorption");
            hasBadEffect = !!this.bot.getEffect("poison") || !!this.bot.getEffect("wither");
        } catch {}
        const hasGapple = this.countItems((id) => id === "minecraft:enchanted_golden_apple" || id === "minecraft:golden_apple") > 0;

        // HEMAT GAPPLE: pakai makanan biasa dulu saat HP > 10; untuk Creeper jangan panik makan Gapple saat HP masih tinggi (> 14)!
        const emergencyDanger = hpVal <= 10
            || hasBadEffect
            || (hpVal <= 13 && hostileCount >= 2)
            || (hasGapple && !hasAbsorption && hasCloseCreeper && hpVal <= 14);
        const cooldown = emergencyDanger ? 20 : 50;
        if (Main.currentTick - this.lastEatTick < cooldown) return false;

        const needFood = emergencyDanger || (hpVal < maxHp - 2) || (hunger && hunger.currentValue < 16);
        if (!needFood) return false;

        // Untuk kebutuhan makan non-darurat, utamakan makanan biasa (steak/daging/roti) — jangan buang gapple kecuali HP <= 12!
        const nonGappleKeywords = FOOD_KEYWORDS.filter((kw) => !kw.includes("golden_apple"));
        let slot = this.selectBestItem(emergencyDanger ? EMERGENCY_FOOD_KEYWORDS : nonGappleKeywords);
        if (slot < 0 && (emergencyDanger || hpVal <= 12 || (hunger && hunger.currentValue <= 8))) {
            slot = this.selectBestItem(EMERGENCY_FOOD_KEYWORDS);
        }
        if (slot < 0) return false;
        const container = this.bot.getComponent("minecraft:inventory")?.container;
        const foodItem = container?.getItem(slot);
        if (!foodItem) return false;

        // MAKAN DI UDARA / BAWAH AIR (ANTI-TURUN MENDADAK!): saat naik Sky-Rider/Dreadnought Ghast atau duel Aquatic, langsung konsumsi Gapple/makanan tanpa batal tempur!
        if (this.isAirCombatActive() || this.skyRiderGhastActive || this.destrGhastActive || this.aquaticCombatActive) {
            const foodId = foodItem.typeId;
            if (this.consumeItems((id) => id === foodId, 1)) {
                this.lastEatTick = Main.currentTick;
                const stats = this.getFoodStats(foodId);
                if (hunger) {
                    try { hunger.setCurrentValue(Math.min(hunger.effectiveMax, hunger.currentValue + stats.hunger)); } catch {}
                }
                if (hp && hp.currentValue < hp.effectiveMax) {
                    try { hp.setCurrentValue(Math.min(hp.effectiveMax, hp.currentValue + stats.heal)); } catch {}
                }
                this.applyFoodEffects(foodId);
                try { this.bot.dimension.playSound("random.burp", this.bot.location); } catch {}
            }
            return false; // Tetap lanjutkan terbang 20Hz tanpa mendarat!
        }

        this.lastEatTick = Main.currentTick;
        this.eatingFoodId = foodItem.typeId;
        this.eatingBeforeCount = this.countItems((id) => id === foodItem.typeId);
        this.eatingUntilTick = Main.currentTick + 34;
        this.lastActionLabel = "eating";
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        try {
            this.bot.stopBreakingBlock();
            this.breakingLoc = null;
            this.footholdBreakLoc = null;
            this.bot.useItemInSlot(slot);
            this.bot.dimension.playSound("random.eat", this.bot.location);
        } catch {}
        return true;
    },

    // Cek Line-of-Sight nyata: jika musuh berada di balik full-block padat / tidak terlihat -> jangan dilawan (tapi radar X-Ray tetap tahu posisinya!)
    hasLineOfSightToEntity(dim, fromLoc, entity) {
        if (!dim || !fromLoc || !entity?.isValid) return false;
        try {
            const eLoc = entity.location;
            const eye = { x: fromLoc.x, y: fromLoc.y + 1.55, z: fromLoc.z };
            const testOffsets = [1.0, 1.5, 0.45];
            for (const yOff of testOffsets) {
                const tx = eLoc.x;
                const ty = eLoc.y + yOff;
                const tz = eLoc.z;
                const dx = tx - eye.x;
                const dy = ty - eye.y;
                const dz = tz - eye.z;
                const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (dist <= 1.35) return true;
                const hit = dim.getBlockFromRay(eye, { x: dx / dist, y: dy / dist, z: dz / dist }, {
                    maxDistance: Math.max(0.5, dist - 0.35),
                    includePassableBlocks: false,
                    includeLiquidBlocks: false
                });
                const hb = hit?.block;
                if (!hb || hb.isAir || this.isPassableBlock(hb)) {
                    return true;
                }
                const hid = (hb.typeId || "").toLowerCase();
                // Blok transparan/non-fullblock (daun, pagar, kaca, pintu, slab) tidak dianggap tembok tertutup rapat
                if (hid.includes("leaves") || hid.includes("glass") || hid.includes("fence") || hid.includes("bars") || hid.includes("door")) {
                    return true;
                }
            }
            return false;
        } catch {
            return true;
        }
    },

    hasEquippedShield() {
        if (!this.isOnline()) return false;
        try {
            const eq = this.bot.getComponent("minecraft:equippable");
            const off = eq?.getEquipment(EquipmentSlot.Offhand)?.typeId || "";
            if (off === "minecraft:shield") return true;
            const main = eq?.getEquipment(EquipmentSlot.Mainhand)?.typeId || "";
            if (main === "minecraft:shield") return true;
        } catch {}
        return false;
    },

    // Di Minecraft Bedrock, mengangkat Shield dilakukan lewat sneak (isSneaking = true) sambil menghadap sumber ancaman!
    setShieldBlocking(active, faceTarget = null) {
        if (!this.isOnline()) {
            this.shieldBlockingActive = false;
            return;
        }
        const shouldBlock = !!active && !this.bot.isInWater && !this.eatingFoodId && !this.rangedDrawing;
        try {
            if (shouldBlock) {
                if (faceTarget?.isValid) this.bot.lookAtEntity(faceTarget);
                if (!this.shieldBlockingActive || !this.bot.isSneaking) {
                    this.bot.isSneaking = true;
                }
                this.shieldBlockingActive = true;
            } else if (this.shieldBlockingActive || this.bot.isSneaking) {
                this.bot.isSneaking = false;
                this.shieldBlockingActive = false;
            }
        } catch {
            this.shieldBlockingActive = false;
        }
    },

    // Hitung titik mundur ANTI-MENTOK TEMBOK: coba lurus belakang, kalau buntu belok serong +-35°/+-65°/+-95°!
    computeSmartRetreatSpot(dim, bLoc, threatLoc, retreatDist = 5.5) {
        const dx = bLoc.x - threatLoc.x;
        const dz = bLoc.z - threatLoc.z;
        const baseAngle = Math.atan2(dz, dx);
        const fy = Math.floor(bLoc.y);
        const angles = [0, 0.62, -0.62, 1.13, -1.13, 1.65, -1.65];

        for (const offset of angles) {
            const ang = baseAngle + offset;
            const ux = Math.cos(ang);
            const uz = Math.sin(ang);
            let blockedMid = false;
            // Cek jarak 1.5m dan 3.0m apakah menabrak tembok/jurang/lava
            for (const step of [1.5, 3.0]) {
                const cx = Math.floor(bLoc.x + ux * step);
                const cz = Math.floor(bLoc.z + uz * step);
                const gy = this.findGroundY(dim, cx, cz, fy, false);
                if (gy === null || Math.abs(gy - fy) > 1 || this.hasAdjacentLava(dim, { x: cx, y: gy, z: cz }) || this.isPitTrapSpot(dim, cx, gy, cz)) {
                    blockedMid = true;
                    break;
                }
            }
            if (!blockedMid) {
                const tx = bLoc.x + ux * retreatDist;
                const tz = bLoc.z + uz * retreatDist;
                const gy = this.findGroundY(dim, Math.floor(tx), Math.floor(tz), fy, false);
                return { spot: { x: tx, y: gy !== null ? gy : bLoc.y, z: tz }, cornered: false };
            }
        }
        return { spot: null, cornered: true };
    },

    // PROTOKOL KHUSUS ANTI-WARDEN & BOSS WITHER:
    // Throw a vanilla Snowball off to the side/behind the Warden so its blind vibration AI investigates the decoy instead of chasing Ahmad.
    tryWardenSnowballDecoy(dim, bLoc, warden, isPeaceStealth = false) {
        if (!this.isOnline() || !dim || !warden?.isValid || this.bot.isInWater) return false;
        const now = Main.currentTick;
        const cd = isPeaceStealth ? 90 : 110;
        if (now - (this.lastWardenSnowballTick || 0) < cd) return false;
        const wLoc = warden.location;
        const d = dist3(bLoc, wLoc);
        if (d > 22.0) return false;

        // Aim 10m perpendicular/behind Warden (away from Ahmad) to pull Warden off our path.
        const dx = wLoc.x - bLoc.x, dz = wLoc.z - bLoc.z;
        const h = Math.hypot(dx, dz) || 1;
        const ux = dx / h, uz = dz / h;
        const sideSign = ((this.wardenDecoySide || 1) * -1);
        this.wardenDecoySide = sideSign;
        const decoyPt = {
            x: wLoc.x + ux * 6.0 + (-uz * sideSign) * 9.5,
            y: wLoc.y + 0.5,
            z: wLoc.z + uz * 6.0 + (ux * sideSign) * 9.5
        };

        let eyePos = null;
        try {
            const hl = this.bot?.getHeadLocation?.();
            if (hl && Number.isFinite(hl.x)) eyePos = hl;
        } catch {}
        const eye = eyePos || { x: bLoc.x, y: bLoc.y + 1.55, z: bLoc.z };
        const sdx = decoyPt.x - eye.x, sdy = (decoyPt.y + 2.2) - eye.y, sdz = decoyPt.z - eye.z;
        const slen = Math.sqrt(sdx * sdx + sdy * sdy + sdz * sdz) || 1;
        const vx = (sdx / slen) * 1.65, vy = (sdy / slen) * 1.65, vz = (sdz / slen) * 1.65;
        const spawnPos = { x: eye.x + (sdx / slen) * 1.1, y: eye.y + (sdy / slen) * 1.1, z: eye.z + (sdz / slen) * 1.1 };

        try {
            const sb = dim.spawnEntity("minecraft:snowball", spawnPos);
            const proj = sb.getComponent("minecraft:projectile");
            if (proj) {
                proj.owner = this.bot;
                proj.shoot({ x: vx, y: vy, z: vz });
                this.lastWardenSnowballTick = now;
                this.wardenDistractedUntilTick = now + 75;
                try { dim.playSound("random.bow", bLoc); } catch {}
                this.lastActionLabel = isPeaceStealth ? "peace_snowball_decoy" : "warden_snowball_decoy";
                return true;
            }
            try { sb.remove(); } catch {}
        } catch {}
        return false;
    },

    // STEADY / AGRESIF: find a safe high-ground ledge (+5..10 blocks above Warden, 15..24m away) to hold and snipe without cat-and-mouse kiting.
    tryWardenHighGroundHold(dim, bLoc, warden, ownerLoc = null) {
        if (!this.isOnline() || !dim || !warden?.isValid || this.bot.isInWater) return false;
        const now = Main.currentTick;
        if (now - (this.lastWardenHighGroundTick || 0) < 180) return false;
        const wLoc = warden.location;
        if (bLoc.y - wLoc.y >= 4.5 && dist3(bLoc, wLoc) >= 14.0) return false; // already holding high ground!

        const baseAng = Math.atan2(bLoc.z - wLoc.z, bLoc.x - wLoc.x);
        const wY = Math.floor(wLoc.y);
        let bestSpot = null;
        let bestScore = Infinity;
        for (const r of [16, 20]) {
            for (const off of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6]) {
                const ang = baseAng + off;
                const cx = Math.floor(wLoc.x + Math.cos(ang) * r);
                const cz = Math.floor(wLoc.z + Math.sin(ang) * r);
                const gy = this.findGroundY(dim, cx, cz, wY + 8, false);
                if (gy === null || gy < wY + 5 || gy > wY + 12) continue;
                if (!this.isSafePearlLandingSpot(dim, cx, gy, cz)) continue;
                const cand = { x: cx + 0.5, y: gy, z: cz + 0.5 };
                if (this.hasAdjacentLava(dim, cand)) continue;
                if (ownerLoc && dist3(cand, ownerLoc) > 14.0) continue;
                if (!this.hasClearArrowShot(dim, cand, warden)) continue;
                const sc = dist3(bLoc, cand);
                if (sc < bestScore) { bestScore = sc; bestSpot = cand; }
            }
        }
        if (!bestSpot) return false;

        this.lastWardenHighGroundTick = now;
        this.lastActionLabel = "warden_highground_hold";
        try {
            this.bot.teleport(bestSpot, { dimension: dim });
            try { dim.playSound("mob.endermen.portal", bestSpot); } catch {}
            try { dim.spawnParticle("minecraft:portal_directional", { x: bestSpot.x, y: bestSpot.y + 1.0, z: bestSpot.z }); } catch {}
            return true;
        } catch {
            return false;
        }
    },

    // STEADY / AGRESIF / INDOOR NIGHTMARE: Wind-Charge Sky-Launch -> Heavy Mace Smash onto Warden's head, then immediate disengage back to safe range!
    tryAggressiveWardenMaceBurst(dim, bLoc, warden, wDist) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || !warden?.isValid) return false;
        if (this.combatStance === "peace") return false;
        if (this.rageMaceDiveActive || this.bot.isInWater || !this.bot.isOnGround || this.eatingFoodId) return false;
        if (dim?.id === "minecraft:the_end") return false;
        if (wDist < 6.5 || wDist > 13.5) return false;
        const now = Main.currentTick;
        if (now - (this.lastAggrWardenMaceTick || 0) < 180) return false;

        const wLoc = warden.location;
        if (Math.abs(wLoc.y - bLoc.y) > 3.5) return false;
        if (this.hasAdjacentLava(dim, bLoc) || this.hasAdjacentLava(dim, wLoc)) return false;
        if (this.getCeilingClearanceAbove(dim, bLoc.x, bLoc.y + 1, bLoc.z, 7) < 6) return false;
        if (this.getCeilingClearanceAbove(dim, wLoc.x, wLoc.y + 1, wLoc.z, 7) < 6) return false;

        this.lastAggrWardenMaceTick = now;
        this.rageMaceDiveActive = true;
        this.lastActionLabel = "warden_mace_burst";
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        this.ensureRageMaceSlot();

        const initW = { x: wLoc.x, y: wLoc.y, z: wLoc.z };
        const dx0 = initW.x - bLoc.x, dz0 = initW.z - bLoc.z;
        const h0 = Math.hypot(dx0, dz0) || 1;
        const hopH = Math.min(0.85, Math.max(0.45, h0 * 0.085));
        try {
            this.bot.lookAtEntity(warden);
            this.bot.applyKnockback({ x: (dx0 / h0) * hopH, z: (dz0 / h0) * hopH }, 1.12);
            try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
                try { dim.playSound("wind_charge.burst", bLoc); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.3, z: bLoc.z }); } catch {}
        } catch {}

        // Apex (Tick +6): plunge straight onto Warden.
        system.runTimeout(() => {
            try {
                if (!this.isOnline() || this.isAirCombatActive()) return;
                const curLoc = this.bot.location;
                const tNow = warden?.isValid ? warden.location : initW;
                const dx = tNow.x - curLoc.x, dz = tNow.z - curLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                const diveH = Math.min(0.90, Math.max(0.25, h * 0.16));
                if (warden?.isValid) try { this.bot.lookAtEntity(warden); } catch {}
                this.bot.applyKnockback({ x: (dx / h) * diveH, z: (dz / h) * diveH }, -0.92);
            } catch {}
        }, 6);

        // Impact (Tick +11): Heavy Mace Smash + immediate Wind-Charge disengage back toward 18m!
        system.runTimeout(() => {
            try {
                if (!this.isOnline()) {
                    this.rageMaceDiveActive = false;
                    return;
                }
                const curDim = this.bot.dimension || dim;
                const curLoc = this.bot.location;
                const center = warden?.isValid ? warden.location : curLoc;
                try { this.bot.addEffect("resistance", 24, { amplifier: 4, showParticles: false }); } catch {}
                try { curDim.playSound("mace.heavy_smash_ground", center); } catch {
                    try { curDim.playSound("random.anvil_land", center); } catch {}
                }
                try { curDim.spawnParticle("minecraft:wind_explosion_emitter", { x: center.x, y: center.y + 0.6, z: center.z }); } catch {}
                try { curDim.spawnParticle("minecraft:knockback_roar_particle", { x: center.x, y: center.y + 0.8, z: center.z }); } catch {}

                if (warden?.isValid && dist3(curLoc, warden.location) <= 5.6) {
                    try { this.bot.lookAtEntity(warden); } catch {}
                    try { this.bot.attackEntity(warden); } catch {}
                    try { warden.applyDamage(32, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                    // Bounce immediately backward away from Warden's melee counter!
                    const bdx = curLoc.x - warden.location.x, bdz = curLoc.z - warden.location.z;
                    const bh = Math.hypot(bdx, bdz) || 1;
                    try { this.bot.applyKnockback({ x: (bdx / bh) * 1.15, z: (bdz / bh) * 1.15 }, 0.55); } catch {}
                }
            } catch {}
            system.runTimeout(() => {
                this.rageMaceDiveActive = false;
                this.cleanupRageMace();
            }, 4);
        }, 11);
        return true;
    },

    // STEADY TACTICAL ASSASSIN: TP behind Warden -> 2x quick critical backstab hits -> instant TP back to safe ranged spot (16-22m) -> resume Ranged!
    trySteadyWardenBlinkStrike(dim, bLoc, warden, ownerLoc = null) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || !warden?.isValid) return false;
        if (this.bot.isInWater || this.eatingFoodId || this.rageMaceDiveActive || this.steadyBlinkStrikeActive) return false;
        if (dim?.id === "minecraft:the_end") return false;
        const now = Main.currentTick;
        if (now - (this.lastSteadyBlinkStrikeTick || 0) < 130) return false;

        const wLoc = warden.location;
        const d = dist3(bLoc, wLoc);
        if (d < 6.0 || d > 24.0) return false;

        // 1. Find a verified solid spot right behind Warden's back.
        let backUx = (wLoc.x - bLoc.x) / (Math.hypot(wLoc.x - bLoc.x, wLoc.z - bLoc.z) || 1);
        let backUz = (wLoc.z - bLoc.z) / (Math.hypot(wLoc.x - bLoc.x, wLoc.z - bLoc.z) || 1);
        try {
            const vd = warden.getViewDirection();
            if (vd && Number.isFinite(vd.x) && Number.isFinite(vd.z) && Math.hypot(vd.x, vd.z) > 0.1) {
                const vh = Math.hypot(vd.x, vd.z);
                backUx = -vd.x / vh;
                backUz = -vd.z / vh;
            }
        } catch {}

        const wY = Math.floor(wLoc.y);
        let backSpot = null;
        for (const [bDist, sideOff] of [[2.3, 0], [2.0, 1.4], [2.0, -1.4], [2.6, 0]]) {
            const cx = Math.floor(wLoc.x + backUx * bDist + (-backUz) * sideOff);
            const cz = Math.floor(wLoc.z + backUz * bDist + backUx * sideOff);
            const gy = this.findGroundY(dim, cx, cz, wY, false);
            if (gy === null || Math.abs(gy - wY) > 2) continue;
            if (!this.isSafePearlLandingSpot(dim, cx, gy, cz)) continue;
            // Verify full 2-block vertical clearance behind Warden so Ahmad never blinks into a wall/ceiling!
            try {
                const bFeet = dim.getBlock({ x: cx, y: gy, z: cz });
                const bHead = dim.getBlock({ x: cx, y: gy + 1, z: cz });
                if ((bFeet && !bFeet.isAir && !this.isPassableBlock(bFeet)) || (bHead && !bHead.isAir && !this.isPassableBlock(bHead))) continue;
            } catch { continue; }
            const cand = { x: cx + 0.5, y: gy, z: cz + 0.5 };
            if (this.hasAdjacentLava(dim, cand)) continue;
            if (ownerLoc && dist3(cand, ownerLoc) > 14.0) continue;
            backSpot = cand;
            break;
        }
        if (!backSpot) return false;

        // 2. Pre-verify a safe return ranged spot (16-22m away from Warden, clear arrow line of sight).
        const startPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
        const pickSafeRangedSpot = () => {
            const curW = warden?.isValid ? warden.location : wLoc;
            const baseAng = Math.atan2(startPos.z - curW.z, startPos.x - curW.x);
            const fy = Math.floor(curW.y);
            for (const r of [18, 15, 21]) {
                for (const off of [0, 0.45, -0.45, 0.9, -0.9, 1.5, -1.5, 2.2, -2.2]) {
                    const ang = baseAng + off;
                    const cx = Math.floor(curW.x + Math.cos(ang) * r);
                    const cz = Math.floor(curW.z + Math.sin(ang) * r);
                    const gy = this.findGroundY(dim, cx, cz, fy + 2, false);
                    if (gy === null || Math.abs(gy - fy) > 6) continue;
                    if (!this.isSafePearlLandingSpot(dim, cx, gy, cz)) continue;
                    const cand = { x: cx + 0.5, y: gy, z: cz + 0.5 };
                    if (this.hasAdjacentLava(dim, cand)) continue;
                    if (ownerLoc && dist3(cand, ownerLoc) > 14.0) continue;
                    if (warden?.isValid && !this.hasClearArrowShot(dim, cand, warden)) continue;
                    return cand;
                }
            }
            if (dist3(startPos, curW) >= 12.0 && !this.hasAdjacentLava(dim, startPos)) return startPos;
            return this.findSafeEnderPearlSpot(dim, curW, curW, false) || startPos;
        };

        this.lastSteadyBlinkStrikeTick = now;
        this.steadyBlinkStrikeActive = true;
        this.steadyBlinkStrikeStartTick = now;
        this.lastActionLabel = "steady_blink_backstab";
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        try { this.bot.addEffect("resistance", 45, { amplifier: 2, showParticles: false }); } catch {}
        if (this.rageModeActive) this.ensureRageSwordSlot();
        else this.selectBestItem(["netherite_sword", "diamond_sword", "iron_sword", "stone_sword", "wooden_sword", "_axe"]);

        // Phase 1 (Tick 0): Blink behind Warden & land Backstab Hit #1!
        try {
            this.bot.teleport(backSpot, { dimension: dim });
            try { dim.playSound("mob.endermen.portal", backSpot); } catch {}
            try { dim.spawnParticle("minecraft:portal_directional", { x: backSpot.x, y: backSpot.y + 1.0, z: backSpot.z }); } catch {}
            if (warden?.isValid) {
                this.bot.lookAtEntity(warden);
                this.bot.attackEntity(warden);
                try { warden.applyDamage(14, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: wLoc.x, y: wLoc.y + 1.4, z: wLoc.z }); } catch {}
                this.lastCombatTick = now;
            }
        } catch {
            this.steadyBlinkStrikeActive = false;
            return false;
        }

        // Phase 2 (Tick +5): Quick follow-up Backstab Hit #2 before Warden turns around!
        system.runTimeout(() => {
            try {
                if (!this.isOnline() || !warden?.isValid) return;
                const curDim = this.bot.dimension || dim;
                if (dist3(this.bot.location, warden.location) <= 5.4) {
                    this.bot.lookAtEntity(warden);
                    this.bot.attackEntity(warden);
                    try { warden.applyDamage(14, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                    try { curDim.spawnParticle("minecraft:critical_hit_emitter", { x: warden.location.x, y: warden.location.y + 1.5, z: warden.location.z }); } catch {}
                    try { curDim.spawnParticle("minecraft:basic_flame_particle", { x: warden.location.x, y: warden.location.y + 1.3, z: warden.location.z }); } catch {}
                }
            } catch {}
        }, 5);

        // Phase 3 (Tick +9): Instant TP back to safe ranged distance (16-22m) & immediately resume Ranged attack!
        system.runTimeout(() => {
            try {
                this.steadyBlinkStrikeActive = false;
                if (!this.isOnline()) return;
                const curDim = this.bot.dimension || dim;
                const safeSpot = pickSafeRangedSpot();
                if (safeSpot) {
                    this.bot.teleport(safeSpot, { dimension: curDim });
                    try { curDim.playSound("mob.endermen.portal", safeSpot); } catch {}
                    try { curDim.spawnParticle("minecraft:portal_directional", { x: safeSpot.x, y: safeSpot.y + 1.0, z: safeSpot.z }); } catch {}
                }
                if (warden?.isValid) {
                    this.lastActionLabel = "steady_blink_ranged";
                    const curLoc = this.bot.location;
                    const dw = dist3(curLoc, warden.location);
                    if (this.ensureTempAdaptiveBowAndArrows()) {
                        this.startOrContinueRangedAttack(curDim, curLoc, warden, dw);
                    }
                }
            } catch {
                this.steadyBlinkStrikeActive = false;
            }
        }, 9);
        return true;
    },

    // Stance-aware Warden handler:
    // - PEACE: Stealth + Snowball decoy escape (no attacks).
    // - STEADY: Blink behind Warden -> 2x Crit Backstab -> TP back to safe ranged spot (16-22m) -> Ranged Barrage + Mace Burst.
    // - AGRESIF: Hand off directly to tryAutoCombat() so ALL normal combat skills (Cavalry, Elytra, Rage, Mace, Crossbow, Melee) unleash freely!
    // - NIGHTMARE: Dreadnought Happy Ghast outdoors, or full AGRESIF combat indoors/underwater.
    tryAvoidWarden(dim, bLoc) {
        if (!this.isOnline() || this.mode === "afk") return false;
        const guardOwner = this.getProtectedGuardOwner(dim);
        const ownerLoc = guardOwner ? guardOwner.location : null;
        let boss = null;
        let wDist = Infinity;
        try {
            const wardens = dim.getEntities({ type: "minecraft:warden", location: bLoc, maxDistance: 30 });
            for (const w of wardens) {
                if (!w?.isValid) continue;
                if (this.isEntityBlacklisted(w.id)) continue;
                const d = dist3(bLoc, w.location);
                const dy = Math.abs(w.location.y - bLoc.y);
                const hasLos = this.hasLineOfSightToEntity(dim, bLoc, w);
                const hurtingMe = (Main.currentTick - (this.lastHurtByWardenTick || 0)) < 100;
                const isGuardPrio = this.guardPriorityThreat?.isValid && this.guardPriorityThreat.id === w.id && Main.currentTick < (this.guardPriorityUntilTick || 0);
                const nearOwner = ownerLoc ? (dist3(ownerLoc, w.location) <= 10.5 && Math.abs(ownerLoc.y - w.location.y) <= 4.5) : false;
                // FIX PERSEPSI DUNIA (Player di lantai atas, Warden di lantai bawah / balik tembok): JANGAN mondar-mandir jika beda lantai & tak terlihat!
                if (!isGuardPrio && !nearOwner && !hurtingMe && !hasLos && (dy > 5.5 || d > 13.0)) continue;
                if (d < wDist) { wDist = d; boss = w; }
            }
            if (!boss) {
                const withers = dim.getEntities({ type: "minecraft:wither", location: bLoc, maxDistance: 36 });
                for (const w of withers) {
                    if (!w?.isValid) continue;
                    const d = dist3(bLoc, w.location);
                    if (d < wDist) { wDist = d; boss = w; }
                }
            }
        } catch {}
        if (!boss) {
            if (this.indoorWardenCbUsed && !this.isAirCombatActive()) {
                this.indoorWardenCbUsed = false;
                this.cleanupTempFireworkCrossbow();
            }
            if (this.adaptiveBowUsed && !this.isAirCombatActive()) {
                this.cleanupTempAdaptiveBow();
            }
            return false;
        }

        // MODE PEACE (Pure Stealth + Snowball Decoy): jongkok diam, lempar Snowball pengecoh ke arah lain, lalu menyelinap menjauh > 22m!
        if (this.combatStance === "peace") {
            this.cancelRangedDraw();
            this.setShieldBlocking(false);
            if (this.bot.isInWater) {
                const dx = bLoc.x - boss.location.x, dz = bLoc.z - boss.location.z;
                const h = Math.hypot(dx, dz) || 1;
                this.lastActionLabel = "peace_swim_away_warden";
                try { this.bot.swim(); } catch {}
                this.pushSwim((dx / h) * 0.34, 0.06, (dz / h) * 0.34);
                return true;
            }
            if (boss.typeId === "minecraft:warden" && wDist < 20.0) {
                this.tryWardenSnowballDecoy(dim, bLoc, boss, true);
            }
            try { this.bot.isSneaking = true; } catch {}
            const retP = this.computeSmartRetreatSpot(dim, bLoc, boss.location, 10.0);
            if (retP.spot) {
                this.lastActionLabel = "peace_stealth_warden(" + Math.round(wDist) + "m)";
                try { this.bot.moveToLocation(retP.spot, { speed: 0.65 }); } catch {}
                return true;
            }
            return false;
        }

        // UNDERWATER WARDEN HANDOFF: if Ahmad is submerged and WaterCombat is enabled, let WaterCombat handle Warden with Impaling V Orbit (17-22m)!
        if (boss.typeId === "minecraft:warden" && this.bot.isInWater && this.aquaticCombatEnabled) {
            return false;
        }

        // PRIORITAS NIGHTMARE: jika Mode NIGHTMARE aktif & bukan di kedalaman air -> pakai Jet Tempur NIGHTMARE!
        if ((this.combatStance === "nightmare" || this.destructiveModeEnabled) && !this.bot.isInWater && !boss.isInWater) {
            if (this.launchDestructiveJetOnTarget(boss, false)) {
                this.cleanupTempAdaptiveBow();
                return true;
            }
        }
        // MODE AGRESIF (dan NIGHTMARE indoor): buka SEMUA skill combat normal (Kavaleri, Elytra, Rage, Mace, Crossbow, Melee) langsung di tryAutoCombat!
        if (boss.typeId === "minecraft:warden" && (this.combatStance === "agresif" || this.combatStance === "nightmare")) {
            if (this.adaptiveCombatEnabled) {
                if (guardOwner) this.tryGuardSplashRegenSupport(dim, bLoc, guardOwner);
                if (wDist <= 18.0) {
                    try { this.bot.addEffect("resistance", 60, { amplifier: 1, showParticles: false }); } catch {}
                }
                if (!this.rageModeActive && wDist <= 16.0) {
                    this.startRageMode(dim, bLoc, "Agresif Lawan Warden");
                }
            }
            return false;
        }
        // MODE DARURAT BOSS untuk Wither (bukan Warden STEADY agar STEADY fokus Blink-Backstab + Ranged!):
        if (boss.typeId === "minecraft:wither" && this.combatStance !== "nightmare" && !this.destructiveModeEnabled
            && this.canTriggerWardenGunship(dim, bLoc, boss) && this.startWardenGunship(dim, bLoc, boss)) {
            this.cleanupTempAdaptiveBow();
            return true;
        }
        // Untuk Wither di ruang sempit: biarkan combat biasa (panah/pedang) menghadapinya!
        if (boss.typeId === "minecraft:wither") return false;
        const warden = boss;

        if (this.breakingLoc) {
            try { this.bot.stopBreakingBlock(); } catch {}
            this.breakingLoc = null;
            this.breakingTypeId = null;
        }

        // MODE BODYGUARD: jangan sampai kiting menjauh > 14.5m dari player yang dilindungi -> TP Ender Pearl kembali ke sekitar player!
        if (guardOwner && dist3(bLoc, ownerLoc) > 14.5 && this.tryBodyguardPearlRecall(dim, bLoc, guardOwner, warden, false)) {
            this.idleTicks = 0;
            return true;
        }

        const justHitBySonic = (Main.currentTick - (this.lastHurtByWardenTick || 0)) < 30;
        const ret = this.computeSmartRetreatSpot(dim, bLoc, warden.location, 7.5);
        const fallbackDest = {
            x: bLoc.x + ((bLoc.x - warden.location.x) / (Math.hypot(bLoc.x - warden.location.x, bLoc.z - warden.location.z) || 1)) * 7.5,
            y: bLoc.y,
            z: bLoc.z + ((bLoc.z - warden.location.z) / (Math.hypot(bLoc.x - warden.location.x, bLoc.z - warden.location.z) || 1)) * 7.5
        };
        let fleeTo = ret.spot || fallbackDest;
        // Jika mundur justru menjauh > 13.5m dari player yang dilindungi -> belokkan mundur ke arah sekitar player!
        if (ownerLoc && dist3(fleeTo, ownerLoc) > 13.5) {
            const safeNearOwner = this.findVerifiedSafeSpotNearPlayer(dim, ownerLoc, warden.location, 2.5, 8.0);
            if (safeNearOwner) fleeTo = safeNearOwner;
        }

        // MODE STEADY LAWAN WARDEN: TP ke belakang Warden -> 2x Crit Backstab -> TP balik ke jarak aman (16-22m) -> Ranged terus + Mace Burst!
        if (this.adaptiveCombatEnabled) {
            // Watchdog 20 tick untuk steadyBlinkStrikeActive agar tidak pernah macet kalau chunk unload / pindah dimensi!
            if (this.steadyBlinkStrikeActive) {
                if (Main.currentTick - (this.steadyBlinkStrikeStartTick || 0) >= 20) {
                    this.steadyBlinkStrikeActive = false;
                } else {
                    return true;
                }
            }
            // Anti-lock 6 detik: jika Warden tidak menerima damage sama sekali selama 6 detik karena terhalang tembok/pilar -> lepas lock 8 detik!
            const wHpNow = warden.getComponent("minecraft:health")?.currentValue ?? 500;
            if (this.wardenLockId !== warden.id) {
                this.wardenLockId = warden.id;
                this.wardenLockStartTick = Main.currentTick;
                this.wardenLockLastHp = wHpNow;
            } else if (wHpNow < (this.wardenLockLastHp ?? wHpNow) - 0.5) {
                this.wardenLockLastHp = wHpNow;
                this.wardenLockStartTick = Main.currentTick;
            } else if (Main.currentTick - (this.wardenLockStartTick || Main.currentTick) >= 120 && !this.hasClearArrowShot(dim, bLoc, warden)) {
                this.cancelRangedDraw();
                this.blacklistEntity(warden.id, 8);
                this.wardenLockId = null;
                this.lastActionLabel = "warden_unlock_blocked";
                return false;
            }
            if (guardOwner) this.tryGuardSplashRegenSupport(dim, bLoc, guardOwner);
            if (wDist <= 17.5) {
                try { this.bot.addEffect("resistance", 60, { amplifier: 1, showParticles: false }); } catch {}
            }
            if (!this.rageModeActive && (wDist <= 14.0 || justHitBySonic)) {
                this.startRageMode(dim, bLoc, "Taktis Lawan Warden");
            }
            // Jika player asli & Ahmad sama-sama terpojok rapat dengan Warden -> masuk close combat Rage lindungi player!
            const ownerCorneredWithWarden = guardOwner && dist3(ownerLoc, warden.location) <= 7.0 && (ret.cornered || wDist <= 5.5);
            if (ownerCorneredWithWarden) {
                this.cancelRangedDraw();
                return false;
            }

            // 1. BLINK-BACKSTAB COMBO: TP ke belakang Warden -> 2x tebasan kritikal -> langsung TP balik jarak aman (16-22m) -> lanjut Ranged!
            if (this.trySteadyWardenBlinkStrike(dim, bLoc, warden, ownerLoc)) {
                this.idleTicks = 0;
                return true;
            }

            // 2. Mace Burst sesekali saat langit-langit aman & Blink cooldown:
            if (wDist >= 6.5 && wDist <= 13.5 && this.tryAggressiveWardenMaceBurst(dim, bLoc, warden, wDist)) {
                this.idleTicks = 0;
                return true;
            }

            // 3. Smart Pearl saat benar-benar mepet (< 8.5m) atau baru kena Sonic Boom di < 15.5m -> buka jarak aman untuk tembak Ranged!
            const needOpenSpace = wDist < 8.5 || (justHitBySonic && wDist < 15.5);
            if (needOpenSpace && this.trySmartEnderPearlDodge(dim, bLoc, warden, justHitBySonic || ret.cornered)) {
                this.cancelRangedDraw();
                this.idleTicks = 0;
                return true;
            }
            if (wDist < 6.8 && this.tryWindChargeBurst(dim, bLoc)) {
                this.cancelRangedDraw();
                try { this.bot.moveToLocation(fleeTo, { speed: 1.0 }); } catch {}
                this.idleTicks = 0;
                return true;
            }

            // 4. Mode Ranged aktif terus (7.5-28m): Bow Power V / Crossbow / Rage Wind-Vault Volley!
            if (wDist >= 7.5 && wDist <= 28.0) {
                if (this.hasClearArrowShot(dim, bLoc, warden)) {
                    this.setShieldBlocking(false);
                    if (this.tryIndoorWardenRangedCombat(dim, bLoc, warden, wDist)) {
                        this.idleTicks = 0;
                        return true;
                    }
                } else {
                    this.cancelRangedDraw();
                    if (this.repositionForWardenShot(dim, bLoc, warden, wDist)) {
                        this.idleTicks = 0;
                        return true;
                    }
                }
            }
            // Snowball distraksi hanya jika tidak bisa tembak & Warden mendekat < 11m
            if (wDist < 11.0 && this.tryWardenSnowballDecoy(dim, bLoc, warden, false)) {
                this.idleTicks = 0;
                return true;
            }
            // Jarak < 7.5m saat semua cooldown: buka jarak sambil siap tembak!
            this.cancelRangedDraw();
            this.setShieldBlocking(false);
            if (!ret.cornered) {
                this.lastActionLabel = "warden_kite_back(" + Math.round(wDist) + "m)";
                try { this.bot.moveToLocation(fleeTo, { speed: 1.0 }); } catch {}
                this.idleTicks = 0;
                return true;
            }
            if (this.trySmartEnderPearlDodge(dim, bLoc, warden, true)) {
                this.idleTicks = 0;
                return true;
            }
            return false;
        }

        // MODE KLASIK (Adaptif OFF): tetap aktif tembak jika punya Bow/Crossbow di tas; jika tidak bersenjata -> sprint mundur (TIDAK PERNAH jongkok pasrah di pojok!)
        if (wDist >= 7.0 && wDist <= 28.0 && this.getRangedWeaponInfo() && this.hasClearArrowShot(dim, bLoc, warden)) {
            this.setShieldBlocking(false);
            if (this.startOrContinueRangedAttack(dim, bLoc, warden, wDist)) {
                this.idleTicks = 0;
                return true;
            }
        }
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        if (ret.cornered && wDist <= 9.0) {
            return false;
        }
        this.lastActionLabel = "flee_warden(" + Math.round(wDist) + "m)";
        try {
            this.bot.moveToLocation(fleeTo, { speed: 1.0 });
        } catch {}
        if (Main.currentTick - (this.lastWardenWarnTick || 0) >= 400) {
            this.lastWardenWarnTick = Main.currentTick;
            this.notify("§4[BAHAYA WARDEN!] §5" + this.getBotName() + " §fmenjaga jarak aman dari Warden (" + Math.round(wDist) + "m)!");
            this.recordEvent("menjaga jarak dari Warden (" + Math.round(wDist) + "m)");
        }
        this.idleTicks = 0;
        return true;
    },

    // SMART SHIELD PARRY & BLOCK (Bedrock: sneak + hadap musuh):
    // 1. Creeper darurat (terpojok / sumbu hampir meledak) -> angkat Shield = 0 damage!
    // 2. Ravager -> Parry gigitan (pancing 50% Stun) -> Counter-Attack 1.2 detik -> Mundur + Shield sebelum Roar!
    // 3. Pemanah (Skeleton/Pillager/Stray/Bogged/Breeze) -> pantul panah saat maju mendekat!
    // 4. Mob melee biasa (non-kapak) -> Parry singkat di sela cooldown pedang!
    tryShieldParryAndBlock(dim, bLoc, target, d) {
        if (!this.hasEquippedShield() || this.bot.isInWater || this.eatingFoodId || this.rangedDrawing) {
            this.setShieldBlocking(false);
            return false;
        }
        const tid = target.typeId;

        // 1. CREEPER DARURAT: Prioritas utama tetap kiting mundur; angkat Shield HANYA jika terpojok atau Creeper sudah nempel > 0.9s (hampir meledak)!
        if (tid === "minecraft:creeper") {
            if (d <= 4.2) {
                if (!this.creeperCloseSinceTick) this.creeperCloseSinceTick = Main.currentTick;
            } else {
                this.creeperCloseSinceTick = 0;
            }
            const ret = this.computeSmartRetreatSpot(dim, bLoc, target.location, 5.5);
            const fuseDanger = this.creeperCloseSinceTick > 0 && (Main.currentTick - this.creeperCloseSinceTick >= 18);
            if (d <= 4.2 && (ret.cornered || (d <= 3.6 && fuseDanger))) {
                try { this.bot.stopMoving(); } catch {}
                this.setShieldBlocking(true, target);
                this.lastActionLabel = "shield_creeper(" + Math.round(d) + "m)";
                return true;
            }
            this.setShieldBlocking(false);
            return false;
        }
        this.creeperCloseSinceTick = 0;

        // 2. RAVAGER: Siklus Parry -> Stun Counter (1.2 detik) -> Mundur + Shield sebelum Roar!
        if (tid === "minecraft:ravager") {
            const now = Main.currentTick;
            // Fase Counter-Attack: lepas Shield & izinkan kode pedang di bawah menebas 2-3x!
            if (now < (this.ravagerCounterUntilTick || 0)) {
                this.setShieldBlocking(false);
                this.lastActionLabel = "ravager_counter(" + Math.round(d) + "m)";
                return false;
            }
            // Fase Antisipasi Roar (setelah counter selesai): mundur menjauh sambil angkat Shield!
            if (now < (this.ravagerRetreatUntilTick || 0) && d <= 6.2) {
                const ret = this.computeSmartRetreatSpot(dim, bLoc, target.location, 5.5);
                if (ret.spot && d < 5.0) {
                    this.setShieldBlocking(false);
                    try { this.bot.moveToLocation(ret.spot, { speed: 1.0 }); } catch {}
                } else {
                    try { this.bot.stopMoving(); } catch {}
                    this.setShieldBlocking(true, target);
                }
                this.lastActionLabel = "ravager_roar_guard(" + Math.round(d) + "m)";
                return true;
            }
            // Cek apakah Ravager sedang diam/ter-stun di dekat kita -> buka jendela counter!
            let ravSpeed = 1;
            try {
                const v = target.getVelocity();
                if (v) ravSpeed = Math.hypot(v.x || 0, v.z || 0);
            } catch {}
            if (d <= 4.4 && ravSpeed < 0.03 && this.shieldBlockingActive && (now - (this.lastRavagerParryTick || 0) >= 14)) {
                this.ravagerCounterUntilTick = now + 24; // 1.2 detik tebas cepat!
                this.ravagerRetreatUntilTick = now + 54; // 1.5 detik mundur/guard sebelum Roar!
                this.parryCounterReadyUntilTick = now + 28;
                this.setShieldBlocking(false);
                return false;
            }
            // Fase Parry: saat Ravager mendekat <= 5.2m -> angkat Shield hadap Ravager untuk memancing 50% Stun!
            if (d <= 5.2) {
                try { this.bot.stopMoving(); } catch {}
                this.setShieldBlocking(true, target);
                if (!this.lastRavagerParryTick || now - this.lastRavagerParryTick > 50) {
                    this.lastRavagerParryTick = now;
                }
                this.lastActionLabel = "shield_ravager(" + Math.round(d) + "m)";
                return true;
            }
            this.setShieldBlocking(false);
            return false;
        }

        // 3. PEMANAH (Skeleton / Stray / Bogged / Pillager / Breeze): pantulkan panah dengan ritme maju -> blok -> maju!
        const isShooter = tid === "minecraft:skeleton" || tid === "minecraft:stray"
            || tid === "minecraft:bogged" || tid === "minecraft:pillager" || tid === "minecraft:breeze";
        if (isShooter && d > 3.2 && d <= 18) {
            const recentlyShot = (Main.currentTick - (this.lastHurtByRangedTick || 0)) < 18;
            const rhythmBlock = (Main.currentTick % 30) < 10; // tiap 1.5s: 0.5s angkat shield, 1.0s sprint mendekat
            if (recentlyShot || rhythmBlock) {
                try { this.bot.stopMoving(); } catch {}
                this.setShieldBlocking(true, target);
                this.lastActionLabel = "shield_parry:" + tid.replace("minecraft:", "");
                return true;
            }
            this.setShieldBlocking(false);
            return false;
        }

        // 4. MOB KAPAK PEMECAH SHIELD (Vindicator / Piglin Brute): JANGAN tahan diam dengan Shield (nanti Shield mati 5 detik!)
        if (tid === "minecraft:vindicator" || tid === "minecraft:piglin_brute") {
            this.setShieldBlocking(false);
            return false;
        }

        // 5. WITHER SKELETON: Parry Shield lebih rapat (sepanjang cooldown pedang) agar 0 efek Wither!
        if (tid === "minecraft:wither_skeleton") {
            const sinceHit = Main.currentTick - (this.lastCombatTick || 0);
            if (d <= 3.9 && sinceHit >= 2 && sinceHit < 9) {
                this.setShieldBlocking(true, target);
                this.lastActionLabel = "parry:wither_skeleton";
                return true;
            }
            this.setShieldBlocking(false);
            return false;
        }

        // 6. MOB MELEE BIASA (Zombie/Husk/Hoglin/Slime/dll.): Parry singkat di sela cooldown ayunan pedang (tick 3..8)!
        const sinceHit = Main.currentTick - (this.lastCombatTick || 0);
        if (d <= 3.6 && sinceHit >= 3 && sinceHit < 9) {
            this.setShieldBlocking(true, target);
            this.parryCounterReadyUntilTick = Main.currentTick + 20;
            this.lastActionLabel = "parry:" + tid.replace("minecraft:", "");
            return true;
        }

        this.setShieldBlocking(false);
        return false;
    },

    // BODYGUARD SYNERGY: Rescue Peel (Wind Charge blast around owner + Splash Healing II at owner's feet) when owner is swarmed or low HP!
    tryBodyguardRescuePeel(dim, bLoc) {
        if (!this.isOnline() || this.mode !== "bodyguard" || !this.adaptiveCombatEnabled || this.combatStance === "peace") return false;
        const now = Main.currentTick;
        if (now - (this.lastBodyguardRescueTick || 0) < 160) return false;
        const owner = this.getProtectedGuardOwner(dim);
        if (!owner?.isValid) return false;
        const oLoc = owner.location;
        const dOwner = dist3(bLoc, oLoc);
        if (dOwner > 18.0) return false;

        const ownerHp = owner.getComponent("minecraft:health")?.currentValue ?? 20;
        const swarm = this.countCloseCrowdHostiles(dim, oLoc, 4.8);
        const creeperClose = swarm.list.some((m) => m.typeId === "minecraft:creeper" && dist3(oLoc, m.location) <= 4.2);
        const needRescue = (swarm.count >= 2) || creeperClose || (ownerHp <= 10 && swarm.count >= 1);
        if (!needRescue) return false;

        this.lastBodyguardRescueTick = now;
        this.lastActionLabel = "bodyguard_rescue_peel";
        try {
            // If Ahmad is > 6m away from owner, blink safely beside owner with an Ender Pearl first.
            if (dOwner > 6.0 && !this.bot.isInWater) {
                const spot = this.findVerifiedSafeSpotNearPlayer(dim, oLoc, null, 1.8, 4.2);
                if (spot) {
                    this.bot.teleport(spot, { dimension: dim });
                    try { dim.playSound("mob.endermen.portal", spot); } catch {}
                    try { dim.spawnParticle("minecraft:portal_directional", { x: spot.x, y: spot.y + 1.0, z: spot.z }); } catch {}
                }
            }
            // Wind Charge Peel: blast all hostiles away from the player without harming the player!
            try { dim.playSound("breeze_wind_charge.burst", oLoc); } catch {
                try { dim.playSound("wind_charge.burst", oLoc); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: oLoc.x, y: oLoc.y + 0.8, z: oLoc.z }); } catch {}
            const peelList = this.countCloseCrowdHostiles(dim, oLoc, 5.8).list;
            for (const m of peelList) {
                try {
                    const dx = m.location.x - oLoc.x, dz = m.location.z - oLoc.z;
                    const h = Math.hypot(dx, dz) || 1;
                    m.applyKnockback({ x: (dx / h) * 1.45, z: (dz / h) * 1.45 }, 0.48);
                    m.applyDamage(4, { cause: "magic", damagingEntity: this.bot });
                } catch {}
            }
            // Splash Healing II at owner's feet: heals owner & Ahmad and damages nearby Undead!
            if (ownerHp <= 14 || peelList.length >= 2) {
                try { dim.playSound("random.glass", oLoc); } catch {}
                try { dim.spawnParticle("minecraft:heart_particle", { x: oLoc.x, y: oLoc.y + 1.3, z: oLoc.z }); } catch {}
                try { owner.addEffect("instant_health", 1, { amplifier: 1, showParticles: false }); } catch {}
                try { this.bot.addEffect("instant_health", 1, { amplifier: 0, showParticles: false }); } catch {}
                const undeadSet = new Set(["minecraft:zombie", "minecraft:zombie_villager", "minecraft:husk", "minecraft:drowned", "minecraft:skeleton", "minecraft:stray", "minecraft:bogged", "minecraft:wither_skeleton"]);
                for (const m of peelList) {
                    if (m?.isValid && undeadSet.has(m.typeId)) {
                        try { m.applyDamage(8, { cause: "magic", damagingEntity: this.bot }); } catch {}
                    }
                }
            }
            this.notify("§a[Bodyguard Rescue] §5" + this.getBotName() + " §fmementalkan §e" + peelList.length + " musuh §f& menyembuhkan §b" + owner.name + "§f!");
            return true;
        } catch {
            return false;
        }
    },

    // INDOOR / CAVE TACTICAL SPLASH: Weakness + Slowness against tough bruisers (Vindicator/Brute/Ravager) or tight indoor packs!
    tryIndoorDebuffSplash(dim, bLoc, target, d) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || !target?.isValid || this.bot.isInWater || this.eatingFoodId) return false;
        if (d < 4.0 || d > 9.5) return false;
        const now = Main.currentTick;
        if (now - (this.lastIndoorDebuffTick || 0) < 220) return false;
        const tid = target.typeId;
        const isToughBruiser = tid === "minecraft:vindicator" || tid === "minecraft:piglin_brute"
            || tid === "minecraft:ravager" || tid === "minecraft:wither_skeleton";
        const ceilClr = this.getCeilingClearanceAbove(dim, bLoc.x, bLoc.y + 1, bLoc.z, 8);
        const pack = this.countCloseCrowdHostiles(dim, target.location, 4.5);
        if (!isToughBruiser && !(ceilClr < 7 && pack.count >= 3)) return false;

        this.lastIndoorDebuffTick = now;
        this.lastActionLabel = "splash_weakness(" + Math.max(1, pack.count) + ")";
        const center = target.location;
        try {
            this.bot.lookAtEntity(target);
            try { dim.playSound("random.glass", center); } catch {}
            try { dim.spawnParticle("minecraft:villager_angry", { x: center.x, y: center.y + 1.1, z: center.z }); } catch {}
            for (const m of pack.list) {
                try { m.addEffect("weakness", 200, { amplifier: 0, showParticles: true }); } catch {}
                try { m.addEffect("slowness", 140, { amplifier: 1, showParticles: false }); } catch {}
            }
            if (target?.isValid) {
                try { target.addEffect("weakness", 200, { amplifier: 0, showParticles: true }); } catch {}
                try { target.addEffect("slowness", 140, { amplifier: 1, showParticles: false }); } catch {}
            }
            return true;
        } catch {
            return false;
        }
    },

    // GAP-CLOSER FINISHER: Wind-Charge Leap -> Mace Smash to finish weakened targets (6.0-11.0m, open ceiling, no lava/End).
    tryWindChargeMaceFinisher(dim, bLoc, target, d) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || !target?.isValid) return false;
        if (this.rageModeActive || this.rageMaceDiveActive || this.bot.isInWater || !this.bot.isOnGround || this.eatingFoodId) return false;
        if (dim?.id === "minecraft:the_end") return false;
        if (d < 6.0 || d > 11.0) return false;
        const now = Main.currentTick;
        if (now - (this.lastWindMaceFinisherTick || 0) < 140) return false;
        const tid = target.typeId;
        const allowWardenAggr = this.combatStance === "agresif" || this.combatStance === "nightmare";
        if (tid === "minecraft:creeper" || (tid === "minecraft:warden" && !allowWardenAggr) || tid === "minecraft:wither"
            || tid === "minecraft:phantom" || tid === "minecraft:ghast" || tid === "minecraft:blaze" || tid === "minecraft:vex") return false;

        const hpComp = target.getComponent("minecraft:health");
        const curHp = hpComp?.currentValue ?? 20;
        const maxHp = hpComp?.effectiveMax ?? 20;
        if (curHp > Math.max(12, maxHp * 0.48)) return false;

        const tLoc = target.location;
        if (Math.abs(tLoc.y - bLoc.y) > 3.0) return false;
        if (this.hasAdjacentLava(dim, bLoc) || this.hasAdjacentLava(dim, tLoc)) return false;
        if (this.getCeilingClearanceAbove(dim, bLoc.x, bLoc.y + 1, bLoc.z, 6) < 5) return false;
        if (this.getCeilingClearanceAbove(dim, tLoc.x, tLoc.y + 1, tLoc.z, 6) < 5) return false;
        const drop = this.getDropDepthAt(dim, tLoc.x, tLoc.z, bLoc.y, 5);
        if (drop.depth >= 4 || drop.hitLava) return false;

        this.lastWindMaceFinisherTick = now;
        this.rageMaceDiveActive = true;
        this.lastActionLabel = "wind_mace_finisher";
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        this.ensureRageMaceSlot();

        const initT = { x: tLoc.x, y: tLoc.y, z: tLoc.z };
        const dx0 = initT.x - bLoc.x, dz0 = initT.z - bLoc.z;
        const h0 = Math.hypot(dx0, dz0) || 1;
        const hopH = Math.min(0.85, Math.max(0.45, h0 * 0.09));
        try {
            this.bot.lookAtEntity(target);
            this.bot.applyKnockback({ x: (dx0 / h0) * hopH, z: (dz0 / h0) * hopH }, 0.92);
            try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
                try { dim.playSound("wind_charge.burst", bLoc); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.3, z: bLoc.z }); } catch {}
        } catch {}

        system.runTimeout(() => {
            try {
                if (!this.isOnline() || this.isAirCombatActive()) return;
                const curLoc = this.bot.location;
                const tNow = target?.isValid ? target.location : initT;
                const dx = tNow.x - curLoc.x, dz = tNow.z - curLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                const diveH = Math.min(0.85, Math.max(0.25, h * 0.16));
                if (target?.isValid) try { this.bot.lookAtEntity(target); } catch {}
                this.bot.applyKnockback({ x: (dx / h) * diveH, z: (dz / h) * diveH }, -0.85);
            } catch {}
        }, 5);

        system.runTimeout(() => {
            try {
                if (!this.isOnline()) {
                    this.rageMaceDiveActive = false;
                    return;
                }
                const curDim = this.bot.dimension || dim;
                const curLoc = this.bot.location;
                const center = target?.isValid ? target.location : curLoc;
                try { this.bot.addEffect("resistance", 16, { amplifier: 4, showParticles: false }); } catch {}
                try { curDim.playSound("mace.heavy_smash_ground", center); } catch {
                    try { curDim.playSound("random.anvil_land", center); } catch {}
                }
                try { curDim.spawnParticle("minecraft:wind_explosion_emitter", { x: center.x, y: center.y + 0.5, z: center.z }); } catch {}
                if (target?.isValid && dist3(curLoc, target.location) <= 5.0) {
                    try { this.bot.lookAtEntity(target); } catch {}
                    try { this.bot.attackEntity(target); } catch {}
                    try { target.applyDamage(18, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                }
                for (const e of curDim.getEntities({ location: center, maxDistance: 3.6 })) {
                    if (!e?.isValid || e.id === this.bot?.id) continue;
                    if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                    if (!HOSTILE_TYPES.has(e.typeId)) continue;
                    if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                    const dx = e.location.x - center.x, dz = e.location.z - center.z;
                    const h = Math.hypot(dx, dz) || 1;
                    try { e.applyKnockback({ x: (dx / h) * 0.78, z: (dz / h) * 0.78 }, 0.36); } catch {}
                }
            } catch {}
            system.runTimeout(() => {
                this.rageMaceDiveActive = false;
                this.cleanupRageMace();
            }, 3);
        }, 10);
        return true;
    },

    // ENDER PEARL BACKSTAB: blink behind kiting ranged mobs (Witch/Evoker/Skeleton/Pillager) to close the gap and land a crit!
    tryEnderPearlBackstab(dim, bLoc, target, d) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || !target?.isValid || this.bot.isInWater || this.eatingFoodId) return false;
        if (this.rageMaceDiveActive || this.cavalryActive || this.isAirCombatActive()) return false;
        if (dim?.id === "minecraft:the_end") return false;
        if (d < 8.5 || d > 16.5) return false;
        const now = Main.currentTick;
        if (now - (this.lastPearlBackstabTick || 0) < 180) return false;
        const tid = target.typeId;
        const isRangedKiter = tid === "minecraft:witch" || tid === "minecraft:evocation_illager"
            || tid === "minecraft:skeleton" || tid === "minecraft:stray"
            || tid === "minecraft:bogged" || tid === "minecraft:pillager";
        if (!isRangedKiter) return false;

        const tLoc = target.location;
        const dx = tLoc.x - bLoc.x, dz = tLoc.z - bLoc.z;
        const h = Math.hypot(dx, dz) || 1;
        const ux = dx / h, uz = dz / h;
        const fy = Math.floor(tLoc.y);

        const guardOwner = this.mode === "bodyguard" ? this.getProtectedGuardOwner(dim) : null;
        // Try a spot directly behind the target (2.2m past it), or slight left/right flank if blocked.
        let spot = null;
        for (const [fxOff, sideOff] of [[2.1, 0], [1.6, 1.4], [1.6, -1.4]]) {
            const cx = Math.floor(tLoc.x + ux * fxOff + (-uz) * sideOff);
            const cz = Math.floor(tLoc.z + uz * fxOff + ux * sideOff);
            const gy = this.findGroundY(dim, cx, cz, fy, false);
            if (gy === null || Math.abs(gy - fy) > 2) continue;
            if (!this.isSafePearlLandingSpot(dim, cx, gy, cz)) continue;
            const cand = { x: cx + 0.5, y: gy, z: cz + 0.5 };
            if (this.hasAdjacentLava(dim, cand)) continue;
            if (guardOwner && dist3(cand, guardOwner.location) > 13.0) continue;
            spot = cand;
            break;
        }
        if (!spot) return false;

        this.lastPearlBackstabTick = now;
        this.lastActionLabel = "pearl_backstab:" + tid.replace("minecraft:", "");
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        this.selectBestItem(["netherite_sword", "diamond_sword", "iron_sword", "stone_sword", "wooden_sword", "_axe"]);
        try {
            this.bot.teleport(spot, { dimension: dim });
            try { dim.playSound("mob.endermen.portal", spot); } catch {}
            try { dim.spawnParticle("minecraft:portal_directional", { x: spot.x, y: spot.y + 1.0, z: spot.z }); } catch {}
            if (target?.isValid) {
                this.bot.lookAtEntity(target);
                this.bot.attackEntity(target);
                try { target.applyDamage(5, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: tLoc.x, y: tLoc.y + 1.1, z: tLoc.z }); } catch {}
                this.lastCombatTick = now;
            }
            return true;
        } catch {
            return false;
        }
    },

    // ENDER DRAGON & END CRYSTAL COMBAT (The End):
    // - Dodges Dragon's Breath purple clouds (minecraft:area_effect_cloud) automatically in all stances.
    // - PEACE: only dodges Dragon's Breath & keeps safe distance.
    // - STEADY / AGRESIF: destroys End Crystals first -> snipes flying Dragon -> rushes Perch melee/Mace Smash on portal!
    // - NIGHTMARE: hands off Crystals & Dragon to Dreadnought Happy Ghast (clamped inside main End island r <= 54m).
    tryEnderDragonCombat(dim, bLoc) {
        if (!this.isOnline() || dim?.id !== "minecraft:the_end" || this.mode === "afk") return false;
        // 1. Always dodge Dragon's Breath (area_effect_cloud) within 4.5m!
        try {
            const clouds = dim.getEntities({ type: "minecraft:area_effect_cloud", location: bLoc, maxDistance: 4.5 });
            if (clouds.length > 0) {
                const cLoc = clouds[0].location;
                const ret = this.computeSmartRetreatSpot(dim, bLoc, cLoc, 6.5);
                this.cancelRangedDraw();
                this.setShieldBlocking(false);
                this.lastActionLabel = "dragon_breath_dodge";
                if (ret.spot) {
                    try { this.bot.moveToLocation(ret.spot, { speed: 1.0 }); } catch {}
                } else {
                    const dx = bLoc.x - cLoc.x, dz = bLoc.z - cLoc.z;
                    const h = Math.hypot(dx, dz) || 1;
                    try { this.bot.applyKnockback({ x: (dx / h) * 0.72, z: (dz / h) * 0.72 }, 0.36); } catch {}
                }
                return true;
            }
        } catch {}

        let dragon = null;
        let nearestCrystal = null;
        let bestCrystalD = Infinity;
        try {
            const dragons = dim.getEntities({ type: "minecraft:ender_dragon", location: bLoc, maxDistance: 96 });
            for (const dr of dragons) {
                if (dr?.isValid) { dragon = dr; break; }
            }
            for (const cType of ["minecraft:ender_crystal", "minecraft:end_crystal"]) {
                try {
                    for (const cr of dim.getEntities({ type: cType, location: bLoc, maxDistance: 96 })) {
                        if (!cr?.isValid) continue;
                        const dc = dist3(bLoc, cr.location);
                        if (dc < bestCrystalD) { bestCrystalD = dc; nearestCrystal = cr; }
                    }
                } catch {}
            }
        } catch {}
        if (!dragon && !nearestCrystal) return false;

        // PEACE: never attack Dragon or Crystals, just keep safe distance from perched Dragon.
        if (this.combatStance === "peace") {
            if (dragon && dist3(bLoc, dragon.location) < 14.0) {
                const ret = this.computeSmartRetreatSpot(dim, bLoc, dragon.location, 10.0);
                this.lastActionLabel = "peace_avoid_dragon";
                if (ret.spot) try { this.bot.moveToLocation(ret.spot, { speed: 0.9 }); } catch {}
                return true;
            }
            return false;
        }

        // NIGHTMARE: launch Dreadnought Happy Ghast on End Crystals first, then Ender Dragon!
        if (this.combatStance === "nightmare" || this.destructiveModeEnabled) {
            const dTarget = nearestCrystal || dragon;
            if (dTarget && this.launchDestructiveJetOnTarget(dTarget, false)) {
                return true;
            }
        }

        // Phase 1 (STEADY / AGRESIF): destroy all End Crystals first using Bow/Crossbow!
        if (nearestCrystal) {
            const dc = dist3(bLoc, nearestCrystal.location);
            this.idleTicks = 0;
            if (dc <= 52.0 && this.hasClearArrowShot(dim, bLoc, nearestCrystal)) {
                if (this.ensureTempAdaptiveBowAndArrows() && this.startOrContinueRangedAttack(dim, bLoc, nearestCrystal, dc)) {
                    this.lastActionLabel = "snipe_end_crystal(" + Math.round(dc) + "m)";
                    return true;
                }
            }
            // Reposition closer to get a clear shot on the crystal (stay safely inside the End island).
            const cx = nearestCrystal.location.x, cz = nearestCrystal.location.z;
            const cRad = Math.hypot(cx, cz);
            const aimX = cRad > 45 ? cx * (40 / cRad) : cx;
            const aimZ = cRad > 45 ? cz * (40 / cRad) : cz;
            this.lastActionLabel = "approach_crystal(" + Math.round(dc) + "m)";
            if (Main.currentTick - (this.lastCombatNavTick || 0) >= 16) {
                this.lastCombatNavTick = Main.currentTick;
                this.navigateSmart(dim, aimX, aimZ, bLoc.y, 1.0, false);
            }
            return true;
        }

        // Phase 2: Fight the Ender Dragon!
        if (!dragon?.isValid) return false;
        const dLoc = dragon.location;
        const dDrag = dist3(bLoc, dLoc);
        const dragonPerched = Math.hypot(dLoc.x, dLoc.z) <= 11.5 && dLoc.y <= 70;
        this.idleTicks = 0;

        if (dragonPerched) {
            // Dragon is perched on the center portal (immune to arrows!): rush in with Sword/Rage Jump-Crit!
            this.cancelRangedDraw();
            this.setShieldBlocking(false);
            if (!this.rageModeActive && this.adaptiveCombatEnabled) {
                this.startRageMode(dim, bLoc, "Ender Dragon Perch");
            }
            if (this.rageModeActive) this.ensureRageSwordSlot();
            else this.selectBestItem(["netherite_sword", "diamond_sword", "iron_sword", "stone_sword", "_axe"]);
            if (dDrag <= 6.8) {
                this.lastActionLabel = "dragon_perch_burst";
                if (Main.currentTick - this.lastCombatTick >= 8) {
                    this.lastCombatTick = Main.currentTick;
                    try {
                        this.bot.lookAtEntity(dragon);
                        if (this.bot.isOnGround) this.bot.jump();
                        this.bot.attackEntity(dragon);
                        dragon.applyDamage(this.rageModeActive ? 14 : 9, { cause: "entityAttack", damagingEntity: this.bot });
                        try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: dLoc.x, y: dLoc.y + 1.4, z: dLoc.z }); } catch {}
                    } catch {}
                }
            } else if (Main.currentTick - (this.lastCombatNavTick || 0) >= 12) {
                this.lastCombatNavTick = Main.currentTick;
                this.lastActionLabel = "rush_dragon_perch(" + Math.round(dDrag) + "m)";
                this.navigateSmart(dim, dLoc.x, dLoc.z, dLoc.y, 1.0, false);
            }
            return true;
        }

        // Flying Dragon: snipe continuously with Bow (and Rage Wind-Vault Volley when swooping low!)
        if (dDrag <= 58.0 && this.hasClearArrowShot(dim, bLoc, dragon)) {
            if (this.ensureTempAdaptiveBowAndArrows() && this.startOrContinueRangedAttack(dim, bLoc, dragon, dDrag)) {
                this.lastActionLabel = "snipe_ender_dragon(" + Math.round(dDrag) + "m)";
                return true;
            }
        }
        // Keep near the central End island arena (radius <= 24m from portal) while tracking the Dragon.
        if (Math.hypot(bLoc.x, bLoc.z) > 26.0 && Main.currentTick - (this.lastCombatNavTick || 0) >= 20) {
            this.lastCombatNavTick = Main.currentTick;
            this.lastActionLabel = "hold_end_arena";
            this.navigateSmart(dim, 0, 0, 64, 1.0, false);
            return true;
        }
        return false;
    },

    // WITHER PHASE 2 GROUND GAP-CLOSER: Wind-Charge Jump-Slash to hit a hovering Wither Phase 2 (3.2-7.5m overhead) + Splash Healing II!
    tryWitherPhase2Counter(dim, bLoc, wither, d) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || !wither?.isValid || this.bot.isInWater || this.eatingFoodId) return false;
        if (wither.typeId !== "minecraft:wither") return false;
        const ws = this.getWitherCombatState(wither);
        if (!ws.phase2Armor || ws.spawning || ws.dying || ws.phase2Blast) return false;
        const now = Main.currentTick;

        // 1. Splash Healing II at close-mid range (4-9.5m): hurts Undead Wither + heals Ahmad & nearby players!
        if (d >= 3.5 && d <= 9.5 && now - (this.lastWitherHealSplashTick || 0) >= 160) {
            this.lastWitherHealSplashTick = now;
            this.lastActionLabel = "wither_splash_heal";
            try {
                const wLoc = wither.location;
                this.bot.lookAtEntity(wither);
                try { dim.playSound("random.glass", wLoc); } catch {}
                try { dim.spawnParticle("minecraft:heart_particle", { x: wLoc.x, y: wLoc.y + 1.4, z: wLoc.z }); } catch {}
                wither.applyDamage(12, { cause: "magic", damagingEntity: this.bot });
                try { this.bot.addEffect("instant_health", 1, { amplifier: 1, showParticles: false }); } catch {}
                for (const p of dim.getEntities({ type: "minecraft:player", location: wLoc, maxDistance: 5.5 })) {
                    if (p?.isValid && p.id !== this.bot.id) {
                        try { p.addEffect("instant_health", 1, { amplifier: 1, showParticles: false }); } catch {}
                    }
                }
                return true;
            } catch {}
        }

        // 2. Wind-Charge Jump-Slash when Wither Phase 2 hovers overhead (3.0-7.5m above feet, <= 8.5m distance)!
        const dyUp = wither.location.y - bLoc.y;
        if (this.bot.isOnGround && dyUp >= 2.8 && dyUp <= 7.8 && d <= 8.8
            && dim?.id !== "minecraft:the_end" && !this.hasAdjacentLava(dim, bLoc)
            && now - (this.lastWitherJumpSlashTick || 0) >= 65) {
            this.lastWitherJumpSlashTick = now;
            this.lastActionLabel = "wither_wind_jump_slash";
            const dx = wither.location.x - bLoc.x, dz = wither.location.z - bLoc.z;
            const h = Math.hypot(dx, dz) || 1;
            try {
                this.bot.lookAtEntity(wither);
                try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
                    try { dim.playSound("wind_charge.burst", bLoc); } catch {}
                }
                try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.3, z: bLoc.z }); } catch {}
                this.bot.applyKnockback({ x: (dx / h) * 0.55, z: (dz / h) * 0.55 }, Math.min(1.05, 0.55 + dyUp * 0.08));
                system.runTimeout(() => {
                    try {
                        if (!this.isOnline() || !wither?.isValid) return;
                        if (dist3(this.bot.location, wither.location) <= 5.5) {
                            this.bot.lookAtEntity(wither);
                            this.bot.attackEntity(wither);
                            // Smite V Undead bonus damage against Wither Phase 2!
                            wither.applyDamage(14, { cause: "entityAttack", damagingEntity: this.bot });
                            try { (this.bot.dimension || dim).spawnParticle("minecraft:critical_hit_emitter", { x: wither.location.x, y: wither.location.y + 1.2, z: wither.location.z }); } catch {}
                        }
                    } catch {}
                }, 6);
                return true;
            } catch {}
        }
        return false;
    },

    // PAUSE-THEN-RESUME: Singkirkan halangan musuh yang TERLIHAT (tidak di balik fullblock) sampai area kondusif, baru otomatis lanjut tugas utama!
    tryAutoCombat() {
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        const isTraveling = this.mode === "find_structure" || this.mode === "goto" || this.mode === "recover_loot"
            || this.mode === "go_home" || this.mode === "milestone_return" || this.mode === "haul_return";
        const isGuardMode = this.mode === "bodyguard" || this.mode === "guard_base";
        const isPeaceMode = this.combatStance === "peace";
        const isAgresifMode = this.combatStance === "agresif" || this.combatStance === "nightmare";
        const hasRanged = !!this.getRangedWeaponInfo();
        const baseRange = this.mode === "afk" ? (hasRanged ? 14 : 8)
            : (isGuardMode ? (hasRanged ? 22 : 18) : (this.mode === "follow" ? (hasRanged ? 18 : 15) : (isTraveling ? (hasRanged ? 14 : 12) : (hasRanged ? 20 : 14))));
        const range = baseRange + (isAgresifMode ? 8 : 0);

        let target = null;
        let hasAssist = false;
        let hostileCount = 0;
        let creeperCount = 0;

        const isFlyingType = (eOrTid) => {
            if (eOrTid && typeof eOrTid === "object") return this.isDynamicFlyingEntity(dim, eOrTid);
            return eOrTid === "minecraft:phantom" || eOrTid === "minecraft:ghast" || eOrTid === "minecraft:blaze" || eOrTid === "minecraft:vex" || eOrTid === "minecraft:breeze";
        };
        const canFightFlying = (e, dEnt) => {
            if (!isFlyingType(e)) return true;
            const dyUp = e.location.y - bLoc.y;
            // Jika Phantom/mob terbang/anomali terbang sudah menukik rendah dalam jangkauan pedang (<= 3.5 blok) -> serang langsung!
            if (dyUp <= 3.5 && dEnt <= 6.5) return true;
            // Jika punya Bow/Crossbow + jalur tembak bersih -> boleh lock untuk sniping!
            if (hasRanged && dyUp <= 15.0 && dEnt <= 24 && this.hasClearArrowShot(dim, bLoc, e)) return true;
            // Jika mode Elytra Combat ON & bisa langsung terbang dogfight -> boleh lock!
            if (this.elytraCombatEnabled && this.shouldStartElytraCombat(dim, bLoc, e, dEnt, 1)) return true;
            // Selain itu (tidak punya panah/terhalang kanopi & mob terbang masih tinggi di langit) -> JANGAN ditatap & muter-muter di bawahnya!
            return false;
        };

        // PRIORITAS #0: DUEL / BURU PLAYER DI STANCE NON-NIGHTMARE (STEADY / AGRESIF / PEACE -> 100% skill combat biasa, tanpa Dreadnought!)
        if (this.terminatorTargetPlayerName && this.combatStance !== "nightmare" && !this.destructiveModeEnabled) {
            const duelP = this.findOnlineHumanPlayer(this.terminatorTargetPlayerName);
            if (!duelP?.isValid || (duelP.dimension?.id || "minecraft:overworld") !== (dim.id || "minecraft:overworld")) {
                this.terminatorTargetPlayerName = "";
                this.terminatorDuelMode = false;
                this.destructiveModeEnabled = false;
            } else if (this.isPlayerCreativeOrSpectator(duelP)) {
                this.notify("§5<" + this.getBotName() + "> §f" + duelP.name + " pindah Creative, duel selesai!");
                this.terminatorTargetPlayerName = "";
                this.terminatorDuelMode = false;
                this.destructiveModeEnabled = false;
            } else {
                const duelHp = duelP.getComponent("minecraft:health")?.currentValue ?? 20;
                if (duelHp <= 0) {
                    this.notify("§a[DUEL SELESAI!] §5" + this.getBotName() + " §fberhasil mengalahkan §e" + duelP.name + "§f!");
                    this.terminatorTargetPlayerName = "";
                    this.terminatorDuelMode = false;
                    this.destructiveModeEnabled = false;
                } else {
                    target = duelP;
                    hasAssist = true;
                }
            }
        }

        // PRIORITAS #0B: TEAM WAR / BOT DUEL 1v1 RADAR GLOBAL (110m, abaikan pohon/tembok -> 100% fokus perang!)
        if (!target && WarManager.isBotInActiveWarOrDuel(this.botId)) {
            const warEnemy = WarManager.findNearestWarEnemyForBot(this, 110);
            if (warEnemy?.isValid) {
                target = warEnemy;
                hasAssist = true;
            }
        }

        // PRIORITAS #1 ABSOLUT BODYGUARD: jika ada mob yang baru saja MEMUKUL player yang dilindungi -> LANGSUNG KUNCI & HABISI DULUAN!
        if (!target && this.guardPriorityThreat?.isValid && Main.currentTick < (this.guardPriorityUntilTick || 0)
            && !this.isEntityBlacklisted(this.guardPriorityThreat.id)) {
            const dPrio = dist3(bLoc, this.guardPriorityThreat.location);
            if (dPrio <= 28 && canFightFlying(this.guardPriorityThreat, dPrio)
                && (dPrio <= 14.0 || this.hasLineOfSightToEntity(dim, bLoc, this.guardPriorityThreat))) {
                target = this.guardPriorityThreat;
                hasAssist = true;
            }
        }
        if (!target && this.assistTarget?.isValid && Main.currentTick < this.assistUntilTick && !this.isEntityBlacklisted(this.assistTarget.id)) {
            const dAssist = dist3(bLoc, this.assistTarget.location);
            if (dAssist <= (hasRanged ? 26 : 22)
                && canFightFlying(this.assistTarget, dAssist)
                && (dAssist <= 4.0 || this.hasLineOfSightToEntity(dim, bLoc, this.assistTarget))) {
                target = this.assistTarget;
                hasAssist = true;
            }
        }
        // MODE PEACE: tidak mencari/menyerang mob duluan! Hanya membela diri jika baru saja dipukul (guardPriorityThreat / assistTarget).
        if (!isPeaceMode) try {
            const scanCenter = (this.mode === "bodyguard" && this.targetPlayer?.isValid && dist3(bLoc, this.targetPlayer.location) <= 22)
                ? this.targetPlayer.location
                : ((this.mode === "guard_base" && this.guardPostLoc && dist3(bLoc, this.guardPostLoc) <= 24) ? this.guardPostLoc : bLoc);
            const nearby = dim.getEntities({ location: scanCenter, maxDistance: range });
            let bestScore = Infinity;
            for (const e of nearby) {
                if (!e.isValid || e.id === this.bot.id) continue;
                if (this.isEntityBlacklisted(e.id)) continue;
                if (this.isFriendlyEntity?.(e)) continue;
                const isRivalFaction = !!this.isEnemyEntity?.(e);
                if (e.typeId === "minecraft:player") {
                    if (!isRivalFaction || this.isPlayerCreativeOrSpectator(e)) continue;
                } else if (e.typeId === "gm1_sky:aip") {
                    continue;
                }
                // Jangan pancing mob netral (Enderman, Zombified Piglin, Iron Golem, Wolf, dll.) kecuali mereka menyerang duluan!
                if (!isRivalFaction && NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                const isHostile = isRivalFaction || this.isDynamicHostileEntity(e, isAgresifMode) || e.hasTag(EnemyData.EnemyTag);
                if (!isHostile) continue;
                const dEnt = dist3(bLoc, e.location);
                // Di siang hari, spider tidak agresif -> abaikan jika agak jauh (> 4.5m) kecuali menyerang duluan!
                if (e.typeId === "minecraft:spider" && e.id !== this.assistTarget?.id) {
                    const tod = world.getTimeOfDay();
                    if (tod < 12500 && dEnt > 4.5) continue;
                }
                const isFlyingMob = isFlyingType(e);
                if (isFlyingMob && !canFightFlying(e, dEnt)) continue;
                // Abaikan mob di gua bawah tanah atau di atas tebing curam (izinkan tinggi hingga 15 blok untuk Phantom/mob terbang saat bawa panah/Elytra!)
                const maxDy = ((hasRanged || this.elytraCombatEnabled) && isFlyingMob) ? 15.0 : (isGuardMode ? 7.0 : 6.0);
                if (Math.abs(e.location.y - bLoc.y) > maxDy) continue;
                // Jika musuh di balik full-block padat / tidak kelihatan -> JANGAN dilawan (kecuali sudah menempel jarak pukul <= 3.2m!)
                if (dEnt > 3.2 && !this.hasLineOfSightToEntity(dim, bLoc, e)) continue;
                hostileCount++;
                const isCreeper = e.typeId === "minecraft:creeper";
                const isRavager = e.typeId === "minecraft:ravager";
                const isEvoker = e.typeId === "minecraft:evocation_illager";
                const isHeavyAxe = e.typeId === "minecraft:vindicator" || e.typeId === "minecraft:piglin_brute";
                const isRanged = e.typeId === "minecraft:skeleton" || e.typeId === "minecraft:pillager"
                    || e.typeId === "minecraft:stray" || e.typeId === "minecraft:bogged" || e.typeId === "minecraft:witch";
                const heavyBonus = isEvoker ? -3.2 : ((isRavager || isHeavyAxe) ? -2.5 : 0);
                const rangedBonus = isRanged ? -1.5 : 0;
                if (isCreeper) creeperCount++;
                if (!hasAssist || isCreeper || isRavager || isEvoker) {
                    const d = dEnt;
                    // MODE BODYGUARD ANTI-TOUCH: prioritas utama berdasarkan jarak ke PLAYER yang dilindungi (potong mob sebelum sempat mendekati player!)
                    let score = d - (isRivalFaction ? 14.0 : 0) - (isCreeper ? 4.0 : 0) + heavyBonus + rangedBonus;
                    if (this.mode === "bodyguard" && this.targetPlayer?.isValid) {
                        const dToPlayer = dist3(this.targetPlayer.location, e.location);
                        const closePlayerUrgent = dToPlayer <= 6.5 ? -12.0 : (dToPlayer <= 11.0 ? -5.0 : 0);
                        score = dToPlayer * 1.25 + closePlayerUrgent - (isCreeper ? 4.5 : 0) + heavyBonus + rangedBonus;
                    }
                    if (score < bestScore) { bestScore = score; target = e; }
                }
            }
        } catch {}
        if (hasAssist && hostileCount === 0) hostileCount = 1;

        if (!target) {
            this.cancelRangedDraw();
            this.setShieldBlocking(false);
            this.cleanupTempSpear();
            if (this.indoorWardenCbUsed && !this.isAirCombatActive()) {
                this.indoorWardenCbUsed = false;
                this.cleanupTempFireworkCrossbow();
            }
            if (this.adaptiveBowUsed && !this.isAirCombatActive()) {
                this.cleanupTempAdaptiveBow();
            }
            this.creeperCloseSinceTick = 0;
            this.combatTargetId = null;
            if (this.clearingThreatsActive) {
                this.clearingThreatsActive = false;
                this.lastWorkNavTick = 0;
                this.lastRoamNavTick = 0;
                this.navTargetKey = null;
                if (this.mode !== "free" && this.mode !== "afk" && Main.currentTick - this.lastConduciveAnnounceTick >= 200) {
                    this.lastConduciveAnnounceTick = Main.currentTick;
                    this.notify("§a[Kondusif] §5" + this.getBotName() + " §fhalangan musuh bersih! Melanjutkan tugas utama: §e" + this.mode + "§f.");
                }
            }
            return false;
        }

        const d = dist3(bLoc, target.location);
        const wantSnipe = hasRanged && this.shouldUseRangedCombat(target, d);
        if (this.combatTargetId !== target.id) {
            this.combatTargetId = target.id;
            this.combatStartTick = Main.currentTick;
            this.combatStartDist = d;
        } else if (!wantSnipe && Main.currentTick - this.combatStartTick > 60) {
            if (d > 3.5 && d >= this.combatStartDist - 0.8) {
                // Tidak bisa mendekat selama 3 detik -> blacklist 60 detik agar tidak pernah looping!
                this.blacklistEntity(target.id, 60);
                this.combatTargetId = null;
                return false;
            }
            this.combatStartTick = Main.currentTick;
            this.combatStartDist = d;
        }

        // Jeda tugas utama sementara (TANPA mengubah mode / planQueue / timer tugas!)
        this.idleTicks = 0;
        this.noBlockTicks = 0;
        if (this.mode !== "free" && this.mode !== "afk") {
            if (this.modeExpiresTick > 0) this.modeExpiresTick += 10;
            if (!this.clearingThreatsActive) {
                this.clearingThreatsActive = true;
                // WORK-SITE CHECKPOINT: rekam posisi & arah galian terakhir sebelum meninggalkan titik kerja untuk melawan monster!
                const isWorkMode = !!ORE_TARGETS[this.mode] || this.mode === "logging" || this.mode === "surface"
                    || this.mode === "build" || this.mode === "farm" || this.mode === "replant";
                if (isWorkMode && !this.savedWorkAnchor) {
                    this.savedWorkAnchor = {
                        x: Math.floor(bLoc.x) + 0.5,
                        y: Math.floor(bLoc.y),
                        z: Math.floor(bLoc.z) + 0.5,
                        mode: this.mode,
                        mineHeading: this.mineHeading,
                        ascentHeading: this.ascentHeading,
                        surfaceShaftAnchor: this.surfaceShaftAnchor ? { ...this.surfaceShaftAnchor } : null,
                        targetBlock: this.breakingLoc ? { x: this.breakingLoc.x, y: this.breakingLoc.y, z: this.breakingLoc.z } : null,
                        savedTick: Main.currentTick
                    };
                    this.returnWorkTicks = 0;
                    this.lastReturnWorkNavTick = 0;
                }
                if ((creeperCount > 0 || hostileCount >= 2) && Main.currentTick - this.lastThreatAnnounceTick >= 300) {
                    this.lastThreatAnnounceTick = Main.currentTick;
                    const desc = creeperCount > 0
                        ? ("creeper" + (hostileCount > 1 ? " & " + hostileCount + " musuh" : ""))
                        : (hostileCount + " musuh");
                    this.notify("§c[Siaga] §5" + this.getBotName() + " §fmenyingkirkan halangan (§e" + desc + "§f) dulu sebelum lanjut §b" + this.mode + "§f!");
                }
            }
        }

        this.lastActionLabel = "combat:" + target.typeId.replace("minecraft:", "") + (hostileCount > 1 ? "(" + hostileCount + ")" : "");
        this.areaStuckTicks = 0;
        this.trapStuckTicks = 0;
        if (this.breakingLoc) {
            try { this.bot.stopBreakingBlock(); } catch {}
            this.breakingLoc = null;
            this.breakingTypeId = null;
        }

        // PENGAMAN LEDAKAN WITHER DI DARAT (jika sedang spawn / transisi 50% / mati HP <= 2): JANGAN tebas angin, mundur cepat >= 15m!
        if (target.typeId === "minecraft:wither") {
            const ws = this.getWitherCombatState(target);
            if (ws.spawning || ws.dying || ws.phase2Blast) {
                this.cancelRangedDraw();
                this.setShieldBlocking(false);
                this.lastActionLabel = "wither_dodge_blast";
                if (d < 16) {
                    const ret = this.computeSmartRetreatSpot(dim, bLoc, target.location, 8.0);
                    if (ret.spot) {
                        try { this.bot.moveToLocation(ret.spot, { speed: 1.0 }); } catch {}
                    }
                }
                return true;
            }
            // WITHER PHASE 2 COUNTER: Splash Healing II + Wind-Charge Jump-Slash saat Wither melayang di gua!
            if (!isPeaceMode && this.tryWitherPhase2Counter(dim, bLoc, target, d)) {
                return true;
            }
        }

        // BODYGUARD RESCUE PEEL: jika player yang dikawal dikeroyok / HP kritis -> langsung Wind Charge Peel + Splash Healing II!
        if (!isPeaceMode && this.mode === "bodyguard" && this.tryBodyguardRescuePeel(dim, bLoc)) {
            return true;
        }

        // JURUS ANTI-GANGBANG (Mode Adaptif ON, non-Peace): Wind Charge -> MODE RAGE Full Diamond!
        if (!isPeaceMode && this.adaptiveCombatEnabled && !this.rageModeActive && this.tryWindChargeBurst(dim, bLoc)) {
            if (!this.rageModeActive) return true;
        }

        // INDOOR / CAVE TACTICAL SPLASH: Weakness + Slowness ke Vindicator/Brute/Ravager atau kerumunan ruang sempit!
        if (!isPeaceMode && this.tryIndoorDebuffSplash(dim, bLoc, target, d)) {
            return true;
        }

        // GAP-CLOSER FINISHER: Wind-Charge Leap -> Mace Smash untuk mengeksekusi musuh sekarat di 6-11m!
        if (!isPeaceMode && !this.rageModeActive && this.tryWindChargeMaceFinisher(dim, bLoc, target, d)) {
            return true;
        }

        // ENDER PEARL BACKSTAB: teleport ke belakang Witch/Evoker/Skeleton/Pillager yang terus jaga jarak!
        if (!isPeaceMode && !this.rageModeActive && this.tryEnderPearlBackstab(dim, bLoc, target, d)) {
            return true;
        }

        // STORM VAULT RAGE RANGED + CRIMSON WARHORSE RAGE (7-15.5m tanah lapang!) + OVERRIDE ANTI-KEPUNG VEX/MOB (<= 5.5m):
        // - Jika ada Vex/mob masuk <= 5.5m saat lagi Rage Ranged -> TEMPEST DRAW BURST (cabut Pedang Rage + ledakan 3D 4.5m -> langsung Close Combat)!
        // - Jika tanah lapang terbuka & jarak 7.0-15.5m -> CRIMSON WARHORSE RAGE COMBO (Kavaleri Rage Pola Bintang + Tombak Shockwave)!
        // - Jika sekitar aman (> 5.5m) & target jauh (> 9.5m) / terbang tinggi / Vex jauh (> 6.5m) -> Busur Rage Rapid-Draw + 3-Hit Storm + Wind-Vault!
        if (!isPeaceMode && this.rageModeActive && !this.bot.isInWater) {
            if (this.rageWindVaultVolleyActive) return true;
            const closeSwarm = this.countCloseCrowdHostiles(dim, bLoc, 5.5);
            if (closeSwarm.count >= 1) {
                if (this.rangedDrawing || this.rangedTarget) {
                    this.triggerTempestDrawBurst(dim, bLoc);
                }
            } else if (this.shouldStartCavalryCombat(dim, bLoc, target, d, hostileCount) && this.startCavalryCombat(dim, bLoc, target)) {
                return true;
            } else {
                const isHighFlying = isFlyingType(target) && target.typeId !== "minecraft:vex" && (d > 6.5 || (target.location.y - bLoc.y) > 3.5);
                const isFarVex = target.typeId === "minecraft:vex" && d > 6.5;
                if ((d > 9.5 || isHighFlying || isFarVex) && d <= 26.0 && this.hasClearArrowShot(dim, bLoc, target)) {
                    if ((hasRanged || this.ensureTempAdaptiveBowAndArrows()) && this.startOrContinueRangedAttack(dim, bLoc, target, d)) {
                        return true;
                    }
                }
            }
        }

        // 1. GEROMBOLAN MUSUH (>= 2 mob ngumpul radius 8m) & player aman >= 6.5m -> tembak Crossbow Roket Merah 7-Star DULUAN!
        if (!isPeaceMode && !this.rageModeActive && this.tryCrowdFireworkCrossbow(dim, bLoc, target, d, false)) {
            return true;
        }

        // 2. BUSUR ALAMI JARAK JAUH (14.5-26m): cicil panah alami DULUAN sebelum memanggil Kuda Kavaleri!
        if (!isPeaceMode && !this.rageModeActive && d > 14.5 && d <= 26.0 && !this.bot.isInWater && this.hasClearArrowShot(dim, bLoc, target)) {
            if ((hasRanged || (this.adaptiveCombatEnabled && this.ensureTempAdaptiveBowAndArrows()))
                && this.startOrContinueRangedAttack(dim, bLoc, target, d)) {
                return true;
            }
        }

        // 3. SKY-RIDER HAPPY GHAST (Udara — pengganti Elytra): aktif di ruang terbuka (Hybrid dengan Kavaleri untuk mob terbang/Boss/4+ mob)!
        if (!isPeaceMode && !this.rageModeActive && this.shouldStartSkyRiderCombat(dim, bLoc, target, d, hostileCount) && this.startSkyRiderCombat(dim, bLoc, target, this.isDynamicBossEntity(target))) {
            return true;
        }
        // MOTHERSHIP SHADOW WISP SWARM (Agresif saat menghadapi rival War/Duel, gerombolan >= 3, Boss, atau Rage):
        const isWarRivalTarget = !!this.isEnemyEntity?.(target);
        if ((this.combatStance === "agresif" || (isWarRivalTarget && this.combatStance === "nightmare"))
            && (isWarRivalTarget || hostileCount >= 3 || this.isDynamicBossEntity(target) || this.rageModeActive)
            && typeof this.trySummonAllyDrones === "function") {
            this.trySummonAllyDrones(dim, bLoc, target, this.combatStance === "nightmare" ? "nightmare" : "agresif");
        }

        // 4. KAVALERI DARAT POLA BINTANG (7.0-14.5m, non-Rage darat, bisa tembak Crossbow Roket dari punggung kuda!):
        if (!isPeaceMode && !this.rageModeActive && this.shouldStartCavalryCombat(dim, bLoc, target, d, hostileCount) && this.startCavalryCombat(dim, bLoc, target)) {
            return true;
        }

        // 5. BUSUR ALAMI JARAK MENENGAH-JAUH (7.0-14.5m saat indoor/tidak berkuda):
        if (!isPeaceMode && !this.rageModeActive && d >= 7.0 && d <= 26.0 && !this.bot.isInWater && this.hasClearArrowShot(dim, bLoc, target)) {
            if ((hasRanged || (this.adaptiveCombatEnabled && this.ensureTempAdaptiveBowAndArrows()))
                && this.startOrContinueRangedAttack(dim, bLoc, target, d)) {
                return true;
            }
        }

        // 6. AUTO-SWITCH PANAH (mode klasik / fallback):
        if (!this.rageModeActive && wantSnipe && this.startOrContinueRangedAttack(dim, bLoc, target, d)) {
            return true;
        }
        this.cancelRangedDraw();

        // HIGH-GROUND MACE AMBUSH DROP: jika Ahmad di atas pohon / atap / tebing (>= 3.5 blok di atas musuh, <= 8m mendatar) -> JANGAN bengong ditahan Cliff Brake, langsung terjun MACE SMASH ke bawah!
        if (!isPeaceMode && !this.bot.isInWater && this.tryHighGroundMaceAmbush(dim, bLoc, target)) {
            return true;
        }

        // MID-RANGE SPEAR DARAT (jarak 3.4-6.0m saat berjalan kaki / di gua / Mode Adaptif OFF): tusuk Tombak jarak aman sebelum musuh mepet!
        if (!this.rageModeActive && this.tryMidRangeSpearAttack(dim, bLoc, target, d)) {
            return true;
        }

        // ANTI-TATAP PHANTOM/ANOMALI TERBANG DI LANGIT: jika Elytra & Panah gagal aktif padahal mob terbang masih tinggi (> 3.6 blok di atas) -> lepas lock!
        if (isFlyingType(target) && (target.location.y - bLoc.y) > 3.6) {
            this.setShieldBlocking(false);
            this.combatTargetId = null;
            return false;
        }

        if (this.rageModeActive) {
            // Hapus sisa slow_falling dari Wind-Vault saat sudah masuk Close Combat Rage (0% melayang lucu!)
            try { this.bot.removeEffect("slow_falling"); } catch {}
            this.ensureRageOffhandShield(false);
            if (this.rageMaceDiveActive) {
                this.ensureRageMaceSlot();
                return true;
            }
            this.ensureRageSwordSlot();
            // CLOSE COMBAT RAGE COMBO 1: Crimson Dash Slash (4.5-9.2m) menutup jarak kilat!
            if (d >= 4.5 && d <= 9.2 && this.tryRageCrimsonDashSlash(dim, bLoc, target, d)) {
                return true;
            }
            // CLOSE COMBAT RAGE COMBO 2: Shield Bash Counter (<= 3.8m) saat dikepung / menangkis musuh berat!
            if (d <= 3.8 && this.tryRageShieldBashCounter(dim, bLoc, target, d)) {
                return true;
            }
        }

        // SMART SHIELD PARRY & BLOCK: tangkis Creeper darurat, Ravager Stun-Parry, pantul panah Skeleton, & Parry melee!
        if (this.tryShieldParryAndBlock(dim, bLoc, target, d)) {
            if (this.rageModeActive && d <= 3.8) this.tryRageShieldBashCounter(dim, bLoc, target, d);
            return true;
        }

        if (!this.rageModeActive) {
            this.selectBestItem(["netherite_sword", "diamond_sword", "iron_sword", "stone_sword", "wooden_sword", "_axe"]);
        }
        try {
            this.setShieldBlocking(false);
            this.bot.lookAtEntity(target);
            const isCreeper = target.typeId === "minecraft:creeper";
            const isHeavyAxe = target.typeId === "minecraft:vindicator" || target.typeId === "minecraft:piglin_brute";
            const isWitherSkel = target.typeId === "minecraft:wither_skeleton";

            // TRIK PRO NETHER FORTRESS (Wither Skeleton tinggi 2.4 blok vs Ahmad 1.8 blok):
            // Di Nether, pasang 1 blok palang di tinggi Y+2 di depan Wither Skeleton agar nyangkut dan bisa ditebas aman!
            if (isWitherSkel && dim?.id === "minecraft:nether" && !this.noBreakMode
                && d >= 2.4 && d <= 4.6 && Math.abs(target.location.y - bLoc.y) <= 0.7
                && Main.currentTick - (this.lastWitherLintelTick || 0) >= 60 && this.hasScaffoldBlock(false)) {
                try {
                    const ux = (target.location.x - bLoc.x) / (d || 1);
                    const uz = (target.location.z - bLoc.z) / (d || 1);
                    const lx = Math.floor(bLoc.x + ux * 1.4);
                    const ly = Math.floor(bLoc.y) + 2;
                    const lz = Math.floor(bLoc.z + uz * 1.4);
                    const lintelPos = { x: lx, y: ly, z: lz };
                    const curL = dim.getBlock(lintelPos);
                    if (curL && curL.isAir && !this.isPosProtected(lintelPos, dim?.id)) {
                        const sc = this.consumeOneScaffoldBlock(false);
                        if (sc) {
                            dim.setBlockType(lintelPos, sc);
                            this.lastWitherLintelTick = Main.currentTick;
                            try { dim.playSound("dig.stone", { x: lx + 0.5, y: ly + 0.5, z: lz + 0.5 }); } catch {}
                        }
                    }
                } catch {}
            }

            const meleeReach = target.typeId === "minecraft:wither" ? 4.6 : (this.rageModeActive ? 4.0 : (isCreeper ? 3.8 : 3.5));
            const savedTLoc = { x: target.location.x, y: target.location.y, z: target.location.z };
            if (d <= meleeReach) {
                if (Main.currentTick - this.lastCombatTick >= (isCreeper ? 8 : 10)) {
                    this.lastCombatTick = Main.currentTick;
                    const isParryCounter = !this.rageModeActive && Main.currentTick <= (this.parryCounterReadyUntilTick || 0);
                    this.normalMeleeHits = (this.normalMeleeHits || 0) + 1;
                    const wantJumpCrit = !this.rageModeActive && !isCreeper && !this.bot.isInWater
                        && (isParryCounter || this.normalMeleeHits % 2 === 0);

                    if (isParryCounter) {
                        this.parryCounterReadyUntilTick = 0;
                        // Heavy axe counter against Ravager / armored bruisers after a successful parry.
                        if (target.typeId === "minecraft:ravager" || isHeavyAxe) {
                            this.selectBestItem(["netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "netherite_sword", "diamond_sword", "iron_sword"]);
                        }
                    }

                    if (wantJumpCrit && this.bot.isOnGround && this.getCeilingClearanceAbove(dim, bLoc.x, bLoc.y + 1, bLoc.z, 3) >= 3) {
                        try { this.bot.jump(); } catch {}
                    }

                    this.bot.attackEntity(target);
                    // MODE PEACE DEFENSIVE KNOCKBACK ONLY: pukul mundur 1x lalu lepas kejaran agar tidak memburu mob sampai mati!
                    if (isPeaceMode && !this.terminatorTargetPlayerName && target?.isValid) {
                        try {
                            const kdx = savedTLoc.x - bLoc.x, kdz = savedTLoc.z - bLoc.z;
                            const kh = Math.hypot(kdx, kdz) || 1;
                            target.applyKnockback({ x: (kdx / kh) * 0.88, z: (kdz / kh) * 0.88 }, 0.30);
                            if (this.assistTarget?.id === target.id) this.assistTarget = null;
                            this.lastActionLabel = "peace_defensive_push";
                        } catch {}
                    }
                    // SMITE V BONUS AGAINST WITHER (Undead boss with 600 HP in Bedrock):
                    if (!isPeaceMode && target.typeId === "minecraft:wither" && target?.isValid) {
                        try {
                            target.applyDamage(8, { cause: "entityAttack", damagingEntity: this.bot });
                            try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: savedTLoc.x, y: savedTLoc.y + 1.2, z: savedTLoc.z }); } catch {}
                        } catch {}
                    }
                    if (wantJumpCrit && target?.isValid) {
                        try {
                            const critBonus = isParryCounter ? 5 : 3;
                            target.applyDamage(critBonus, { cause: "entityAttack", damagingEntity: this.bot });
                            const kdx = savedTLoc.x - bLoc.x, kdz = savedTLoc.z - bLoc.z;
                            const kh = Math.hypot(kdx, kdz) || 1;
                            // W-Tap sprint-reset knockback to keep clean spacing on normal ground melee.
                            target.applyKnockback({ x: (kdx / kh) * 0.50, z: (kdz / kh) * 0.50 }, 0.22);
                            try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: savedTLoc.x, y: savedTLoc.y + 1.1, z: savedTLoc.z }); } catch {}
                            this.lastActionLabel = isParryCounter ? "parry_counter_crit" : "jump_crit_wtap";
                        } catch {}
                    }
                    // PRO SPRINT-KNOCKBACK ANTI-CREEPER: pental Creeper mundur 3-4 blok tiap tebasan (sumbu langsung batal, mati dalam 2-3 hit tanpa Ahmad lari jauh!)
                    if (isCreeper && target?.isValid) {
                        try {
                            const kdx = savedTLoc.x - bLoc.x, kdz = savedTLoc.z - bLoc.z;
                            const kh = Math.hypot(kdx, kdz) || 1;
                            target.applyKnockback({ x: (kdx / kh) * 0.82, z: (kdz / kh) * 0.82 }, 0.24);
                        } catch {}
                    }
                    if (this.rageModeActive) {
                        this.rageMeleeHitCount = (this.rageMeleeHitCount || 0) + 1;
                        if (this.rageMeleeHitCount % 4 === 0 && target?.isValid) {
                            this.triggerRageLeapSlam(dim, bLoc, target);
                        } else {
                            this.triggerDiveSweepingShockwave(dim, target?.isValid ? target.location : savedTLoc, target?.isValid ? target : null, true);
                        }
                    }
                }
                // Creeper sudah terpental oleh Sprint-Knockback -> HANYA geser mundur singkat (2.2m) jika masih terlalu mepet (< 2.4m) & belum 1-hit mati!
                const creeperHp = isCreeper ? (target?.getComponent?.("minecraft:health")?.currentValue ?? 20) : 20;
                if (target?.isValid && isCreeper && d < 2.4 && creeperHp > 7) {
                    const ret = this.computeSmartRetreatSpot(dim, bLoc, savedTLoc, 2.6);
                    if (ret.spot) {
                        this.bot.moveToLocation(ret.spot, { speed: 1.0 });
                    } else if (this.hasEquippedShield()) {
                        this.bot.stopMoving();
                        this.setShieldBlocking(true, target);
                    }
                } else if (target?.isValid && (isHeavyAxe || isWitherSkel) && d < 2.9) {
                    // Kiting Vindicator / Piglin Brute / Wither Skeleton supaya tidak kena kapak atau efek Wither!
                    const ret = this.computeSmartRetreatSpot(dim, bLoc, savedTLoc, 4.0);
                    if (ret.spot) this.bot.moveToLocation(ret.spot, { speed: 1.0 });
                }
            } else if (target?.isValid && Main.currentTick - this.lastCombatNavTick >= (isCreeper ? 10 : 16)) {
                this.lastCombatNavTick = Main.currentTick;
                this.bot.navigateToEntity(target, 1.0);
            }
        } catch {}
        return true;
    },

    tryPickupNearbyItem(dim, bLoc) {
        // JANGAN pernah loncat turun dari pillar hanya demi memungut drop log di bawah! Tunggu selesai tebang & turun bersih dulu!
        if (this.pillarBlocks.length > 0) return false;
        const tunnelingOre = (this.deepMiningActive || !!this.surfaceShaftAnchor) && this.mode !== "mining_stone";
        try {
            const items = dim.getEntities({ type: "minecraft:item", location: bLoc, maxDistance: 6 });
            let nearest = null;
            let bestD = Infinity;
            for (const it of items) {
                if (!it?.isValid || this.isEntityBlacklisted(it.id)) continue;
                if (Math.abs(it.location.y - bLoc.y) > 3.0) continue;
                // Jangan mepet tembok rumah, masuk lubang buntu, atau masuk lava demi pungut item; untuk air dalam hanya skip sampah receh (item berharga tetap dipungut!)
                if (this.isBlockedByWallToPos(dim, bLoc, it.location)) continue;
                if (this.isPitTrapSpot(dim, it.location.x, it.location.y, it.location.z)) continue;
                if (this.hasAdjacentLava(dim, it.location)) continue;
                if (!this.bot.isInWater && this.isWaterAtOrBelow(dim, it.location)) {
                    const dropId = (it.getComponent("minecraft:item")?.itemStack?.typeId || "").toLowerCase();
                    const isCheapWetJunk = JUNK_ITEMS.has(dropId) || dropId === "minecraft:stick" || dropId === "minecraft:rotten_flesh"
                        || dropId === "minecraft:leaf_litter" || dropId === "minecraft:dirt" || dropId === "minecraft:gravel"
                        || dropId === "minecraft:sand" || dropId === "minecraft:feather" || dropId === "minecraft:bone"
                        || dropId === "minecraft:string" || dropId === "minecraft:wheat_seeds";
                    if (isCheapWetJunk) continue;
                }
                if (tunnelingOre) {
                    // Saat sedang menggali lorong/tangga tambang -> JANGAN balik kanan naik tangga cuma demi dirt/cobblestone/gravel! Hanya pungut ore/mineral berharga!
                    const itemId = (it.getComponent("minecraft:item")?.itemStack?.typeId || "").toLowerCase();
                    const isBulkRock = itemId === "minecraft:dirt" || itemId === "minecraft:cobblestone" || itemId === "minecraft:cobbled_deepslate"
                        || itemId === "minecraft:gravel" || itemId === "minecraft:sand" || itemId === "minecraft:andesite"
                        || itemId === "minecraft:diorite" || itemId === "minecraft:granite" || itemId === "minecraft:tuff"
                        || itemId === "minecraft:clay_ball" || itemId === "minecraft:flint" || itemId === "minecraft:leaf_litter"
                        || JUNK_ITEMS.has(itemId);
                    if (isBulkRock) continue;
                }
                const d = dist3(bLoc, it.location);
                if (d < bestD) { bestD = d; nearest = it; }
            }
            if (!nearest) {
                this.pickupTargetId = null;
                return false;
            }

            if (this.pickupTargetId !== nearest.id) {
                this.pickupTargetId = nearest.id;
                this.pickupStartTick = Main.currentTick;
            } else if (Main.currentTick - this.pickupStartTick > 70) {
                // Gagal pungut dalam 3.5 detik -> skip item ini agar tidak nyangkut!
                this.blacklistEntity(nearest.id, 25);
                this.pickupTargetId = null;
                return false;
            }

            if (bestD > 1.0) {
                this.lastActionLabel = "pickup";
                if (Main.currentTick - this.lastPickupNavTick >= 15) {
                    this.lastPickupNavTick = Main.currentTick;
                    const navRes = this.bot.navigateToLocation(nearest.location, 1.0);
                    if (!navRes?.isFullPath) {
                        this.bot.moveToLocation(nearest.location, { speed: 1.0 });
                    }
                }
                return true;
            }
        } catch {}
        return false;
    },

    recordEvent(msg) {
        if (!msg) return;
        const clean = String(msg).slice(0, 70);
        this.recentEvents.push(clean);
        if (this.recentEvents.length > 6) this.recentEvents.shift();
    },

    getRecentEventsSummary() {
        if (!this.recentEvents || this.recentEvents.length === 0) return "belum ada";
        return this.recentEvents.join("; ");
    }
};
