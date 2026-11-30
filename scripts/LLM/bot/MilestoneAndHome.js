import { EquipmentSlot, TicksPerSecond, world } from "@minecraft/server";
import { ORE_TARGETS, LOG_TYPES, dist3 } from "LLM/bot/BotConstants";

export const MilestoneAndHome = {
    setHomeHere(player = null) {
        if (!this.isOnline()) return false;
        const dim = this.bot.dimension || overworld;
        const ref = (player?.isValid && dist3(player.location, this.bot.location) <= 24) ? player.location : this.bot.location;
        // Jika ada chest/barrel dalam 14 blok -> kaitkan koordinat rumah dekat chest agar setor otomatis selalu tepat sasaran!
        const nearChest = this.findNearestChestWithSpace(dim, ref, 14) || this.findChestContainingItems(dim, ref, 14, null);
        const anchor = nearChest || { x: Math.floor(ref.x), y: Math.floor(ref.y), z: Math.floor(ref.z) };
        this.homeLocation = { x: Math.floor(anchor.x), y: Math.floor(anchor.y), z: Math.floor(anchor.z) };
        try {
            world.setDynamicProperty(this.getHomeKey(), JSON.stringify(this.homeLocation));
        } catch {}
        this.recordEvent("set base di X:" + this.homeLocation.x + " Z:" + this.homeLocation.z);
        try {
            this.recordSpatialMemory?.("poi", "home", dim?.id || "minecraft:overworld", this.homeLocation, "base");
        } catch {}
        const chestNote = nearChest ? " §7(terhubung langsung ke chest rumah!)" : "";
        this.notify("§a[Base] §5" + this.getBotName() + " §fmenyimpan lokasi Base permanen di §eX:" + this.homeLocation.x + " Y:" + this.homeLocation.y + " Z:" + this.homeLocation.z + "§f!" + chestNote);
        return true;
    },

    startGoHome(player = null) {
        if (!this.isOnline()) return false;
        // Jika Base belum di-set manual tapi sudah ada Zona Aman yang ditandai -> otomatis jadikan titik tengah Zona Aman #1 sebagai Base!
        if (!this.homeLocation && Array.isArray(this.safeZones) && this.safeZones.length > 0) {
            const z0 = this.safeZones[0];
            this.homeLocation = {
                x: Math.floor((z0.minX + z0.maxX) / 2),
                y: typeof z0.y === "number" ? z0.y : 64,
                z: Math.floor((z0.minZ + z0.maxZ) / 2)
            };
        }
        if (!this.homeLocation) {
            this.notify("§e[Base] Base/Zona Aman belum di-set! Tandai Zona Aman di menu atau bilang 'Ahmad set base di sini' dulu.");
            this.setMode("afk", player, 0, "all", false);
            return true;
        }
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.targetPlayer = player || this.targetPlayer;
        this.goHomeCoopPlayer = (player?.isValid && dist3(this.bot.location, player.location) <= 28) ? player : null;
        this.mode = "go_home";
        this.modeExpiresTick = Main.currentTick + 420 * TicksPerSecond;
        this.idleTicks = 0;
        this.lastMovePos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        const d = Math.round(Math.hypot(this.bot.location.x - this.homeLocation.x, this.bot.location.z - this.homeLocation.z));
        this.notify("§b[Base] §5" + this.getBotName() + " §fpulang menuju Base §eX:" + this.homeLocation.x + " Z:" + this.homeLocation.z + " §7(~" + d + " blok)!");
        return true;
    },

    // Fly or travel directly to a saved Safe Zone.
    // When autoPickupPlayer is true and the bot is far from the player, the bot teleports next to the player first so Happy Ghast boarding works in one click.
    startGotoSafeZone(zone, player = null, autoPickupPlayer = true) {
        if (!this.isOnline() || !zone) return false;
        const gx = Math.floor((zone.minX + zone.maxX) / 2);
        const gz = Math.floor((zone.minZ + zone.maxZ) / 2);
        const gy = typeof zone.y === "number" ? zone.y : 64;
        if (autoPickupPlayer && player?.isValid) {
            const sameDim = (player.dimension?.id || "minecraft:overworld") === (this.bot.dimension?.id || "minecraft:overworld");
            const playerDistToZone = Math.hypot(player.location.x - gx, player.location.z - gz);
            const botDistToPlayer = sameDim ? dist3(this.bot.location, player.location) : Infinity;
            if (playerDistToZone > 24 && botDistToPlayer > 20) {
                this.teleportToPlayer(player);
            }
        }
        this.haulConfig = null;
        if (this.milestoneLoop?.active) {
            this.milestoneLoop = null;
            this.saveMilestoneLoop();
        }
        this.doorWaypoint = null;
        this.ghastCooldownUntilTick = 0;
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.gotoTarget = { x: gx, y: gy, z: gz, label: zone.name || "Zona Aman", zoneId: zone.id || "" };
        this.lastGotoReportTick = Main.currentTick;
        this.targetPlayer = player || this.targetPlayer;
        this.playerCommandActive = true;
        this.playerCommandOwner = player?.name || "Player";
        this.coopTravelPlayer = (player?.isValid && dist3(this.bot.location, player.location) <= 28) ? player : null;
        this.mode = "goto";
        this.modeExpiresTick = Main.currentTick + 600 * TicksPerSecond;
        this.idleTicks = 0;
        this.lastMovePos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        const d = Math.round(Math.hypot(this.bot.location.x - gx, this.bot.location.z - gz));
        this.sendFeedback("§b[Zona] §5" + this.getBotName() + " §fberangkat ke §e" + (zone.name || "Zona Aman") + " §7(X:" + gx + " Z:" + gz + ", ~" + d + " blok).", player);
        return true;
    },

    // SMART TRAVEL TRANSPORT: Wind Charge -> Happy Ghast 20Hz (> 45m atau Ekspedisi/Pulang Bersama > 26m), Travel Horse (28-220m daratan datar terbuka), atau Jalan Kaki!
    trySmartTravelToward(dim, bLoc, destX, destY, destZ, label = "tujuan") {
        const horiz = Math.hypot(bLoc.x - destX, bLoc.z - destZ);
        const coopCandidate = this.mode === "go_home" ? this.goHomeCoopPlayer : ((this.mode === "find_structure" || this.mode === "goto") ? this.coopTravelPlayer : null);
        const wantsCoop = !!(coopCandidate?.isValid && dist3(bLoc, coopCandidate.location) <= 28 && horiz > 26);
        if ((horiz > 45 || wantsCoop) && this.startGhastTravelTo(dim, bLoc, destX, destY ?? 64, destZ, label, null, wantsCoop, false)) {
            if (wantsCoop) {
                if (this.mode === "go_home") this.goHomeCoopPlayer = null;
                else this.coopTravelPlayer = null;
            }
            return true;
        }
        if (horiz >= 28 && horiz <= 220 && this.startTravelHorseTo(dim, bLoc, destX, destZ, label, null)) {
            return true;
        }
        return this.walkTowardPoint(dim, bLoc, destX + 0.5, destZ + 0.5);
    },

    tickGoHomeMode(dim, bLoc) {
        if (!this.homeLocation) {
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        const h = this.homeLocation;
        const dist = Math.hypot(bLoc.x - h.x, bLoc.z - h.z);
        this.lastActionLabel = "go_home(" + Math.round(dist) + "m)";
        if (dist <= 8 && Math.abs(bLoc.y - h.y) <= 8) {
            this.deepMiningActive = false;
            this.ascentHeading = -1;
            this.recordEvent("sampai di Base");
            this.notify("§a[Base] §5" + this.getBotName() + " §fsudah sampai di Base!");
            // 1. Lebur ore & masak semua daging/ikan mentah jadi steak/makanan matang dulu!
            const fPos = this.findNearestFurnace(dim, bLoc, 18);
            if (fPos) {
                this.runSmeltAtFurnace(dim, { x: fPos.x + 0.5, y: fPos.y + 0.5, z: fPos.z + 0.5 }, "all");
            } else {
                this.tryAutoCookMeat(dim, bLoc, true);
            }
            // 2. Jika ada barang lebih (di luar esensial: 20 kayu, 12 iron, 5 diamond, 12 makanan, 32 obor, 48 scaffold) & ada chest rumah -> langsung setor!
            const surplusIds = this.getSampleItemIdsForStore("all");
            if (surplusIds.length > 0) {
                if (this.findNearestChestWithSpace(dim, bLoc, 20, surplusIds)) {
                    this.baseChestsFullUntilTick = 0;
                    this.startStoreChest("all", this.targetPlayer);
                    return;
                }
                // Semua chest di Base sedang penuh -> beri jeda 5 menit agar tidak loop spam "Pulang Setor!" tiap 10 detik!
                this.baseChestsFullUntilTick = Main.currentTick + 300 * TicksPerSecond;
            }
            // 3. Cek restock perlengkapan/armor/bekal dari chest rumah sebelum keluar lagi!
            const homeZone = this.safeZones.find((z) => h.x >= z.minX && h.x <= z.maxX && h.z >= z.minZ && h.z <= z.maxZ)
                || { name: "Base Rumah", minX: h.x - 20, maxX: h.x + 20, minZ: h.z - 20, maxZ: h.z + 20, y: h.y };
            this.restockAndEquipFromSafeZone(dim, homeZone, bLoc);
            // 4. JAGA BASE SAAT MALAM: jika hari sudah malam & tidak ada tugas aktif -> patroli jaga Base sampai fajar!
            const tod = world.getTimeOfDay();
            const isNightNow = tod >= 12500 && tod <= 23200;
            if (isNightNow && !this.playerCommandActive && !this.haulConfig && !this.milestoneLoop?.active) {
                this.autoNightGuard = true;
                this.guardPostLoc = { x: h.x, y: h.y, z: h.z };
                this.mode = "guard_base";
                this.modeExpiresTick = Main.currentTick + 600 * TicksPerSecond;
                this.notify("§b[Base] §5" + this.getBotName() + " §fsudah malam — berjaga di sekitar Base sampai pagi!");
                return;
            }
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        // Jika masih di gua/bawah level Base -> gali tangga naik ke permukaan dulu!
        const fxH = Math.floor(bLoc.x), fyH = Math.floor(bLoc.y), fzH = Math.floor(bLoc.z);
        const skyH = this.hasOpenSkyAbove(dim, fxH, fyH, fzH, 96);
        if ((!skyH && bLoc.y < h.y - 2) || (bLoc.y < h.y - 3 && (this.ascentHeading >= 0 || this.travelStuckTicks >= 20 || this.hasTallWallAdjacent(dim, fxH, fyH, fzH)))) {
            if (this.digStaircaseUp(dim, bLoc, h.x, h.z, h.y)) return;
        }
        // Saat sudah benar-benar dekat rumah (<= 14 blok) -> utamakan cari & masuk lewat PINTU rumah, bukan seruduk tembok (0% nyangkut pintu lain di 20-27m)!
        if (dist <= 14 && this.navigateViaHouseDoor(dim, bLoc, { x: h.x + 0.5, y: h.y, z: h.z + 0.5 }, false)) {
            return;
        }
        this.trySmartTravelToward(dim, bLoc, h.x, h.y, h.z, "Base");
    },

    // MATA RADAR RADIUS (dipanggil HANYA saat LLM berpikir / chat -> ringan < 2ms, memberi konteks gua/ore/bahaya/entitas nyata!)
    // =========================================================================
    // AUTO-PROGRESSION MILESTONE & AUTO-HAUL CYCLE (Tambang -> Chest X Y Z -> Balik Tambang!)
    // =========================================================================
    getProgressionInfo() {
        const pickTier = this.getPickaxeTier();
        const swordTier = this.getSwordTier();
        const axeTier = this.getAxeTier();
        const equippable = this.bot?.getComponent("minecraft:equippable");
        const slots = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet];
        let ironArmor = 0;
        let diamondArmor = 0;
        if (equippable) {
            for (const s of slots) {
                const r = this.getArmorRank(equippable.getEquipment(s)?.typeId);
                if (r >= 4) ironArmor++;
                if (r >= 5) diamondArmor++;
            }
        }
        const ironStock = this.countItems((id) => id === "minecraft:iron_ingot" || id === "minecraft:raw_iron")
            + this.countItems((id) => id === "minecraft:iron_block" || id === "minecraft:raw_iron_block") * 9;
        const diamondStock = this.countItems((id) => id === "minecraft:diamond")
            + this.countItems((id) => id === "minecraft:diamond_block") * 9;
        const cookedFoodStock = this.countItems((id) => id.includes("cooked_") || id === "minecraft:bread" || id === "minecraft:baked_potato" || id === "minecraft:golden_carrot");
        const rawFoodStock = this.countItems((id) => id === "minecraft:beef" || id === "minecraft:porkchop" || id === "minecraft:mutton"
            || id === "minecraft:chicken" || id === "minecraft:rabbit" || id === "minecraft:cod" || id === "minecraft:salmon");
        const woodStock = this.countItems((id) => LOG_TYPES.has(id));
        const usedSlots = this.countUsedSlots();

        let stage = "EARLY_STONE";
        let nextGoal = pickTier < 1 ? "logging" : "mining_stone";
        let note = "butuh Stone Pickaxe & alat dasar";

        if (pickTier >= 2) {
            if (this.homeLocation && usedSlots >= 24 && Main.currentTick >= (this.baseChestsFullUntilTick || 0)) {
                stage = "RETURN_HOME_DEPOSIT";
                nextGoal = "go_home";
                note = "tas penuh (" + usedSlots + "/36) -> pulang ke Base setor chest & masak/lebur dulu!";
            } else if (cookedFoodStock < 8 && rawFoodStock < 6) {
                stage = "FOOD_PREP";
                nextGoal = "hunt";
                note = "stok makanan matang sedikit (" + cookedFoodStock + ") -> berburu sapi/babi/domba/ayam/ikan lalu masak steak!";
            } else if (pickTier < 3 || (ironArmor < 4 && ironStock < 20)) {
                stage = "IRON_AGE";
                nextGoal = "mining_iron";
                note = "kejar Full Iron (" + ironArmor + "/4 armor, stok iron " + ironStock + ", makanan " + cookedFoodStock + ")";
            } else if (diamondArmor < 4 || pickTier < 4 || swordTier < 4) {
                stage = "DIAMOND_AGE";
                nextGoal = "mining_diamond";
                note = "sudah Full Iron (" + ironArmor + "/4, stok iron " + ironStock + ") -> PRIORITAS cari Diamond di Y:-54!";
            } else {
                stage = "ENDGAME";
                nextGoal = "mining_redstone";
                note = "Full Diamond lengkap (" + diamondArmor + "/4, stok diamond " + diamondStock + ", makanan " + cookedFoodStock + ") -> cari Redstone/Lapis/Gold/Steak/kelola Base";
            }
        }

        return { stage, nextGoal, note, pickTier, swordTier, axeTier, ironArmor, diamondArmor, ironStock, diamondStock, cookedFoodStock, rawFoodStock, woodStock, usedSlots };
    },

    countHaulTargetItems(mineMode, huntFilter = "all") {
        if (mineMode === "mining_diamond") return this.countItems((id) => id === "minecraft:diamond") + this.countItems((id) => id === "minecraft:diamond_block") * 9;
        if (mineMode === "mining_iron") return this.countItems((id) => id === "minecraft:raw_iron" || id === "minecraft:iron_ingot") + this.countItems((id) => id === "minecraft:raw_iron_block" || id === "minecraft:iron_block") * 9;
        if (mineMode === "mining_gold") return this.countItems((id) => id === "minecraft:raw_gold" || id === "minecraft:gold_ingot") + this.countItems((id) => id === "minecraft:raw_gold_block" || id === "minecraft:gold_block") * 9;
        if (mineMode === "mining_redstone") return this.countItems((id) => id === "minecraft:redstone") + this.countItems((id) => id === "minecraft:redstone_block") * 9;
        if (mineMode === "mining_lapis") return this.countItems((id) => id === "minecraft:lapis_lazuli") + this.countItems((id) => id === "minecraft:lapis_block") * 9;
        if (mineMode === "mining_coal") return this.countItems((id) => id === "minecraft:coal") + this.countItems((id) => id === "minecraft:coal_block") * 9;
        if (mineMode === "mining_copper") return this.countItems((id) => id === "minecraft:raw_copper" || id === "minecraft:copper_ingot");
        if (mineMode === "mining_stone") return this.countItems((id) => id === "minecraft:cobblestone" || id === "minecraft:cobbled_deepslate" || id === "minecraft:stone");
        if (mineMode === "logging") return this.countItems((id) => LOG_TYPES.has(id));
        if (mineMode === "hunt") {
            const hf = (huntFilter || "food").toLowerCase();
            if (hf === "cow" || hf === "steak" || hf === "beef") return this.countItems((id) => id === "minecraft:beef" || id === "minecraft:cooked_beef");
            if (hf === "pig" || hf === "pork") return this.countItems((id) => id === "minecraft:porkchop" || id === "minecraft:cooked_porkchop");
            if (hf === "sheep" || hf === "mutton") return this.countItems((id) => id === "minecraft:mutton" || id === "minecraft:cooked_mutton");
            if (hf === "chicken") return this.countItems((id) => id === "minecraft:chicken" || id === "minecraft:cooked_chicken");
            if (hf === "fish") return this.countItems((id) => id === "minecraft:cod" || id === "minecraft:cooked_cod" || id === "minecraft:salmon" || id === "minecraft:cooked_salmon");
            return this.countItems((id) => id === "minecraft:beef" || id === "minecraft:cooked_beef" || id === "minecraft:porkchop" || id === "minecraft:cooked_porkchop"
                || id === "minecraft:mutton" || id === "minecraft:cooked_mutton" || id === "minecraft:chicken" || id === "minecraft:cooked_chicken"
                || id === "minecraft:cod" || id === "minecraft:cooked_cod" || id === "minecraft:salmon" || id === "minecraft:cooked_salmon");
        }
        return 0;
    },

    startHaulLoop(queryStr = "diamond", player = null, preferredZoneId = "") {
        if (!this.isOnline()) return false;
        const raw = String(queryStr || "diamond").toLowerCase().trim();

        // 1. Deteksi target resource (ore, kayu, ATAU makanan/steak/daging/ikan!)
        let mineMode = "mining_diamond";
        let huntFilter = "all";
        let defaultBatch = 64;
        if (raw.includes("steak") || raw.includes("beef") || raw.includes("sapi") || raw.includes("cow")) {
            mineMode = "hunt"; huntFilter = "cow"; defaultBatch = 20;
        } else if (raw.includes("pork") || raw.includes("babi") || raw.includes("pig")) {
            mineMode = "hunt"; huntFilter = "pig"; defaultBatch = 20;
        } else if (raw.includes("mutton") || raw.includes("domba") || raw.includes("sheep")) {
            mineMode = "hunt"; huntFilter = "sheep"; defaultBatch = 20;
        } else if (raw.includes("chicken") || raw.includes("ayam")) {
            mineMode = "hunt"; huntFilter = "chicken"; defaultBatch = 20;
        } else if (raw.includes("fish") || raw.includes("ikan") || raw.includes("salmon") || raw.includes("cod")) {
            mineMode = "hunt"; huntFilter = "fish"; defaultBatch = 20;
        } else if (raw.includes("food") || raw.includes("makanan") || raw.includes("daging") || raw.includes("meat")) {
            mineMode = "hunt"; huntFilter = "food"; defaultBatch = 24;
        } else if (raw.includes("iron") || raw.includes("besi")) mineMode = "mining_iron";
        else if (raw.includes("gold") || raw.includes("emas")) mineMode = "mining_gold";
        else if (raw.includes("redstone")) mineMode = "mining_redstone";
        else if (raw.includes("lapis")) mineMode = "mining_lapis";
        else if (raw.includes("coal") || raw.includes("batubara")) mineMode = "mining_coal";
        else if (raw.includes("copper") || raw.includes("tembaga")) mineMode = "mining_copper";
        else if (raw.includes("stone") || raw.includes("batu")) mineMode = "mining_stone";
        else if (raw.includes("wood") || raw.includes("kayu") || raw.includes("log")) mineMode = "logging";

        // 2. Deteksi jumlah target per siklus (misal "2 stack" -> 128, atau "target:32", default 64 untuk tambang / 20 untuk steak/makanan)
        let batchTarget = defaultBatch;
        let cleaned = raw;
        const stMatch = cleaned.match(/\b(\d{1,2})\s*(?:stack|stak)\b/);
        if (stMatch) {
            batchTarget = Math.max(16, Math.min(512, parseInt(stMatch[1], 10) * 64));
            cleaned = cleaned.replace(stMatch[0], " ");
        } else {
            const tMatch = cleaned.match(/(?:target|jumlah|qty)[:=\s]+(\d{1,4})\b/);
            if (tMatch) {
                batchTarget = Math.max(8, Math.min(512, parseInt(tMatch[1], 10)));
                cleaned = cleaned.replace(tMatch[0], " ");
            }
        }

        // 3. Resolve Safe Zone or manual chest dropoff coordinates.
        let dropoff = null;
        let zoneId = "";
        let zoneName = "";
        const pickZoneObj = (zid) => {
            if (!zid || zid === "manual") return null;
            if (zid === "home") return null;
            return (this.safeZones || []).find((z) => z.id === zid || String(z.name || "").toLowerCase() === String(zid).toLowerCase()) || null;
        };
        let chosenZone = pickZoneObj(preferredZoneId);
        if (!chosenZone && preferredZoneId !== "manual" && preferredZoneId !== "home" && Array.isArray(this.safeZones)) {
            chosenZone = this.safeZones.find((z) => {
                const zn = String(z.name || "").toLowerCase();
                return zn && cleaned.includes(zn);
            }) || null;
        }

        if (chosenZone) {
            zoneId = chosenZone.id;
            zoneName = chosenZone.name || "Zona Aman";
            dropoff = {
                x: Math.floor((chosenZone.minX + chosenZone.maxX) / 2),
                y: typeof chosenZone.y === "number" ? chosenZone.y : 64,
                z: Math.floor((chosenZone.minZ + chosenZone.maxZ) / 2)
            };
        } else if (preferredZoneId === "home" && this.homeLocation) {
            zoneId = "home";
            zoneName = "Base Rumah";
            dropoff = { x: this.homeLocation.x, y: this.homeLocation.y, z: this.homeLocation.z };
        } else {
            const coords = cleaned.match(/-?\d+/g);
            if (coords && coords.length >= 3) {
                dropoff = { x: parseInt(coords[0], 10), y: parseInt(coords[1], 10), z: parseInt(coords[2], 10) };
            } else if (coords && coords.length === 2) {
                const refY = Math.floor((player?.isValid ? player.location.y : this.bot.location.y));
                dropoff = { x: parseInt(coords[0], 10), y: refY, z: parseInt(coords[1], 10) };
            } else if (this.homeLocation) {
                zoneId = "home";
                zoneName = "Base Rumah";
                dropoff = { x: this.homeLocation.x, y: this.homeLocation.y, z: this.homeLocation.z };
            } else if (this.safeZones.length > 0) {
                const z0 = this.safeZones[0];
                zoneId = z0.id;
                zoneName = z0.name || "Zona Aman";
                dropoff = { x: Math.floor((z0.minX + z0.maxX) / 2), y: typeof z0.y === "number" ? z0.y : 64, z: Math.floor((z0.minZ + z0.maxZ) / 2) };
            } else {
                const dim = this.bot.dimension || overworld;
                const ref = player?.isValid ? player.location : this.bot.location;
                const c = this.findNearestChestWithSpace(dim, ref, 20);
                dropoff = c ? { x: c.x, y: c.y, z: c.z } : { x: Math.floor(ref.x), y: Math.floor(ref.y), z: Math.floor(ref.z) };
            }
        }

        if (this.milestoneLoop?.active) {
            this.milestoneLoop = null;
            this.saveMilestoneLoop();
        }
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.haulConfig = {
            mineMode,
            huntFilter,
            dropoff,
            zoneId,
            zoneName,
            triedZoneIds: [],
            batchTarget,
            phase: "mine",
            mineSpot: null,
            cyclesDone: 0
        };
        this.haulReturnTicks = 0;
        this.playerCommandActive = true;
        this.playerCommandOwner = player?.name || "Player";
        this.targetPlayer = player || this.targetPlayer;
        this.mode = mineMode;
        if (mineMode === "hunt") this.huntFilter = huntFilter;
        this.modeExpiresTick = Main.currentTick + 3600 * TicksPerSecond;
        this.idleTicks = 0;
        this.preMinePrepTicks = 0;

        const label = mineMode === "hunt" ? ("makanan/" + (huntFilter === "cow" ? "steak" : huntFilter)) : mineMode.replace("mining_", "");
        const stackTxt = (batchTarget % 64 === 0) ? ((batchTarget / 64) + " stack (" + batchTarget + ")") : (batchTarget + " item");
        const destTag = zoneName ? (" [" + zoneName + "]") : "";
        this.sendFeedback("§a[Siklus Aktif!] §5" + this.getBotName() + " §fakan cari §b" + label + " §7(target " + stackTxt + "/siklus) -> setor chest §eX:" + dropoff.x + " Y:" + dropoff.y + " Z:" + dropoff.z + destTag + " §f(auto fallback zona jika penuh)!", player);
        return true;
    },

    getHaulZoneObject(cfg) {
        if (!cfg) return null;
        if (cfg.zoneId && cfg.zoneId !== "home") {
            const z = (this.safeZones || []).find((s) => s.id === cfg.zoneId);
            if (z) return z;
        }
        if (cfg.zoneId === "home" && this.homeLocation) {
            const h = this.homeLocation;
            return { id: "home", name: "Base Rumah", minX: h.x - 20, maxX: h.x + 20, minZ: h.z - 20, maxZ: h.z + 20, y: h.y };
        }
        return null;
    },

    pickFallbackHaulZone(cfg) {
        const tried = new Set(cfg.triedZoneIds || []);
        if (cfg.zoneId) tried.add(cfg.zoneId);
        for (const z of (this.safeZones || [])) {
            if (!tried.has(z.id)) {
                return {
                    zoneId: z.id,
                    zoneName: z.name || "Zona Aman",
                    dropoff: {
                        x: Math.floor((z.minX + z.maxX) / 2),
                        y: typeof z.y === "number" ? z.y : 64,
                        z: Math.floor((z.minZ + z.maxZ) / 2)
                    }
                };
            }
        }
        if (this.homeLocation && !tried.has("home")) {
            return {
                zoneId: "home",
                zoneName: "Base Rumah",
                dropoff: { x: this.homeLocation.x, y: this.homeLocation.y, z: this.homeLocation.z }
            };
        }
        return null;
    },

    tickHaulCoordinator(dim, bLoc) {
        const cfg = this.haulConfig;
        if (!cfg) return false;
        this.modeExpiresTick = Main.currentTick + 3600 * TicksPerSecond;

        if (cfg.phase === "mine") {
            const cnt = this.countHaulTargetItems(cfg.mineMode, cfg.huntFilter);
            const used = this.countUsedSlots();
            if (cnt >= cfg.batchTarget || used >= 26) {
                if (this.pillarBlocks.length > 0 && this.cleanupPillar(dim)) {
                    return true;
                }
                cfg.mineSpot = { x: Math.floor(bLoc.x), y: Math.floor(bLoc.y), z: Math.floor(bLoc.z) };
                cfg.triedZoneIds = [];
                cfg.phase = "return";
                this.haulReturnTicks = 0;
                this.mode = "haul_return";
                this.breakingLoc = null;
                try { this.bot.stopBreakingBlock(); } catch {}
                const d = cfg.dropoff;
                const zTag = cfg.zoneName ? (" (" + cfg.zoneName + ")") : "";
                this.notify("§b[Siklus #" + (cfg.cyclesDone + 1) + "] §5" + this.getBotName() + " §fpanen §e" + cnt + " §f(slot " + used + "/36) -> pulang setor ke chest §aX:" + d.x + " Y:" + d.y + " Z:" + d.z + zTag + "§f!");
                return true;
            }
            return false;
        }

        if (cfg.phase === "return" || this.mode === "haul_return") {
            if (this.pillarBlocks.length > 0 && this.cleanupPillar(dim)) return true;
            const d = cfg.dropoff;
            const targetZone = this.getHaulZoneObject(cfg);
            const insideZone = !!(targetZone && bLoc.x >= targetZone.minX && bLoc.x <= targetZone.maxX && bLoc.z >= targetZone.minZ && bLoc.z <= targetZone.maxZ);
            const horiz = Math.hypot(bLoc.x - d.x, bLoc.z - d.z);
            this.lastActionLabel = "haul_return(" + (cfg.zoneName || "chest") + ":" + Math.round(horiz) + "m)";
            this.idleTicks = 0;

            const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
            const openSky = this.hasOpenSkyAbove(dim, fx, fy, fz, 96);
            if ((!openSky && (bLoc.y < d.y - 2 || this.travelStuckTicks >= 20))
                || (bLoc.y < d.y - 3 && (this.ascentHeading >= 0 || this.travelStuckTicks >= 20 || this.hasTallWallAdjacent(dim, fx, fy, fz)))) {
                if (this.digStaircaseUp(dim, bLoc, d.x, d.z, d.y)) return true;
            }
            if ((horiz <= 12 && Math.abs(bLoc.y - d.y) <= 12) || (insideZone && horiz <= 18)) {
                this.deepMiningActive = false;
                this.ascentHeading = -1;
                const fPos = this.findNearestFurnace(dim, bLoc, 20);
                if (fPos) {
                    this.runSmeltAtFurnace(dim, { x: fPos.x + 0.5, y: fPos.y + 0.5, z: fPos.z + 0.5 }, "all");
                } else {
                    this.tryAutoCookMeat(dim, bLoc, true);
                }

                // Scan for an available chest inside the selected Safe Zone (or around dropoff).
                const sampleIds = this.getSampleItemIdsForStore("all");
                const foundChest = targetZone
                    ? this.findChestInSafeZone(dim, targetZone, bLoc, sampleIds)
                    : this.findNearestChestWithSpace(dim, bLoc, 22, sampleIds);

                if (foundChest) {
                    cfg.phase = "deposit";
                    if (this.startStoreChest("all", this.targetPlayer, targetZone, foundChest)) {
                        return true;
                    }
                }

                // Chest missing or full in this zone: fall back to the next Safe Zone or Base before stopping.
                if (!Array.isArray(cfg.triedZoneIds)) cfg.triedZoneIds = [];
                if (cfg.zoneId && !cfg.triedZoneIds.includes(cfg.zoneId)) cfg.triedZoneIds.push(cfg.zoneId);
                const fb = this.pickFallbackHaulZone(cfg);
                if (fb) {
                    const oldName = cfg.zoneName || ("X:" + d.x + " Z:" + d.z);
                    cfg.zoneId = fb.zoneId;
                    cfg.zoneName = fb.zoneName;
                    cfg.dropoff = fb.dropoff;
                    cfg.phase = "return";
                    this.notify("§e[Siklus Fallback] §fChest di §c" + oldName + " §fpenuh/tidak ada -> pindah setor ke §a" + fb.zoneName + "§f!");
                    return true;
                }

                this.sendFeedback("§c[Siklus Berhenti] §fSemua chest di Zona Aman tujuan penuh atau tidak ditemukan -> kembali ke mode Free.", this.targetPlayer);
                this.haulConfig = null;
                this.setMode("free", this.targetPlayer, 0, "all", false);
                return true;
            }
            if (horiz <= 14 && this.navigateViaHouseDoor(dim, bLoc, { x: d.x + 0.5, y: d.y, z: d.z + 0.5 }, false)) {
                return true;
            }
            this.trySmartTravelToward(dim, bLoc, d.x, d.y, d.z, cfg.zoneName || "Chest Setor");
            return true;
        }

        if (cfg.phase === "go_back" || this.mode === "haul_goback") {
            const sp = cfg.mineSpot;
            if (this.ascentHeading < 0) this.haulReturnTicks += 10;
            if (!sp || Math.hypot(bLoc.x - sp.x, bLoc.z - sp.z) <= 10 || this.haulReturnTicks >= 900) {
                cfg.phase = "mine";
                this.mode = cfg.mineMode;
                if (cfg.mineMode === "hunt" && cfg.huntFilter) this.huntFilter = cfg.huntFilter;
                this.preMinePrepTicks = 0;
                this.ascentHeading = -1;
                this.notify("§b[Siklus #" + (cfg.cyclesDone + 1) + "] §5" + this.getBotName() + " §fsampai area kerja → mulai bekerja lagi!");
                return true;
            }
            const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
            const openSky = this.hasOpenSkyAbove(dim, fx, fy, fz, 96);
            if ((!openSky && (bLoc.y < sp.y - 2 || this.travelStuckTicks >= 20))
                || (bLoc.y < sp.y - 3 && (this.ascentHeading >= 0 || this.travelStuckTicks >= 20 || this.hasTallWallAdjacent(dim, fx, fy, fz)))) {
                if (this.digStaircaseUp(dim, bLoc, sp.x, sp.z, sp.y)) return true;
            }
            const horiz = Math.hypot(bLoc.x - sp.x, bLoc.z - sp.z);
            this.lastActionLabel = "haul_goback(" + Math.round(horiz) + "m)";
            this.idleTicks = 0;
            this.trySmartTravelToward(dim, bLoc, sp.x, sp.y, sp.z, "Area Kerja");
            return true;
        }

        return false;
    },

    // =========================================================================
    // REKURSIF MILESTONE → CHEST ZONA AMAN RUMAH (Opsi 1 Aman: 0% ubah blok rumah,
    // otomatis stop → mode free jika semua chest di Zona Aman sudah penuh!)
    // =========================================================================
    saveMilestoneLoop() {
        try {
            if (this.milestoneLoop && this.milestoneLoop.active) {
                world.setDynamicProperty("ahmad_milestone_loop", JSON.stringify(this.milestoneLoop));
            } else {
                world.setDynamicProperty("ahmad_milestone_loop", "");
            }
        } catch {}
    },

    getMilestoneTargetZone() {
        const ml = this.milestoneLoop;
        if (!ml) return null;
        if (ml.zoneId) {
            const found = this.safeZones.find((z) => z.id === ml.zoneId || z.name.toLowerCase() === String(ml.zoneName || "").toLowerCase());
            if (found) return found;
        }
        if (ml.zoneBounds) return ml.zoneBounds;
        if (this.homeLocation) {
            const h = this.homeLocation;
            return {
                id: "HOME",
                name: "Base Rumah",
                minX: h.x - 20, maxX: h.x + 20,
                minZ: h.z - 20, maxZ: h.z + 20,
                y: h.y
            };
        }
        return this.safeZones[0] || null;
    },

    needsBaseGearPrep() {
        const prog = this.getProgressionInfo();
        return prog.ironArmor < 4 || prog.pickTier < 3 || prog.woodStock < 12 || prog.cookedFoodStock < 6;
    },

    pickNextMilestoneTask() {
        const prog = this.getProgressionInfo();
        const ml = this.milestoneLoop || {};
        const foodCooldownReady = !ml.lastFoodAttemptTick || ml.lastFoodAttemptTick > Main.currentTick
            || (Main.currentTick - ml.lastFoodAttemptTick) >= 360 * TicksPerSecond;

        if (prog.woodStock < 16 && prog.pickTier < 1) {
            return { stage: "WOOD_START", mode: "logging", huntFilter: "all", batchTarget: 24, label: "Kayu Awal" };
        }
        if (prog.pickTier < 2) {
            return { stage: "EARLY_STONE", mode: "mining_stone", huntFilter: "all", batchTarget: 32, label: "Batu & Alat Dasar" };
        }
        // FOOD_PREP: buru SEMUA hewan makanan ('food') + cooldown 6 menit agar tidak pernah terjebak berjam-jam di biome sepi hewan!
        if (prog.cookedFoodStock < 10 && foodCooldownReady) {
            if (this.milestoneLoop) this.milestoneLoop.lastFoodAttemptTick = Main.currentTick;
            return { stage: "FOOD_PREP", mode: "hunt", huntFilter: "food", batchTarget: 16, label: "Berburu & Masak Makanan" };
        }
        if (prog.pickTier < 3 || prog.ironArmor < 4 || prog.ironStock < 20) {
            return { stage: "IRON_AGE", mode: "mining_iron", huntFilter: "all", batchTarget: 32, label: "Full Iron" };
        }
        if (prog.pickTier < 4 || prog.swordTier < 4 || prog.diamondArmor < 4) {
            return { stage: "DIAMOND_AGE", mode: "mining_diamond", huntFilter: "all", batchTarget: 16, label: "Full Diamond" };
        }
        const rotation = [
            { mode: "mining_diamond", huntFilter: "all", batchTarget: 24, label: "Diamond" },
            { mode: "hunt", huntFilter: "cow", batchTarget: 20, label: "Steak Sapi" },
            { mode: "mining_iron", huntFilter: "all", batchTarget: 48, label: "Iron" },
            { mode: "logging", huntFilter: "all", batchTarget: 64, label: "Kayu" },
            { mode: "mining_redstone", huntFilter: "all", batchTarget: 64, label: "Redstone" },
            { mode: "hunt", huntFilter: "food", batchTarget: 24, label: "Makanan Campuran" },
            { mode: "mining_gold", huntFilter: "all", batchTarget: 32, label: "Gold" },
            { mode: "mining_lapis", huntFilter: "all", batchTarget: 48, label: "Lapis" },
            { mode: "mining_coal", huntFilter: "all", batchTarget: 48, label: "Coal" }
        ];
        const eIdx = (ml.endgameIdx || 0) % rotation.length;
        if (this.milestoneLoop) this.milestoneLoop.endgameIdx = eIdx + 1;
        return { stage: "ENDGAME", ...rotation[eIdx] };
    },

    advanceMilestoneTask(isFirst = false) {
        if (!this.milestoneLoop?.active || !this.isOnline()) return false;
        const ml = this.milestoneLoop;

        // Jika perlengkapan/armor/bekal kurang & cooldown 8 menit sudah lewat -> mampir ke Zona Aman dulu untuk ambil & craft armor sebelum menjelajah!
        const prepCooldownReady = !ml.lastBasePrepTick || ml.lastBasePrepTick > Main.currentTick
            || (Main.currentTick - ml.lastBasePrepTick) >= 480 * TicksPerSecond;
        if (this.needsBaseGearPrep() && prepCooldownReady) {
            ml.phase = "prep_base";
            this.mode = "milestone_return";
            this.breakingLoc = null;
            try { this.bot.stopMoving(); } catch {}
            try { this.bot.stopBreakingBlock(); } catch {}
            this.modeExpiresTick = Main.currentTick + 3600 * TicksPerSecond;
            this.saveMilestoneLoop();
            this.notify("§b[Persiapan Armor] §5" + this.getBotName() + " §fperlengkapan/armor masih kurang → mampir ke chest Zona Aman §a'" + ml.zoneName + "' §fdulu buat ambil & craft armor sebelum menjelajah!");
            return true;
        }

        const task = this.pickNextMilestoneTask();
        ml.phase = "work";
        ml.currentStage = task.stage;
        ml.currentMode = task.mode;
        ml.huntFilter = task.huntFilter || "all";
        ml.batchTarget = task.batchTarget;
        ml.taskLabel = task.label;
        ml.taskStartTick = Main.currentTick;
        ml.startCount = this.countHaulTargetItems(task.mode, task.huntFilter);
        this.saveMilestoneLoop();

        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.deepMiningActive = false;
        this.surfaceShaftAnchor = null;
        this.ascentHeading = -1;
        this.preMinePrepTicks = 0;
        this.playerCommandActive = false;
        this.mode = task.mode;
        if (task.mode === "hunt") this.huntFilter = task.huntFilter || "food";
        this.modeExpiresTick = Main.currentTick + 3600 * TicksPerSecond;
        this.idleTicks = 0;

        const tag = isFirst ? "AKTIF!" : ("Siklus #" + ml.cyclesDone + " Selesai → Lanjut!");
        this.notify("§a[Milestone Rekursif " + tag + "] §5" + this.getBotName() + " §ftahap §b" + task.stage + " §f→ cari §e" + task.label + " §7(setor ke chest Zona Aman '" + ml.zoneName + "')!");
        return true;
    },

    startMilestoneLoop(zoneQuery = "", player = null) {
        if (!this.isOnline()) return false;
        const q = String(zoneQuery || "").toLowerCase().trim();
        let chosenZone = null;
        if (q && q !== "home" && q !== "base") {
            chosenZone = this.safeZones.find((z) => z.id.toLowerCase() === q || z.name.toLowerCase().includes(q));
        }
        if (!chosenZone && q !== "home" && q !== "base" && this.safeZones.length > 0) {
            chosenZone = this.safeZones[0];
        }
        if (!chosenZone && this.homeLocation) {
            const h = this.homeLocation;
            chosenZone = {
                id: "HOME",
                name: "Base Rumah",
                minX: h.x - 20, maxX: h.x + 20,
                minZ: h.z - 20, maxZ: h.z + 20,
                y: h.y
            };
        }
        if (!chosenZone) {
            this.notify("§e[Milestone Rekursif] §fBelum ada Zona Aman Rumah atau Base! Buat Zona Aman dulu (menu Zona Aman) atau set home di dekat chest.");
            return false;
        }

        this.haulConfig = null;
        this.planQueue = [];
        this.milestoneLoop = {
            active: true,
            zoneId: chosenZone.id,
            zoneName: chosenZone.name,
            zoneBounds: { minX: chosenZone.minX, maxX: chosenZone.maxX, minZ: chosenZone.minZ, maxZ: chosenZone.maxZ, y: chosenZone.y },
            cachedChestPos: (this.homeLocation && this.homeLocation.x >= chosenZone.minX && this.homeLocation.x <= chosenZone.maxX && this.homeLocation.z >= chosenZone.minZ && this.homeLocation.z <= chosenZone.maxZ)
                ? { x: this.homeLocation.x, y: this.homeLocation.y, z: this.homeLocation.z }
                : null,
            phase: "work",
            cyclesDone: 0,
            foodIdx: 0,
            endgameIdx: 0,
            taskStartTick: Main.currentTick
        };
        this.targetPlayer = player || this.targetPlayer;
        this.saveMilestoneLoop();
        return this.advanceMilestoneTask(true);
    },

    stopMilestoneLoop(reason = "", player = null) {
        this.milestoneLoop = null;
        this.storeChestZone = null;
        this.saveMilestoneLoop();
        this.notify("§e[Milestone Rekursif] §5" + this.getBotName() + " §f" + (reason || "Mode rekursif dimatikan → kembali ke mode bebas (free)."));
        if (this.isOnline()) {
            this.setMode("free", player || null, 0, "all", false, false);
        }
        return true;
    },

    tickMilestoneCoordinator(dim, bLoc) {
        const ml = this.milestoneLoop;
        if (!ml || !ml.active) return false;
        // PRIORITAS MUTLAK setelah mati: biarkan Ahmad selesai mengambil loot jatuhnya (recover_loot) dulu sebelum lanjut milestone!
        if (this.mode === "recover_loot") return false;
        this.modeExpiresTick = Main.currentTick + 3600 * TicksPerSecond;

        if (ml.phase === "deposit" && this.mode !== "store_chest") {
            ml.phase = "return";
            this.mode = "milestone_return";
            this.saveMilestoneLoop();
        }

        if (ml.phase === "work") {
            if (this.mode === "free" || !ml.currentMode) {
                this.advanceMilestoneTask(false);
                return true;
            }
            // TAMBALAN PICKAXE HABIS TANPA KAYU DI BAWAH TANAH:
            // Jika sedang mining ore tapi pickaxe rusak/tier kurang & tidak punya kayu/stick untuk craft -> langsung pulang restock / cari kayu!
            if (ORE_TARGETS[ml.currentMode]) {
                const reqTier = this.getRequiredPickaxeTierForMode(ml.currentMode);
                const curPick = this.getPickaxeTier();
                const hasWoodOrStick = this.countItems((id) => LOG_TYPES.has(id) || id.endsWith("_planks") || id === "minecraft:stick") >= 2;
                if (curPick < reqTier && !hasWoodOrStick) {
                    const hasValuable = this.countItems((id) => id === "minecraft:iron_ingot" || id === "minecraft:raw_iron" || id === "minecraft:diamond") >= 3;
                    const prepReady = !ml.lastBasePrepTick || ml.lastBasePrepTick > Main.currentTick || (Main.currentTick - ml.lastBasePrepTick) >= 180 * TicksPerSecond;
                    if (prepReady && this.getMilestoneTargetZone()) {
                        ml.phase = "prep_base";
                        this.mode = "milestone_return";
                        this.breakingLoc = null;
                        try { this.bot.stopBreakingBlock(); } catch {}
                        this.saveMilestoneLoop();
                        this.notify("§e[Pickaxe Habis!] §5" + this.getBotName() + " §fkehabisan pickaxe & kayu di bawah tanah → pulang ke Zona Aman '" + ml.zoneName + "' buat restock/craft pickaxe!");
                        return true;
                    }
                    // Jika baru saja dari Base dan chest juga tidak ada kayu -> langsung naik ke permukaan tebang 1 pohon buat bikin stick & pickaxe!
                    ml.currentStage = "WOOD_START";
                    ml.currentMode = "logging";
                    ml.taskLabel = hasValuable ? "Kayu untuk Craft Pickaxe Iron/Diamond" : "Kayu untuk Pickaxe";
                    ml.batchTarget = 12;
                    ml.taskStartTick = Main.currentTick;
                    ml.startCount = this.countHaulTargetItems("logging", "all");
                    this.deepMiningActive = false;
                    this.surfaceShaftAnchor = null;
                    this.mode = "logging";
                    this.saveMilestoneLoop();
                    this.notify("§e[Pickaxe Habis!] §5" + this.getBotName() + " §fnaik mencari kayu sebentar buat bikin stick & pickaxe baru!");
                    return true;
                }
            }
            const used = this.countUsedSlots();
            const curCount = this.countHaulTargetItems(ml.currentMode, ml.huntFilter);
            const gained = Math.max(0, curCount - (ml.startCount || 0));
            const elapsedSec = (Main.currentTick - (ml.taskStartTick || Main.currentTick)) / TicksPerSecond;
            const prog = this.getProgressionInfo();

            // Cek apakah tahap milestone saat ini sudah naik / batch tercapai / tas mulai penuh / timeout berburu makanan (2.5 menit!)
            let stageDone = false;
            if (ml.currentStage === "WOOD_START" && (prog.woodStock >= 20 || prog.pickTier >= 1)) stageDone = true;
            else if (ml.currentStage === "EARLY_STONE" && prog.pickTier >= 2 && gained >= 16) stageDone = true;
            else if (ml.currentStage === "FOOD_PREP" && (prog.cookedFoodStock + prog.rawFoodStock >= 16 || gained >= ml.batchTarget || elapsedSec >= 150)) stageDone = true;
            else if (ml.currentStage === "IRON_AGE" && (prog.pickTier >= 3 && prog.ironArmor >= 4 && prog.ironStock >= 20)) stageDone = true;
            else if (ml.currentStage === "DIAMOND_AGE" && (prog.pickTier >= 4 && prog.swordTier >= 4 && prog.diamondArmor >= 4)) stageDone = true;

            const hasSurplus = this.getSampleItemIdsForStore("all").length > 0;
            const shouldReturn = used >= 22
                || gained >= (ml.batchTarget || 24)
                || stageDone
                || (elapsedSec >= 300 && hasSurplus);

            if (shouldReturn) {
                if (this.pillarBlocks.length > 0 && this.cleanupPillar(dim)) return true;
                this.tryAutoCookMeat(dim, bLoc, true);
                if (!this.getSampleItemIdsForStore("all").length && used < 22) {
                    ml.cyclesDone = (ml.cyclesDone || 0) + 1;
                    this.saveMilestoneLoop();
                    this.advanceMilestoneTask(false);
                    return true;
                }
                ml.phase = "return";
                this.mode = "milestone_return";
                this.breakingLoc = null;
                try { this.bot.stopBreakingBlock(); } catch {}
                this.saveMilestoneLoop();
                this.notify("§b[Milestone → Pulang Setor] §5" + this.getBotName() + " §fhasil §e" + ml.taskLabel + " §7(slot " + used + "/36) → pulang ke chest Zona Aman §a'" + ml.zoneName + "'§f!");
                return true;
            }
            return false;
        }

        if (ml.phase === "return" || ml.phase === "prep_base" || this.mode === "milestone_return") {
            if (this.pillarBlocks.length > 0 && this.cleanupPillar(dim)) return true;
            const zone = this.getMilestoneTargetZone();
            if (!zone) {
                this.stopMilestoneLoop("Zona Aman tujuan tidak ditemukan (sudah dihapus) → kembali ke mode bebas (free).");
                return true;
            }
            const destX = ml.cachedChestPos ? ml.cachedChestPos.x : Math.floor((zone.minX + zone.maxX) / 2);
            const destZ = ml.cachedChestPos ? ml.cachedChestPos.z : Math.floor((zone.minZ + zone.maxZ) / 2);
            const destY = ml.cachedChestPos ? ml.cachedChestPos.y : (typeof zone.y === "number" ? zone.y : (this.homeLocation?.y ?? 64));

            const horiz = Math.hypot(bLoc.x - destX, bLoc.z - destZ);
            this.lastActionLabel = (ml.phase === "prep_base" ? "prep_base(" : "milestone_home(") + Math.round(horiz) + "m)";
            this.idleTicks = 0;

            const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
            this.tryOpenNearbyDoor(dim, fx, fy, fz);
            const openSky = this.hasOpenSkyAbove(dim, fx, fy, fz, 96);
            const inProtected = this.noBreakMode || this.isPosProtected(bLoc, dim?.id);
            if (!inProtected && ((!openSky && (bLoc.y < destY - 2 || this.travelStuckTicks >= 20 || this.travelProgressTicks >= 50 || this.areaStuckTicks >= 60))
                || (bLoc.y < destY - 3 && (this.ascentHeading >= 0 || this.travelStuckTicks >= 20 || this.hasTallWallAdjacent(dim, fx, fy, fz))))) {
                // Prioritaskan pijakan naik alami Y0 -> Y1 (openSky / >= 2 blok) dulu sebelum menggali tangga baru!
                if (this.ascentHeading < 0) {
                    const natExit = this.findElevatedOpenExit(dim, bLoc, destX, destZ, 12);
                    if (natExit) {
                        this.lastActionLabel = "step_up_exit(Y:" + Math.floor(natExit.y) + ")";
                        try { this.bot.navigateToLocation(natExit, 1.0); } catch {}
                        return true;
                    }
                }
                if (this.digStaircaseUp(dim, bLoc, destX, destZ, Math.max(destY, fy + 4))) return true;
            }

            const insideZone = bLoc.x >= zone.minX - 2 && bLoc.x <= zone.maxX + 2 && bLoc.z >= zone.minZ - 2 && bLoc.z <= zone.maxZ + 2;
            const arrived = (ml.cachedChestPos ? (horiz <= 10) : (horiz <= 12 || insideZone)) && Math.abs(bLoc.y - destY) <= 18;
            // Jika sudah dekat tapi masih terhalang tembok luar rumah -> masuk lewat PINTU rumah dulu sebelum buka chest!
            if (arrived && ml.cachedChestPos && this.isBlockedByWallToPos(dim, bLoc, ml.cachedChestPos)) {
                if (this.navigateViaHouseDoor(dim, bLoc, { x: ml.cachedChestPos.x + 0.5, y: ml.cachedChestPos.y, z: ml.cachedChestPos.z + 0.5 }, true)) {
                    return true;
                }
            }
            if (arrived) {
                this.deepMiningActive = false;
                this.ascentHeading = -1;
                // 1. Lebur ore / masak daging memakai furnace rumah (atau in-inventory, 0% pasang blok di Zona Aman!)
                const fPos = this.findNearestFurnace(dim, bLoc, 18);
                if (fPos) {
                    this.runSmeltAtFurnace(dim, { x: fPos.x + 0.5, y: fPos.y + 0.5, z: fPos.z + 0.5 }, "all");
                } else {
                    this.tryAutoCookMeat(dim, bLoc, true);
                }
                // 2. Mode persiapan armor/perlengkapan di Zona Aman (prep_base): ambil & craft armor/tool/bekal dulu lalu LANGSUNG berangkat (jangan langsung setor balik bahan yang baru diambil!)
                if (ml.phase === "prep_base") {
                    this.restockAndEquipFromSafeZone(dim, zone, bLoc);
                    ml.lastBasePrepTick = Main.currentTick;
                    this.saveMilestoneLoop();
                    this.advanceMilestoneTask(false);
                    return true;
                }
                const surplusIds = this.getSampleItemIdsForStore("all");
                if (surplusIds.length === 0) {
                    this.restockAndEquipFromSafeZone(dim, zone, bLoc);
                    ml.lastBasePrepTick = Main.currentTick;
                    ml.cyclesDone = (ml.cyclesDone || 0) + 1;
                    this.saveMilestoneLoop();
                    this.advanceMilestoneTask(false);
                    return true;
                }
                // 3. Opsi 1 (Aman): Cari chest yang SUDAH ADA di dalam Zona Aman (0% pasang/hancurkan blok!)
                const chest = this.findChestInSafeZone(dim, zone, bLoc, surplusIds);
                if (!chest) {
                    // Semua chest di Zona Aman sudah penuh atau belum ada chest -> matikan rekursif & otomatis mode free!
                    this.stopMilestoneLoop("Semua chest di Zona Aman '" + zone.name + "' sudah penuh (atau belum ada chest)! Rekursif Milestone dimatikan otomatis → Ahmad kembali ke mode bebas (free).");
                    return true;
                }
                ml.cachedChestPos = { x: chest.x, y: chest.y, z: chest.z };
                ml.phase = "deposit";
                this.saveMilestoneLoop();
                if (!this.startStoreChest("all", null, zone, chest)) {
                    this.stopMilestoneLoop("Gagal setor ke chest Zona Aman '" + zone.name + "' → Ahmad kembali ke mode bebas (free).");
                }
                return true;
            }
            // Saat sudah dekat rumah/Zona Aman (<= 26 blok) -> cari & masuk lewat PINTU rumah, jangan seruduk tembok!
            if (horiz <= 26 && this.navigateViaHouseDoor(dim, bLoc, { x: destX + 0.5, y: destY, z: destZ + 0.5 }, false)) {
                return true;
            }
            this.trySmartTravelToward(dim, bLoc, destX, destY, destZ, zone.name || "Base");
            return true;
        }

        return false;
    }
};
