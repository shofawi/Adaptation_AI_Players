import { BlockVolume, system, TicksPerSecond, world } from "@minecraft/server";
import {
    ORE_TARGETS,
    LOG_TYPES,
    SOFT_OBSTACLES,
    ROCK_OBSTACLES,
    getValidDoorBlockTypes,
    dist3
} from "LLM/bot/BotConstants";

export const Navigation = {
    // =========================================================================
    // ANTISIPASI JURANG & LUBANG 4 LAPIS (0% BENTROK DENGAN MINING / TANGGA / CHEST!)
    // =========================================================================
    getDropDepthAt(dim, x, z, fromY, maxScan = 7) {
        const res = { depth: 0, hitLava: false, hitDeepWater: false };
        if (!dim) return res;
        const fx = Math.floor(x);
        const fy = Math.floor(fromY);
        const fz = Math.floor(z);
        try {
            // Cek dulu apakah di ketinggian kaki/kepala justru ada dinding padat (naik bukit -> bukan jurang!)
            const atFeet = dim.getBlock({ x: fx, y: fy, z: fz });
            if (atFeet && !atFeet.isAir && !this.isPassableBlock(atFeet) && !atFeet.isLiquid) {
                return res;
            }
            for (let dy = 1; dy <= maxScan; dy++) {
                const b = dim.getBlock({ x: fx, y: fy - dy, z: fz });
                if (!b || b.isAir || (this.isPassableBlock(b) && !b.isLiquid)) {
                    res.depth = dy;
                    continue;
                }
                const bid = (b.typeId || "").toLowerCase();
                if (bid.includes("lava") || bid.includes("magma")) {
                    res.hitLava = true;
                    res.depth = Math.max(res.depth, dy);
                } else if (b.isLiquid) {
                    const b2 = dim.getBlock({ x: fx, y: fy - dy - 1, z: fz });
                    if (b2 && b2.isLiquid) res.hitDeepWater = true;
                    res.depth = Math.max(res.depth, dy);
                }
                break;
            }
        } catch {}
        return res;
    },

    // LAPIS 3: Deteksi lubang buntu (dikelilingi dinding >= 2 blok di >= 3 sisi) -> HANYA dipakai di retreat/pickup/roam, 0% menyentuh mining!
    isPitTrapSpot(dim, x, y, z) {
        if (!dim) return false;
        const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
        let wallSides = 0;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        try {
            for (const [dx, dz] of dirs) {
                const b0 = dim.getBlock({ x: fx + dx, y: fy, z: fz + dz });
                const b1 = dim.getBlock({ x: fx + dx, y: fy + 1, z: fz + dz });
                const s0 = b0 && !b0.isAir && !this.isPassableBlock(b0) && !b0.isLiquid;
                const s1 = b1 && !b1.isAir && !this.isPassableBlock(b1) && !b1.isLiquid;
                if (s0 && s1) wallSides++;
            }
        } catch {}
        return wallSides >= 3;
    },

    // LAPIS 1 (Rem Tepi Jurang >= 3 blok), LAPIS 2 (Lompat Celah 1-2 blok), & LAPIS 4 (Mid-Air Catch saat jatuh >= 3.5 blok!)
    // Dijalankan tiap 2 tick; OTOMATIS nonaktif saat breakingLoc / pillar / Elytra / berenang agar 0% bentrok mining & kerja!
    tickCliffAndPitGuard(dim, bLoc) {
        if (!this.isOnline() || !dim || !bLoc) return false;
        if (this.elytraActive || this.ghastTravelActive || this.destrGhastActive || this.destrFreefallMaceActive || this.cavalryActive || this.travelHorseActive || this.rageMaceDiveActive || this.bot.isInWater || this.eatingFoodId) return false;
        if (this.pillarBlocks && this.pillarBlocks.length > 0) return false;

        const now = Main.currentTick;
        // Catat titik daratan aman terakhir (untuk Lapis 4 Mid-Air Catch!)
        if (this.bot.isOnGround && !this.isInLavaNow(dim, bLoc)) {
            const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
            if (!this.isPitTrapSpot(dim, fx, fy, fz) && !this.hasAdjacentLava(dim, { x: fx, y: fy, z: fz })) {
                this.lastSafeGroundPos = { x: fx + 0.5, y: fy, z: fz + 0.5, dimId: dim.id };
            }
        }

        // LAPIS 4 — MID-AIR CATCH: jika terdorong mob / terpeleset jatuh >= 3.5 blok ke jurang atau ravine (bahkan saat mining!) -> refleks tangkap udara!
        if (!this.bot.isOnGround && this.lastSafeGroundPos && this.lastSafeGroundPos.dimId === dim.id) {
            let vy = 0;
            try { vy = this.bot.getVelocity()?.y ?? 0; } catch {}
            const fallen = this.lastSafeGroundPos.y - bLoc.y;
            if (vy < -0.35 && fallen >= 3.5 && !this.climbingWaterfallTarget) {
                const belowDrop = this.getDropDepthAt(dim, bLoc.x, bLoc.z, bLoc.y, 6);
                if (belowDrop.depth >= 2 || belowDrop.hitLava) {
                    try { this.bot.addEffect("slow_falling", 55, { amplifier: 0, showParticles: false }); } catch {}
                    if (now - (this.lastMidAirCatchTick || 0) >= 60) {
                        this.lastMidAirCatchTick = now;
                        const s = this.lastSafeGroundPos;
                        if (this.isSafePearlLandingSpot(dim, Math.floor(s.x), Math.floor(s.y), Math.floor(s.z))) {
                            try {
                                this.bot.teleport({ x: s.x, y: s.y, z: s.z }, { dimension: dim });
                                try { this.bot.addEffect("resistance", 30, { amplifier: 1, showParticles: false }); } catch {}
                                try { dim.playSound("mob.endermen.portal", s); } catch {}
                                try { dim.spawnParticle("minecraft:portal_directional", { x: s.x, y: s.y + 1.0, z: s.z }); } catch {}
                                this.notify("§d[Anti-Jurang] §f" + this.getBotName() + " refleks Ender Pearl kembali ke tepi atas sebelum jatuh ke jurang!");
                                return true;
                            } catch {}
                        }
                    }
                }
            }
        }

        // LAPIS 1 & 2 (Rem Tepi Jurang & Lompat Celah): SKIP saat sedang memecah blok (mining/logging) agar 0% mengganggu galian tangga!
        if (this.breakingLoc || !this.bot.isOnGround) return false;
        if (now - (this.lastCliffBrakeTick || 0) < 6) return false;

        let vx = 0, vz = 0;
        try {
            const v = this.bot.getVelocity();
            if (v) { vx = v.x || 0; vz = v.z || 0; }
        } catch {}
        const hSpd = Math.hypot(vx, vz);
        if (hSpd < 0.08) return false;
        const ux = vx / hSpd;
        const uz = vz / hSpd;

        const drop1 = this.getDropDepthAt(dim, bLoc.x + ux * 1.45, bLoc.z + uz * 1.45, bLoc.y, 5);
        const drop2 = this.getDropDepthAt(dim, bLoc.x + ux * 2.25, bLoc.z + uz * 2.25, bLoc.y, 5);
        const dangerAhead = drop1.depth >= 3 || drop1.hitLava || drop2.depth >= 4 || drop2.hitLava;
        if (!dangerAhead) return false;

        // LAPIS 2: Jika celah sempit (1-2 blok), ruang atas lega (>= 4 blok), & bukan lorong deepMining -> lompat menyeberang!
        if (!this.deepMiningActive && !drop1.hitLava && drop1.depth >= 3) {
            const ceilClr = this.getCeilingClearanceAbove(dim, bLoc.x, bLoc.y + 1, bLoc.z, 5);
            const across = this.getDropDepthAt(dim, bLoc.x + ux * 2.9, bLoc.z + uz * 2.9, bLoc.y, 3);
            if (ceilClr >= 4 && across.depth <= 1 && !across.hitLava) {
                this.lastCliffBrakeTick = now;
                try {
                    this.bot.jump();
                    this.bot.applyKnockback({ x: ux * 0.42, z: uz * 0.42 }, 0.34);
                } catch {}
                return true;
            }
        }

        // LAPIS 1: REM TEPI JURANG INSTAN + BELOK MENGITARI BIBIR JURANG!
        this.lastCliffBrakeTick = now;
        try {
            this.bot.stopMoving();
            this.bot.applyKnockback({ x: -ux * 0.28, z: -uz * 0.28 }, 0.04);
            const baseA = Math.atan2(uz, ux);
            for (const angOff of [1.25, -1.25, 2.0, -2.0]) {
                const na = baseA + angOff;
                const nx = Math.cos(na), nz = Math.sin(na);
                const sideDrop = this.getDropDepthAt(dim, bLoc.x + nx * 2.0, bLoc.z + nz * 2.0, bLoc.y, 4);
                if (sideDrop.depth <= 1 && !sideDrop.hitLava) {
                    const gy = this.findGroundY(dim, Math.floor(bLoc.x + nx * 2.5), Math.floor(bLoc.z + nz * 2.5), Math.floor(bLoc.y), false);
                    if (gy !== null && Math.abs(gy - bLoc.y) <= 1) {
                        this.bot.moveToLocation({ x: bLoc.x + nx * 2.5, y: gy, z: bLoc.z + nz * 2.5 }, { speed: 0.9 });
                        break;
                    }
                }
            }
        } catch {}
        return true;
    },

    blockKey(loc) {
        return Math.floor(loc.x) + "," + Math.floor(loc.y) + "," + Math.floor(loc.z);
    },

    isBlockBlacklisted(loc) {
        const exp = this.failedBlocks.get(this.blockKey(loc));
        if (!exp) return false;
        if (Main.currentTick >= exp) {
            this.failedBlocks.delete(this.blockKey(loc));
            return false;
        }
        return true;
    },

    blacklistBlock(loc, seconds = 35) {
        this.failedBlocks.set(this.blockKey(loc), Main.currentTick + seconds * TicksPerSecond);
    },

    isEntityBlacklisted(id) {
        const exp = this.failedEntities.get(id);
        if (!exp) return false;
        if (Main.currentTick >= exp) {
            this.failedEntities.delete(id);
            return false;
        }
        return true;
    },

    blacklistEntity(id, seconds = 20) {
        this.failedEntities.set(id, Main.currentTick + seconds * TicksPerSecond);
    },

    isScaffoldBlock(typeId) {
        const id = (typeId || "").toLowerCase();
        return id === "minecraft:dirt" || id === "minecraft:coarse_dirt" || id === "minecraft:cobblestone"
            || id === "minecraft:cobbled_deepslate" || id === "minecraft:stone" || id === "minecraft:deepslate"
            || id === "minecraft:andesite" || id === "minecraft:diorite" || id === "minecraft:granite"
            || id === "minecraft:tuff" || id === "minecraft:netherrack" || id === "minecraft:sandstone"
            || id === "minecraft:red_sandstone" || id === "minecraft:mud" || id === "minecraft:clay"
            || id === "minecraft:gravel" || id === "minecraft:sand"
            || id.endsWith("_planks");
    },

    countScaffoldBlocks(includeLogPlanksPotential = false) {
        let total = this.countItems((id) => this.isScaffoldBlock(id));
        if (includeLogPlanksPotential) {
            total += this.countItems((id) => LOG_TYPES.has(id)) * 4;
        }
        return total;
    },

    hasScaffoldBlock(includeLogPlanksPotential = false) {
        return this.countScaffoldBlocks(includeLogPlanksPotential) > 0;
    },

    // Cari 1 blok tanah permukaan aman di sekitar kaki (radius 1..3, bukan di bawah batang pohon & ada lantai padat di bawahnya) untuk bekal pijakan sebelum memanjat pohon tinggi!
    findNearbySurfaceDirt(dim, fx, fy, fz) {
        if (this.noBreakMode || this.isPosProtected({ x: fx, y: fy, z: fz }, dim?.id)) return null;
        const dirtSet = new Set(["minecraft:dirt", "minecraft:grass_block", "minecraft:coarse_dirt", "minecraft:podzol", "minecraft:rooted_dirt"]);
        const bLoc = this.bot?.location;
        if (!bLoc) return null;
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
        for (let r = 1; r <= 3; r++) {
            for (let dx = -r; dx <= r; dx++) {
                for (let dz = -r; dz <= r; dz++) {
                    if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                    for (const dy of [0, -1]) {
                        const pos = { x: fx + dx, y: fy + dy, z: fz + dz };
                        if (this.isBlockBlacklisted(pos) || this.isPosProtected(pos, dim?.id)) continue;
                        const center = { x: pos.x + 0.5, y: pos.y + 0.5, z: pos.z + 0.5 };
                        if (dist3(eyeLoc, center) > 4.2) continue;
                        try {
                            const blk = dim.getBlock(pos);
                            if (!blk || !dirtSet.has((blk.typeId || "").toLowerCase())) continue;
                            // Jangan gali blok yang tepat di atasnya ada batang kayu/chest/air, dan wajib ada lantai padat di bawahnya (anti jebol gua!)
                            const above = dim.getBlock({ x: pos.x, y: pos.y + 1, z: pos.z });
                            if (above && !above.isAir && !this.isPassableBlock(above)) continue;
                            const below = dim.getBlock({ x: pos.x, y: pos.y - 1, z: pos.z });
                            if (!this.isSolidGround(below)) continue;
                            if (this.hasAdjacentHazard(dim, pos)) continue;
                            return { pos, blk };
                        } catch {}
                    }
                }
            }
        }
        return null;
    },

    consumeOneScaffoldBlock(allowCraftPlanks = true) {
        const container = this.bot.getComponent("minecraft:inventory")?.container;
        if (!container) return null;
        const hasPick = this.getPickaxeTier() >= 1;
        // Jika belum punya Pickaxe -> JANGAN pakai cobblestone/batu untuk pillar pohon agar bongkar pillar tidak lambat dengan tangan kosong!
        const preferred = hasPick
            ? [
                "minecraft:dirt", "minecraft:coarse_dirt", "minecraft:mud", "minecraft:clay",
                "minecraft:gravel", "minecraft:sand", "minecraft:cobblestone", "minecraft:cobbled_deepslate",
                "minecraft:andesite", "minecraft:diorite", "minecraft:granite", "minecraft:tuff",
                "minecraft:netherrack", "minecraft:stone", "minecraft:sandstone"
            ]
            : ["minecraft:dirt", "minecraft:coarse_dirt", "minecraft:mud", "minecraft:clay", "minecraft:gravel", "minecraft:sand"];
        // 1. Prioritas utama: blok tanah/batu biasa
        for (const pref of preferred) {
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && it.typeId === pref) {
                    const typeId = it.typeId;
                    if (it.amount > 1) { it.amount -= 1; container.setItem(i, it); }
                    else container.setItem(i, undefined);
                    return typeId;
                }
            }
        }
        // 2. Prioritas kedua: planks yang sudah ada di tas
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && it.typeId.endsWith("_planks")) {
                const typeId = it.typeId;
                if (it.amount > 1) { it.amount -= 1; container.setItem(i, it); }
                else container.setItem(i, undefined);
                return typeId;
            }
        }
        // 3. Darurat di atas pohon saat dirt/cobble habis: ubah 1 log hasil tebangan -> 4 planks sesuai jenis kayu, pakai 1 untuk pijakan!
        if (allowCraftPlanks) {
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && LOG_TYPES.has(it.typeId)) {
                    const logId = it.typeId;
                    const plankId = logId.replace("_log", "_planks");
                    if (it.amount > 1) { it.amount -= 1; container.setItem(i, it); }
                    else container.setItem(i, undefined);
                    // Sisa 3 planks masuk ke tas (1 langsung dipakai untuk blok pijakan sekarang)
                    const safePlank = plankId.endsWith("_planks") ? plankId : "minecraft:oak_planks";
                    this.giveItem(safePlank, 3);
                    console.warn("[RealBotManager] Crafted 4 " + safePlank.replace("minecraft:", "") + " from 1 log for emergency pillar!");
                    return safePlank;
                }
            }
        }
        return null;
    },

    tryPillarUp(dim, trackForCleanup = true) {
        if (this.noBreakMode || this.isPosProtected(this.bot?.location, dim?.id)) return false;
        if (trackForCleanup && this.pillarBlocks.length >= 30) return false;
        if (Main.currentTick - this.lastPillarTick < 8) return false;
        // JANGAN PERNAH taruh blok pillar saat sedang berenang / di dalam air!
        try {
            if (this.bot.isInWater) return false;
            const b0 = dim.getBlock({ x: Math.floor(this.bot.location.x), y: Math.floor(this.bot.location.y), z: Math.floor(this.bot.location.z) });
            const bBelow = dim.getBlock({ x: Math.floor(this.bot.location.x), y: Math.floor(this.bot.location.y) - 1, z: Math.floor(this.bot.location.z) });
            if (this.isWaterBlock(b0) || this.isWaterBlock(bBelow)) return false;
        } catch {
            return false;
        }
        const bLoc = this.bot.location;
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);

        try {
            const headAbove = dim.getBlock({ x: fx, y: fy + 2, z: fz });
            if (headAbove && !headAbove.isAir && !this.isPassableBlock(headAbove)) {
                const hid = (headAbove.typeId || "").toLowerCase();
                if (hid.includes("leaves") || hid.includes("vine") || hid.includes("cocoa")) {
                    dim.setBlockType({ x: fx, y: fy + 2, z: fz }, "minecraft:air");
                } else {
                    return false;
                }
            }
        } catch {
            return false;
        }

        const blockId = this.consumeOneScaffoldBlock();
        if (!blockId) return false;

        try {
            this.lastPillarTick = Main.currentTick;
            this.bot.stopMoving();
            dim.setBlockType({ x: fx, y: fy, z: fz }, blockId);
            this.bot.teleport({ x: fx + 0.5, y: fy + 1.05, z: fz + 0.5 }, { dimension: dim });
            if (trackForCleanup) {
                const exists = this.pillarBlocks.some((p) => p.x === fx && p.y === fy && p.z === fz);
                if (!exists) this.pillarBlocks.push({ x: fx, y: fy, z: fz, typeId: blockId });
            }
            return true;
        } catch (err) {
            console.warn("[RealBotManager] pillarUp warn:", err?.message || err);
            return false;
        }
    },

    cleanupPillar(dim) {
        if (this.pillarBlocks.length === 0) {
            this.pillarDescending = false;
            return false;
        }
        this.pillarDescending = true;
        const bLoc = this.bot?.location;
        if (!bLoc) return false;
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };

        // Jika sedang menghancurkan blok pillar -> tunggu sampai selesai hancur!
        if (this.breakingLoc) {
            const isTracked = this.pillarBlocks.some((p) => p.x === this.breakingLoc.x && p.y === this.breakingLoc.y && p.z === this.breakingLoc.z);
            if (isTracked) {
                try {
                    const cur = dim.getBlock(this.breakingLoc);
                    const center = { x: this.breakingLoc.x + 0.5, y: this.breakingLoc.y + 0.5, z: this.breakingLoc.z + 0.5 };
                    const elapsed = Main.currentTick - this.breakingStartTick;
                    if (!cur || cur.isAir || this.isPassableBlock(cur)) {
                        this.bot.stopBreakingBlock();
                        this.pillarBlocks = this.pillarBlocks.filter((p) => !(p.x === this.breakingLoc.x && p.y === this.breakingLoc.y && p.z === this.breakingLoc.z));
                        this.breakingLoc = null;
                        this.breakingTypeId = null;
                    } else if (elapsed <= 100 && dist3(eyeLoc, center) <= 4.8) {
                        this.lastActionLabel = "cleanup_pillar(" + this.pillarBlocks.length + ")";
                        this.bot.stopMoving();
                        this.bot.lookAtBlock(this.breakingLoc);
                        return true;
                    } else {
                        this.bot.stopBreakingBlock();
                        this.breakingLoc = null;
                        this.breakingTypeId = null;
                    }
                } catch {
                    this.breakingLoc = null;
                    this.breakingTypeId = null;
                }
            }
        }

        const isCleanableScaffold = (blk, entry) => {
            if (!blk || blk.isAir || this.isPassableBlock(blk)) return false;
            return blk.typeId === entry.typeId || this.isScaffoldBlock(blk.typeId) || blk.typeId === "minecraft:grass_block";
        };

        // 1. Bersihkan entri puncak yang sudah kosong / bukan scaffold
        while (this.pillarBlocks.length > 0) {
            const top = this.pillarBlocks[this.pillarBlocks.length - 1];
            try {
                const b = dim.getBlock(top);
                if (!isCleanableScaffold(b, top)) {
                    this.pillarBlocks.pop();
                    continue;
                }
                const center = { x: top.x + 0.5, y: top.y + 0.5, z: top.z + 0.5 };
                if (dist3(eyeLoc, center) <= 4.8) {
                    this.bot.stopMoving();
                    this.selectToolForBlock(b.typeId);
                    this.bot.lookAtBlock(top);
                    this.bot.breakBlock(top);
                    this.breakingLoc = { x: top.x, y: top.y, z: top.z };
                    this.breakingTypeId = b.typeId;
                    this.breakingStartTick = Main.currentTick;
                    this.lastActionLabel = "cleanup_pillar(" + this.pillarBlocks.length + ")";
                    return true;
                }
                break;
            } catch {
                this.pillarBlocks.pop();
            }
        }

        if (this.pillarBlocks.length === 0) return false;

        // 2. Puncak di luar jangkauan (misal Ahmad terpental/jatuh) -> cek apakah ada blok pillar lain yang masih terjangkau!
        for (let i = this.pillarBlocks.length - 1; i >= 0; i--) {
            const entry = this.pillarBlocks[i];
            try {
                const b = dim.getBlock(entry);
                if (!isCleanableScaffold(b, entry)) {
                    this.pillarBlocks.splice(i, 1);
                    continue;
                }
                const center = { x: entry.x + 0.5, y: entry.y + 0.5, z: entry.z + 0.5 };
                if (dist3(eyeLoc, center) <= 4.8) {
                    this.bot.stopMoving();
                    this.selectToolForBlock(b.typeId);
                    this.bot.lookAtBlock(entry);
                    this.bot.breakBlock(entry);
                    this.breakingLoc = { x: entry.x, y: entry.y, z: entry.z };
                    this.breakingTypeId = b.typeId;
                    this.breakingStartTick = Main.currentTick;
                    this.lastActionLabel = "cleanup_pillar(" + this.pillarBlocks.length + ")";
                    return true;
                }
            } catch {}
        }

        // 3. Blok pillar tersisa melayang terlalu tinggi / jauh di luar jangkauan -> bongkar rapi dari atas & kembalikan ke tas Ahmad agar tidak ada dirt melayang!
        const orphan = this.pillarBlocks.pop();
        if (orphan) {
            try {
                const b = dim.getBlock(orphan);
                if (isCleanableScaffold(b, orphan)) {
                    dim.setBlockType(orphan, "minecraft:air");
                    this.giveItem(orphan.typeId || "minecraft:dirt", 1);
                    try { dim.playSound("dig.gravel", orphan); } catch {}
                    this.lastActionLabel = "cleanup_pillar(" + this.pillarBlocks.length + ")";
                    return true;
                }
            } catch {}
        }
        return this.pillarBlocks.length > 0;
    },

    // Hanya blok yang BENAR-BENAR tidak punya hitbox (BUKAN leaves, BUKAN water/lava!)
    isPassableBlock(b) {
        if (!b || b.isAir) return true;
        const id = (b.typeId || "").toLowerCase();
        if (id === "minecraft:water" || id === "minecraft:flowing_water" || id === "minecraft:lava" || id === "minecraft:flowing_lava") return false;
        if (id.includes("leaves")) return false;
        return (id.includes("grass") && !id.includes("grass_block"))
            || id.includes("flower") || id === "minecraft:dandelion" || id === "minecraft:poppy"
            || id.includes("fern") || id.includes("snow_layer") || id.includes("sapling")
            || id.includes("torch") || id.includes("carpet") || id.includes("bush")
            || id.includes("vine") || id.includes("double_plant") || id.includes("tallgrass")
            || id.includes("deadbush") || id.includes("sugar_cane") || id.includes("rail")
            || id.includes("seagrass") || id.includes("kelp");
    },

    // Hanya blok padat yang aman dipijak (BUKAN air, BUKAN daun, BUKAN bunga/rumput, BUKAN lava/kaktus)
    isSolidGround(b) {
        if (!b || b.isAir) return false;
        if (this.isWaterBlock(b) || this.isPassableBlock(b)) return false;
        const id = (b.typeId || "").toLowerCase();
        if (id.includes("lava") || id.includes("leaves") || id.includes("fence") || id.includes("wall")
            || id.includes("cactus") || id.includes("magma") || id.includes("campfire") || id.includes("fire")) {
            return false;
        }
        return true;
    },

    findGroundY(dim, x, z, refY, allowWaterSurface = false, preferDown = false) {
        const ix = Math.floor(x);
        const iz = Math.floor(z);
        const base = Math.floor(refY);
        for (let dy = 0; dy <= 8; dy++) {
            const tries = dy === 0 ? [0] : (preferDown ? [-dy, dy] : [dy, -dy]);
            for (const off of tries) {
                const y = base + off;
                if (y < -58 || y > 310) continue;
                try {
                    const below = dim.getBlock({ x: ix, y: y - 1, z: iz });
                    const feet = dim.getBlock({ x: ix, y, z: iz });
                    const head = dim.getBlock({ x: ix, y: y + 1, z: iz });
                    if (this.isSolidGround(below) && this.isPassableBlock(feet) && this.isPassableBlock(head)) {
                        return y;
                    }
                    if (allowWaterSurface && this.isWaterBlock(below) && this.isPassableBlock(feet) && this.isPassableBlock(head)) {
                        return y;
                    }
                } catch {}
            }
        }
        return null;
    },

    // AUTO-TUTUP PINTU & PAGAR: tutup kembali pintu/fence_gate yang dibuka Ahmad sendiri ~2.5 detik setelah dilewati (tunda jika ada player/Ahmad masih di ambang pintu!)
    scheduleAutoCloseDoor(dim, doorPosList, retriesLeft = 4) {
        if (!dim || !Array.isArray(doorPosList) || doorPosList.length === 0) return;
        if (!this.pendingCloseDoors) this.pendingCloseDoors = new Set();
        const freshList = [];
        for (const p of doorPosList) {
            const k = (dim.id || "ow") + ":" + p.x + "," + p.y + "," + p.z;
            if (!this.pendingCloseDoors.has(k)) {
                this.pendingCloseDoors.add(k);
                freshList.push({ pos: p, key: k });
            }
        }
        if (freshList.length === 0) return;

        const attemptClose = (left) => {
            try {
                // Cek apakah Ahmad atau player manusia masih berdiri rapat di ambang pintu (<= 2.2m) -> tunda 1.5 detik biar tidak terjepit!
                const refPos = freshList[0].pos;
                const center = { x: refPos.x + 0.5, y: refPos.y + 0.5, z: refPos.z + 0.5 };
                let someoneInDoorway = false;
                if (this.bot?.isValid && (!this.bot.dimension?.id || this.bot.dimension.id === dim.id)) {
                    if (dist3(this.bot.location, center) <= 2.3) someoneInDoorway = true;
                }
                if (!someoneInDoorway) {
                    try {
                        for (const pl of world.getAllPlayers()) {
                            if (!pl?.isValid || pl.id === this.bot?.id) continue;
                            if (pl.dimension?.id && pl.dimension.id !== dim.id) continue;
                            if (dist3(pl.location, center) <= 2.2) { someoneInDoorway = true; break; }
                        }
                    } catch {}
                }
                if (someoneInDoorway && left > 0) {
                    system.runTimeout(() => attemptClose(left - 1), 30);
                    return;
                }
                let closedAny = false;
                for (const item of freshList) {
                    this.pendingCloseDoors.delete(item.key);
                    try {
                        const b = dim.getBlock(item.pos);
                        if (!b) continue;
                        const bid = (b.typeId || "").toLowerCase();
                        if (!(bid.includes("_door") || bid.includes("fence_gate")) || bid.includes("iron_door")) continue;
                        if (b.permutation?.getState("open_bit") === true) {
                            b.setPermutation(b.permutation.withState("open_bit", false));
                            closedAny = true;
                        }
                    } catch {}
                }
                if (closedAny) {
                    try { dim.playSound("random.door_close", center); } catch {}
                }
            } catch {
                for (const item of freshList) this.pendingCloseDoors.delete(item.key);
            }
        };
        system.runTimeout(() => attemptClose(retriesLeft), 50);
    },

    openDoorAt(dim, pos) {
        try {
            const blk = dim.getBlock(pos);
            if (!blk) return false;
            const id = (blk.typeId || "").toLowerCase();
            if (!(id.includes("_door") || id.includes("fence_gate")) || id.includes("iron_door")) return false;
            // Jika terkena bagian atas pintu -> arahkan ke blok bawahnya (yang memegang state open_bit utama)
            let targetPos = { x: pos.x, y: pos.y, z: pos.z };
            let targetBlk = blk;
            if (blk.permutation?.getState("upper_block_bit") === true) {
                const lower = dim.getBlock({ x: pos.x, y: pos.y - 1, z: pos.z });
                if (lower && (lower.typeId || "").toLowerCase() === id) {
                    targetPos = { x: pos.x, y: pos.y - 1, z: pos.z };
                    targetBlk = lower;
                }
            }
            const openedDoors = [];
            if (targetBlk.permutation?.getState("open_bit") === false) {
                targetBlk.setPermutation(targetBlk.permutation.withState("open_bit", true));
                openedDoors.push({ x: targetPos.x, y: targetPos.y, z: targetPos.z });
            }
            // Cek juga daun pintu ganda (double door) tepat di sebelahnya agar keduanya terbuka lega!
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = targetPos.x + dx, ny = targetPos.y, nz = targetPos.z + dz;
                const nb = dim.getBlock({ x: nx, y: ny, z: nz });
                if (!nb) continue;
                const nid = (nb.typeId || "").toLowerCase();
                if ((nid.includes("_door") || nid.includes("fence_gate")) && !nid.includes("iron_door")) {
                    if (nb.permutation?.getState("open_bit") === false) {
                        nb.setPermutation(nb.permutation.withState("open_bit", true));
                        openedDoors.push({ x: nx, y: ny, z: nz });
                    }
                }
            }
            if (openedDoors.length > 0) {
                try { dim.playSound("random.door_open", { x: targetPos.x + 0.5, y: targetPos.y + 0.5, z: targetPos.z + 0.5 }); } catch {}
                this.lastDoorOpenTick = Main.currentTick;
                this.scheduleAutoCloseDoor(dim, openedDoors, 4);
                return true;
            }
            return false;
        } catch {
            return false;
        }
    },

    tryOpenNearbyDoor(dim, fx, fy, fz) {
        if (Main.currentTick - this.lastDoorOpenTick < 12) return false;
        try {
            for (let dx = -2; dx <= 2; dx++) {
                for (let dz = -2; dz <= 2; dz++) {
                    for (let dy = 0; dy <= 1; dy++) {
                        if (this.openDoorAt(dim, { x: fx + dx, y: fy + dy, z: fz + dz })) {
                            this.lastActionLabel = "open_door";
                            return true;
                        }
                    }
                }
            }
        } catch {}
        return false;
    },

    // Cek apakah pandangan dari mata Ahmad ke blok target terhalang tembok padat (bukan pintu/chest/kaca/air)
    isBlockedByWallToPos(dim, bLoc, targetPos) {
        try {
            const eye = { x: bLoc.x, y: bLoc.y + 1.55, z: bLoc.z };
            const tx = targetPos.x + 0.5;
            const ty = targetPos.y + 0.5;
            const tz = targetPos.z + 0.5;
            const dx = tx - eye.x, dy = ty - eye.y, dz = tz - eye.z;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (d <= 1.2) return false;
            const hit = dim.getBlockFromRay(eye, { x: dx / d, y: dy / d, z: dz / d }, {
                maxDistance: Math.max(0.5, d - 0.55),
                includePassableBlocks: false,
                includeLiquidBlocks: false
            });
            const hb = hit?.block;
            if (!hb || hb.isAir || this.isPassableBlock(hb)) return false;
            const hl = hb.location;
            if (hl.x === Math.floor(targetPos.x) && hl.y === Math.floor(targetPos.y) && hl.z === Math.floor(targetPos.z)) return false;
            const hid = (hb.typeId || "").toLowerCase();
            if (hid.includes("chest") || hid.includes("barrel") || hid.includes("furnace")) return false;
            return true;
        } catch {
            return false;
        }
    },

    // Cari pintu rumah terdekat (radius 18 blok) di sekitar target/rumah dan tentukan titik masuk (approachSpot) & titik tembus (throughSpot)!
    // doorIntent: "enter" (masuk ke dalam ruangan), "exit" (keluar ke langit terbuka), atau "auto"
    findBestHouseDoor(dim, bLoc, targetPos, searchCenter = null, doorIntent = "auto") {
        const ref = searchCenter || targetPos;
        const cx = Math.floor(ref.x);
        const cy = Math.floor(ref.y);
        const cz = Math.floor(ref.z);
        const r = 18; // 37x11x37 = 15.059 < 32.768!
        const botOpenSky = this.hasOpenSkyAbove(dim, Math.floor(bLoc.x), Math.floor(bLoc.y), Math.floor(bLoc.z), 40);
        let best = null;
        let bestScore = Infinity;

        try {
            const vol = new BlockVolume(
                { x: cx - r, y: Math.max(-60, cy - 5), z: cz - r },
                { x: cx + r, y: Math.min(315, cy + 5), z: cz + r }
            );
            const found = dim.getBlocks(vol, { includeTypes: getValidDoorBlockTypes() }, true);
            for (const pos of found.getBlockLocationIterator()) {
                try {
                    if (this.isBlockBlacklisted(pos)) continue;
                    const blk = dim.getBlock(pos);
                    if (!blk) continue;
                    const id = (blk.typeId || "").toLowerCase();
                    if (id.includes("iron_door")) continue;
                    if (blk.permutation?.getState("upper_block_bit") === true) continue;

                    // Temukan pasangan sisi terbuka pintu (Utara-Selatan atau Timur-Barat) — mendukung tangga/slab/teras naik-turun 1-2 blok!
                    const isDoorSideWalkable = (b) => {
                        if (!b || b.isAir || this.isPassableBlock(b)) return true;
                        const bid = (b.typeId || "").toLowerCase();
                        return bid.includes("_stairs") || bid.includes("_slab") || bid.includes("trapdoor") || bid.includes("pressure_plate");
                    };
                    const checkSide = (sx, sz) => {
                        const b0 = dim.getBlock({ x: sx, y: pos.y, z: sz });
                        const b1 = dim.getBlock({ x: sx, y: pos.y + 1, z: sz });
                        if (!isDoorSideWalkable(b0) || (b1 && !this.isPassableBlock(b1))) return null;
                        for (const dy of [-1, -2, -3]) {
                            const fl = dim.getBlock({ x: sx, y: pos.y + dy, z: sz });
                            if (this.isSolidGround(fl)) {
                                return { x: sx + 0.5, y: pos.y + dy + 1, z: sz + 0.5 };
                            }
                        }
                        return null;
                    };

                    const pairs = [
                        [checkSide(pos.x + 1, pos.z), checkSide(pos.x - 1, pos.z)],
                        [checkSide(pos.x, pos.z + 1), checkSide(pos.x, pos.z - 1)]
                    ];
                    let sideA = null, sideB = null;
                    for (const [a, b] of pairs) {
                        if (a && b) { sideA = a; sideB = b; break; }
                    }
                    if (!sideA || !sideB) continue;

                    // Tentukan approachSpot (sisi Ahmad sekarang!) & throughSpot (sisi seberang!) berdasarkan keterjangkauan NYATA + openSky!
                    let navA = false, navB = false;
                    try { navA = !!this.bot.navigateToLocation(sideA, 1.0)?.isFullPath; } catch {}
                    try { navB = !!this.bot.navigateToLocation(sideB, 1.0)?.isFullPath; } catch {}
                    const skyA = this.hasOpenSkyAbove(dim, Math.floor(sideA.x), Math.floor(sideA.y), Math.floor(sideA.z), 40);
                    const skyB = this.hasOpenSkyAbove(dim, Math.floor(sideB.x), Math.floor(sideB.y), Math.floor(sideB.z), 40);

                    let approachSpot = null, throughSpot = null;
                    if (doorIntent === "exit" && skyA !== skyB) {
                        // Keluar rumah: approach = sisi dalam (!sky), through = sisi luar (sky)!
                        approachSpot = skyA ? sideB : sideA;
                        throughSpot = skyA ? sideA : sideB;
                    } else if (doorIntent === "enter" && skyA !== skyB) {
                        // Masuk rumah: approach = sisi luar (sky), through = sisi dalam (!sky)!
                        approachSpot = skyA ? sideA : sideB;
                        throughSpot = skyA ? sideB : sideA;
                    } else if (navA !== navB) {
                        // Salah satu sisi bisa dijangkau utuh dari posisi Ahmad -> pasti itu sisi Ahmad sekarang!
                        approachSpot = navA ? sideA : sideB;
                        throughSpot = navA ? sideB : sideA;
                    } else if (skyA !== skyB) {
                        approachSpot = (skyA === botOpenSky) ? sideA : sideB;
                        throughSpot = (skyA === botOpenSky) ? sideB : sideA;
                    } else {
                        const dAT = Math.hypot(sideA.x - targetPos.x, sideA.z - targetPos.z);
                        const dBT = Math.hypot(sideB.x - targetPos.x, sideB.z - targetPos.z);
                        throughSpot = dAT <= dBT ? sideA : sideB;
                        approachSpot = dAT <= dBT ? sideB : sideA;
                    }

                    const approachReachable = (approachSpot === sideA) ? navA : navB;
                    const dBotApproach = Math.hypot(bLoc.x - approachSpot.x, bLoc.z - approachSpot.z);
                    const dThroughTarget = Math.hypot(throughSpot.x - targetPos.x, throughSpot.z - targetPos.z);
                    const reachableBonus = approachReachable ? -55 : 0;

                    const score = dBotApproach + dThroughTarget * 0.5 + Math.abs(pos.y - Math.floor(bLoc.y)) * 3 + reachableBonus;
                    if (score < bestScore) {
                        bestScore = score;
                        best = {
                            doorPos: { x: pos.x, y: pos.y, z: pos.z },
                            approachSpot,
                            throughSpot,
                            crossing: false,
                            intent: doorIntent,
                            createdTick: Main.currentTick
                        };
                    }
                } catch {}
            }
        } catch {}
        return best;
    },

    // Jika Ahmad berada DI DALAM ruangan Zona Aman (!openSky) tapi sedang mendapat tugas LUAR RUANGAN (mining/logging/hunt/free) -> keluar dulu lewat PINTU rumah!
    exitHouseThroughDoor(dim, bLoc) {
        if (Main.currentTick < (this.doorExitCooldownUntilTick || 0)) return false;
        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        if (this.hasOpenSkyAbove(dim, fx, fy, fz, 40)) {
            if (this.doorWaypoint?.intent === "exit") this.doorWaypoint = null;
            return false;
        }
        if (!this.isPosProtected(bLoc, dim?.id)) return false;
        return this.navigateViaHouseDoor(dim, bLoc, { x: bLoc.x + Math.cos(this.roamAngle) * 20, y: bLoc.y, z: bLoc.z + Math.sin(this.roamAngle) * 20 }, true, "exit");
    },

    // Navigasi cerdas masuk/keluar rumah lewat PINTU: jika terhalang tembok atau pintu tertutup -> cari pintu, jalan memutar ke pintu, buka pintu, lalu masuk/keluar!
    navigateViaHouseDoor(dim, bLoc, targetPos, preferDoor = false, doorIntent = "auto") {
        const dest = { x: targetPos.x, y: targetPos.y, z: targetPos.z };

        // 1. Jika tidak sedang melewati pintu & jalur langsung sudah terbuka lebar -> langsung jalan ke target!
        if (!this.doorWaypoint && !preferDoor) {
            try {
                const direct = this.bot.navigateToLocation(dest, 1.0);
                if (direct?.isFullPath && !this.isBlockedByWallToPos(dim, bLoc, dest)) {
                    return true;
                }
            } catch {}
        }

        // 2. Jika waypoint pintu kadaluwarsa (> 14 detik) atau intent berubah, reset agar scan ulang pintu terbaik
        if (this.doorWaypoint && ((Main.currentTick - this.doorWaypoint.createdTick > 280) || (doorIntent !== "auto" && this.doorWaypoint.intent !== doorIntent))) {
            this.doorWaypoint = null;
        }

        // 3. Cari pintu rumah jika belum punya target pintu aktif
        if (!this.doorWaypoint) {
            const center = (doorIntent === "exit" || Math.hypot(bLoc.x - dest.x, bLoc.z - dest.z) > 22) ? bLoc : dest;
            this.doorWaypoint = this.findBestHouseDoor(dim, bLoc, dest, center, doorIntent)
                || this.findBestHouseDoor(dim, bLoc, dest, bLoc, doorIntent);
        }

        const wp = this.doorWaypoint;
        if (!wp) return false;

        const doorCenter = { x: wp.doorPos.x + 0.5, y: wp.doorPos.y, z: wp.doorPos.z + 0.5 };
        const dDoor = Math.hypot(bLoc.x - doorCenter.x, bLoc.z - doorCenter.z);
        const dThrough = Math.hypot(bLoc.x - wp.throughSpot.x, bLoc.z - wp.throughSpot.z);

        // 4. Sudah berhasil menembus masuk/keluar sisi seberang pintu -> lepas waypoint pintu & langsung menuju target!
        if (wp.crossing && dThrough <= 1.35) {
            if (wp.intent === "exit") this.doorExitCooldownUntilTick = Main.currentTick + 120; // cooldown 6 detik agar tidak bolak-balik di teras beratap!
            this.doorWaypoint = null;
            try { this.bot.navigateToLocation(dest, 1.0); } catch {}
            return true;
        }

        // 5. Sudah dekat pintu (<= 2.7 blok) -> BUKA PINTU & melangkah mantap melewati ambang pintu (mata tegak, 0% nunduk & punya timeout anti-nyangkut!)
        if (dDoor <= 2.7 || wp.crossing) {
            this.openDoorAt(dim, wp.doorPos);
            wp.crossing = true;
            wp.crossingTicks = (wp.crossingTicks || 0) + 10;
            this.lastActionLabel = "enter_door";

            // Timeout 3 detik jika ambang pintu/karpet/tangga menghalangi -> lompat dulu, lalu langkah bersih ke seberang pintu (0 blok dirusak) & blacklist pintu macet!
            if (wp.crossingTicks >= 60) {
                const inProtCross = this.noBreakMode || this.isPosProtected(bLoc, dim?.id);
                if (inProtCross) {
                    try {
                        const safeOut = this.findSafeStandingSpotNear(dim, wp.throughSpot, 2) || wp.throughSpot;
                        this.bot.stopMoving();
                        this.bot.teleport({ x: safeOut.x, y: safeOut.y + 0.1, z: safeOut.z }, { dimension: dim });
                    } catch {}
                }
                this.blacklistBlock(wp.doorPos, 30);
                if (wp.intent === "exit") this.doorExitCooldownUntilTick = Main.currentTick + 120;
                this.doorWaypoint = null;
                return false;
            }
            try {
                const curRot = this.bot.getRotation?.();
                if (curRot && Math.abs(curRot.x) > 12) {
                    this.bot.setRotation({ x: 0, y: curRot.y || 0 });
                }
                if (wp.crossingTicks >= 30) {
                    this.bot.jump();
                    this.bot.navigateToLocation(wp.throughSpot, 1.0);
                } else {
                    this.bot.moveToLocation(wp.throughSpot, { speed: 1.0 });
                }
            } catch {}
            return true;
        }

        // 6. Jalan memutar di luar dinding menuju depan pintu (approachSpot)!
        this.lastActionLabel = "seek_door(" + Math.round(dDoor) + "m)";
        if (wp.lastDoorDist === undefined || dDoor < wp.lastDoorDist - 0.6) {
            wp.lastDoorDist = dDoor;
            wp.stuckTicks = 0;
        } else {
            wp.stuckTicks = (wp.stuckTicks || 0) + 10;
            // Abort unreachable door after 2.5s so the bot never stalls in seek_door under a porch or tree canopy.
            if (wp.stuckTicks >= 50) {
                this.blacklistBlock(wp.doorPos, 30);
                if (wp.intent === "exit") this.doorExitCooldownUntilTick = Main.currentTick + 120;
                this.doorWaypoint = null;
                return false;
            }
        }

        const fxD = Math.floor(bLoc.x), fyD = Math.floor(bLoc.y), fzD = Math.floor(bLoc.z);
        const needClimbUp = wp.approachSpot.y > bLoc.y + 1.1;
        const inProtDoor = this.noBreakMode || this.isPosProtected(bLoc, dim?.id);

        if (Main.currentTick - this.doorNavTick >= 15) {
            this.doorNavTick = Main.currentTick;
            try {
                const nav = this.bot.navigateToLocation(wp.approachSpot, 1.0);
                if (nav?.isFullPath) return true;
            } catch {}

            // Jika pintu lebih tinggi dari posisi Ahmad (misal di Y:63 sementara Ahmad di cekungan Y:60) atau macet >= 2 detik:
            // 1) Scan pijakan naik alami Y1 > Y0 dalam radius 12 blok dulu;
            // 2) Jika tidak ada / jauh & di luar Zona Aman -> LANGSUNG BRIDGING/PILLAR KE ATAS atau gali tangga naik!
            if (needClimbUp || wp.stuckTicks >= 30) {
                const stepUp = this.findElevatedOpenExit(dim, bLoc, wp.approachSpot.x, wp.approachSpot.z, 12);
                if (stepUp) {
                    this.lastActionLabel = "door_step_up(Y:" + Math.floor(stepUp.y) + ")";
                    try {
                        const sn = this.bot.navigateToLocation(stepUp, 1.0);
                        if (!sn?.isFullPath) this.bot.moveToLocation(stepUp, { speed: 1.0 });
                    } catch {}
                    return true;
                }
                if (!inProtDoor) {
                    const skyD = this.hasOpenSkyAbove(dim, fxD, fyD, fzD, 48);
                    if (skyD && this.hasScaffoldBlock(true) && this.escapePillarCount < 10) {
                        // Cek apakah atas kepala bebas untuk bridging/pillar naik ke level pintu!
                        let headFree = true;
                        try {
                            const h2 = dim.getBlock({ x: fxD, y: fyD + 2, z: fzD });
                            if (h2 && !h2.isAir && !this.isPassableBlock(h2) && !(h2.typeId || "").includes("leaves")) headFree = false;
                        } catch {}
                        if (headFree && this.tryPillarUp(dim, false)) {
                            this.escapePillarCount += 1;
                            wp.stuckTicks = 0;
                            this.lastActionLabel = "bridge_to_door(" + this.escapePillarCount + ")";
                            return true;
                        }
                    } else {
                        // Tidak punya blok scaffold di langit terbuka ATAU di bawah atap -> gali tangga naik ke level pintu (sekaligus dapat dirt/cobble buat bridging)!
                        const nearDirt = skyD ? this.findNearbySurfaceDirt(dim, fxD, fyD, fzD) : null;
                        if (nearDirt && !this.isPosProtected(nearDirt, dim?.id)) {
                            const dBlk = dim.getBlock(nearDirt);
                            if (dBlk && this.isBreakableEscapeBlock(dim, nearDirt, dBlk)) {
                                this.lastActionLabel = "gather_bridge_dirt";
                                return this.startEscapeBreak(dim, nearDirt, dBlk, null);
                            }
                        }
                        if (this.digStaircaseUp(dim, bLoc, wp.approachSpot.x, wp.approachSpot.z, wp.approachSpot.y)) {
                            wp.stuckTicks = 0;
                            return true;
                        }
                    }
                }
            }

            // Jika di dalam Zona Aman & pintu ada di sisi seberang rumah tapi Ahmad terjepit tembok/pagar > 5.5 detik -> pindah bersih ke depan pintu (0% rusak blok rumah!)
            if (inProtDoor && wp.stuckTicks >= 110) {
                try {
                    const safeDoor = this.findSafeStandingSpotNear(dim, wp.approachSpot, 3) || wp.approachSpot;
                    this.bot.stopMoving();
                    this.bot.teleport({ x: safeDoor.x, y: safeDoor.y + 0.1, z: safeDoor.z }, { dimension: dim });
                    this.openDoorAt(dim, wp.doorPos);
                    wp.stuckTicks = 0;
                    wp.lastDoorDist = 0;
                    this.lastActionLabel = "safezone_to_door";
                    this.notify("§b[Zona Aman] §5" + this.getBotName() + " §fmemutar ke depan pintu rumah (0 blok dirusak).");
                    return true;
                } catch {}
            }

            if (wp.stuckTicks >= 140) {
                this.doorWaypoint = null;
                return false;
            }

            // Jika pintu ada di sisi seberang rumah (terhalang sudut tembok), KOMITMEN memutar 1 sisi sudut rumah dulu (tidak bolak-balik kiri-kanan!)
            if (!wp.circleSide) wp.circleSide = 1;
            if (wp.stuckTicks === 60) wp.circleSide *= -1; // jika sisi pertama buntu 3 detik -> balik arah memutar sisi satunya!
            const baseAng = Math.atan2(wp.approachSpot.z - bLoc.z, wp.approachSpot.x - bLoc.x);
            const s = wp.circleSide;
            for (const off of [0.85 * s, 1.35 * s, 1.85 * s, 2.35 * s, -0.85 * s, -1.45 * s]) {
                const wx = bLoc.x + Math.cos(baseAng + off) * 8;
                const wz = bLoc.z + Math.sin(baseAng + off) * 8;
                if (this.navigateSmart(dim, wx, wz, bLoc.y, 1.0, false)) {
                    return true;
                }
            }
            try { this.bot.moveToLocation(wp.approachSpot, { speed: 1.0 }); } catch {}
        }
        return true;
    },

    clearBlockingLeaves(dim, targetX, targetZ) {
        if (this.noBreakMode) return false;
        try {
            const bLoc = this.bot.location;
            const dx = targetX - bLoc.x;
            const dz = targetZ - bLoc.z;
            const d = Math.hypot(dx, dz) || 1;
            const sx = Math.round(dx / d);
            const sz = Math.round(dz / d);
            const fx = Math.floor(bLoc.x);
            const fy = Math.floor(bLoc.y);
            const fz = Math.floor(bLoc.z);
            const checks = [
                { x: fx + sx, y: fy, z: fz + sz },
                { x: fx + sx, y: fy + 1, z: fz + sz },
                { x: fx, y: fy + 1, z: fz },
                { x: fx, y: fy + 2, z: fz }
            ];
            let cleared = 0;
            for (const p of checks) {
                if (this.isPosProtected(p, dim?.id)) continue;
                const blk = dim.getBlock(p);
                if (blk && !blk.isAir && (blk.typeId || "").includes("leaves")) {
                    dim.setBlockType(p, "minecraft:air");
                    cleared++;
                }
            }
            return cleared > 0;
        } catch {
            return false;
        }
    },

    hasAdjacentHazard(dim, pos) {
        const dirs = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]];
        for (const [dx, dy, dz] of dirs) {
            try {
                const nb = dim.getBlock({ x: pos.x + dx, y: pos.y + dy, z: pos.z + dz });
                if (!nb) continue;
                const id = (nb.typeId || "").toLowerCase();
                if (id === "minecraft:lava" || id === "minecraft:flowing_lava") return true;
                if (dy >= 0 && (id === "minecraft:water" || id === "minecraft:flowing_water")) return true;
            } catch {}
        }
        return false;
    },

    hasAdjacentLava(dim, pos) {
        const dirs = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]];
        for (const [dx, dy, dz] of dirs) {
            try {
                const nb = dim.getBlock({ x: pos.x + dx, y: pos.y + dy, z: pos.z + dz });
                if (!nb) continue;
                const id = (nb.typeId || "").toLowerCase();
                if (id === "minecraft:lava" || id === "minecraft:flowing_lava") return true;
            } catch {}
        }
        return false;
    },

    isSafeObstacleToDig(dim, pos, blk) {
        if (!blk || blk.isAir) return false;
        if (this.noBreakMode || this.isPosProtected(pos, dim?.id) || this.isPlayerBuiltBlock(blk.typeId)) return false;
        if (this.isBlockBlacklisted(pos)) return false;
        const id = (blk.typeId || "").toLowerCase();
        const isLeaf = id.includes("leaves");
        const isSoft = SOFT_OBSTACLES.has(id);
        const isRock = ROCK_OBSTACLES.has(id) && this.getPickaxeTier() >= 1;
        if (!isLeaf && !isSoft && !isRock) return false;
        if (this.hasAdjacentHazard(dim, pos)) return false;
        return true;
    },

    isBreakableEscapeBlock(dim, pos, blk) {
        if (!blk || blk.isAir || this.isPassableBlock(blk) || this.isWaterBlock(blk)) return false;
        // Di dalam Zona Aman Rumah atau Mode Anti-Hancur -> DILARANG KERAS bobol blok!
        // Di LUAR Zona Aman -> BOLEH bobol keluar jebakan (termasuk planks/fence/stone/dirt), tetap lindungi chest/furnace/bed/bedrock!
        if (this.noBreakMode || this.isPosProtected(pos, dim?.id)) return false;
        if (this.isBlockBlacklisted(pos)) return false;
        const id = (blk.typeId || "").toLowerCase();
        // Jangan pernah hancurkan blok tak terhancurkan / kontainer / utilitas penting player
        const forbidden = [
            "bedrock", "barrier", "command_block", "structure_block", "jigsaw",
            "end_portal", "spawner", "reinforced_deepslate", "obsidian", "respawn_anchor",
            "ancient_debris", "chest", "barrel", "shulker", "furnace", "smoker",
            "crafting_table", "enchanting", "anvil", "beacon", "brewing_stand", "bed", "bell"
        ];
        if (forbidden.some((kw) => id.includes(kw))) return false;
        if (this.hasAdjacentHazard(dim, pos)) return false;
        return true;
    },

    selectToolForBlock(typeId, preferredKeywords = null) {
        const id = (typeId || "").toLowerCase();
        if (SOFT_OBSTACLES.has(id)) {
            const s = this.selectBestItem(["netherite_shovel", "diamond_shovel", "iron_shovel", "stone_shovel", "wooden_shovel"]);
            if (s < 0) this.selectEmptyOrSafeHand();
            return;
        }
        if (id.includes("leaves") || id.includes("glass") || id.includes("wool")) {
            this.selectEmptyOrSafeHand();
            return;
        }
        if (id.includes("log") || id.includes("plank") || id.includes("wood") || id.includes("fence") || id.includes("door") || id.includes("bamboo")) {
            const a = this.selectBestItem(preferredKeywords || ["netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "wooden_axe"]);
            if (a < 0) this.selectEmptyOrSafeHand();
            return;
        }
        if (ROCK_OBSTACLES.has(id) || id.includes("stone") || id.includes("brick") || id.includes("deepslate") || id.includes("ore") || id.includes("concrete") || id.includes("terracotta") || id.includes("basalt") || id.includes("quartz")) {
            const p = this.selectBestItem(preferredKeywords || ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe", "stone_pickaxe", "wooden_pickaxe"]);
            if (p < 0) this.selectEmptyOrSafeHand();
            return;
        }
        if (Array.isArray(preferredKeywords) && preferredKeywords.length > 0) {
            const t = this.selectBestItem(preferredKeywords);
            if (t < 0) this.selectEmptyOrSafeHand();
        } else {
            this.selectEmptyOrSafeHand();
        }
    },

    startBreakingBlock(dim, loc, blk, preferredKeywords = null, allowWaterAdjacent = false) {
        try {
            const bPos = { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) };
            // ZONA AMAN RUMAH & MODE ANTI-HANCUR: DILARANG KERAS menghancurkan blok apa pun di dalam zona terlindungi!
            if (this.noBreakMode || this.isPosProtected(bPos, dim?.id)) {
                return false;
            }
            // Jangan hancurkan batu/cobblestone/ore yang bersebelahan langsung dengan lava (atau air, kecuali sedang terpaksa menggali keluar gua basah)!
            if (blk && !LOG_TYPES.has(blk.typeId)) {
                const blocked = allowWaterAdjacent ? this.hasAdjacentLava(dim, bPos) : this.hasAdjacentHazard(dim, bPos);
                if (blocked) {
                    this.blacklistBlock(loc, 30);
                    return false;
                }
            }
            this.bot.stopMoving();
            this.selectToolForBlock(blk.typeId, preferredKeywords);
            this.bot.lookAtBlock(loc);
            const started = this.bot.breakBlock(loc);
            if (started === false) {
                this.blacklistBlock(loc, 35);
                return false;
            }
            this.breakingLoc = { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) };
            this.breakingTypeId = blk.typeId;
            this.breakingStartTick = Main.currentTick;
            this.lastActionLabel = "break:" + blk.typeId.replace("minecraft:", "");
            return true;
        } catch (err) {
            console.warn("[RealBotManager] breakBlock err:", err?.message || err);
            this.blacklistBlock(loc, 35);
            return false;
        }
    },

    findLineOfSightObstacle(dim, eyeLoc, targetLoc) {
        const tx = targetLoc.x + 0.5;
        const ty = targetLoc.y + 0.5;
        const tz = targetLoc.z + 0.5;
        const dx = tx - eyeLoc.x;
        const dy = ty - eyeLoc.y;
        const dz = tz - eyeLoc.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < 0.8) return null;
        const ux = dx / dist;
        const uy = dy / dist;
        const uz = dz / dist;

        // 1. Cek raycast resmi engine Bedrock jika tersedia
        try {
            const hit = dim.getBlockFromRay(eyeLoc, { x: ux, y: uy, z: uz }, {
                maxDistance: dist,
                includePassableBlocks: false,
                includeLiquidBlocks: false
            });
            const hb = hit?.block;
            if (hb && !hb.isAir) {
                const hl = hb.location;
                if (hl.x !== targetLoc.x || hl.y !== targetLoc.y || hl.z !== targetLoc.z) {
                    if (this.isSafeObstacleToDig(dim, hl, hb)) return hb;
                }
            }
        } catch {}

        // 2. Fallback step-ray 0.5 blok (menangkap dirt/gravel tepat di depan target)
        const steps = Math.floor((dist - 0.4) / 0.5);
        for (let s = 1; s <= steps; s++) {
            const px = Math.floor(eyeLoc.x + ux * (s * 0.5));
            const py = Math.floor(eyeLoc.y + uy * (s * 0.5));
            const pz = Math.floor(eyeLoc.z + uz * (s * 0.5));
            if (px === targetLoc.x && py === targetLoc.y && pz === targetLoc.z) break;
            try {
                const b = dim.getBlock({ x: px, y: py, z: pz });
                if (b && !b.isAir && !this.isPassableBlock(b)) {
                    if (this.isSafeObstacleToDig(dim, { x: px, y: py, z: pz }, b)) return b;
                    break;
                }
            } catch {}
        }
        return null;
    },

    tryBreakBlockingObstacle(dim, targetX, targetY, targetZ) {
        try {
            const bLoc = this.bot.location;
            const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
            const dx = targetX - bLoc.x;
            const dz = targetZ - bLoc.z;
            const horiz = Math.hypot(dx, dz) || 1;
            const sx = Math.round(dx / horiz);
            const sz = Math.round(dz / horiz);
            const fx = Math.floor(bLoc.x);
            const fy = Math.floor(bLoc.y);
            const fz = Math.floor(bLoc.z);

            const candidates = [];
            if (sx !== 0 || sz !== 0) {
                // Utamakan blok setinggi kepala & kaki tepat di depan (gali terowongan 2 blok tinggi!)
                candidates.push({ x: fx + sx, y: fy + 1, z: fz + sz });
                candidates.push({ x: fx + sx, y: fy, z: fz + sz });
                // Jika target di atas -> bersihkan blok penghalang lompatan
                if (targetY > fy + 0.5) {
                    candidates.push({ x: fx, y: fy + 2, z: fz });
                    candidates.push({ x: fx + sx, y: fy + 2, z: fz + sz });
                }
                // Jika target di bawah -> gali tangga turun melalui dirt/stone di depan-bawah!
                if (targetY < fy - 0.5) {
                    candidates.push({ x: fx + sx, y: fy - 1, z: fz + sz });
                }
            }
            if (targetY < fy - 0.5) {
                // Jika target tepat di bawah kaki (misal batu tertutup 1-2 lapis dirt)
                candidates.push({ x: fx, y: fy - 1, z: fz });
            }

            for (const p of candidates) {
                const center = { x: p.x + 0.5, y: p.y + 0.5, z: p.z + 0.5 };
                if (dist3(eyeLoc, center) > 4.4) continue;
                const blk = dim.getBlock(p);
                if (this.isSafeObstacleToDig(dim, p, blk)) {
                    if (this.startBreakingBlock(dim, p, blk)) {
                        return true;
                    }
                }
            }
        } catch {}
        return false;
    },

    navigateSmart(dim, destX, destZ, refY, speed = 1.0, allowWater = false, preferDown = false) {
        const bLoc = this.bot.location;
        const safeSpeed = Math.max(0.6, Math.min(1.0, Number(speed) || 1.0));
        const dx = destX - bLoc.x;
        const dz = destZ - bLoc.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.8) return true;

        let tx = destX;
        let tz = destZ;
        if (dist > 11) {
            tx = bLoc.x + (dx / dist) * 10;
            tz = bLoc.z + (dz / dist) * 10;
        }

        // Look-Ahead Hindari Air Mengalir: saat di darat, jangan melangkah lurus ke aliran air gua/lereng -> belok memutar dulu!
        if (!allowWater && !this.bot.isInWater) {
            try {
                const ux = dx / dist;
                const uz = dz / dist;
                const fy = Math.floor(bLoc.y);
                let currentAhead = false;
                for (let step = 1; step <= 2; step++) {
                    const cx = Math.floor(bLoc.x + ux * step);
                    const cz = Math.floor(bLoc.z + uz * step);
                    const b0 = dim.getBlock({ x: cx, y: fy, z: cz });
                    const bDown = dim.getBlock({ x: cx, y: fy - 1, z: cz });
                    if (this.isFlowingWaterBlock(b0) || this.isFlowingWaterBlock(bDown)) {
                        currentAhead = true;
                        break;
                    }
                }
                if (currentAhead) {
                    const baseAng = Math.atan2(dz, dx);
                    for (const off of [0.95, -0.95, 1.45, -1.45]) {
                        const sx = bLoc.x + Math.cos(baseAng + off) * 4;
                        const sz = bLoc.z + Math.sin(baseAng + off) * 4;
                        const sy = this.findGroundY(dim, sx, sz, bLoc.y, false, preferDown);
                        if (sy !== null && Math.abs(sy - bLoc.y) <= 2) {
                            const midB = dim.getBlock({ x: Math.floor((bLoc.x + sx) / 2), y: Math.floor(sy), z: Math.floor((bLoc.z + sz) / 2) });
                            if (!this.isFlowingWaterBlock(midB)) {
                                tx = sx;
                                tz = sz;
                                break;
                            }
                        }
                    }
                }
            } catch {}
        }

        let gy = this.findGroundY(dim, tx, tz, refY, allowWater, preferDown);
        if (gy === null) {
            // Coba geser 1-2 blok ke samping jika titik tepat di atas pohon/air
            const nudges = [[1,0],[-1,0],[0,1],[0,-1],[2,0],[-2,0],[0,2],[0,-2]];
            for (const [nx, nz] of nudges) {
                const testY = this.findGroundY(dim, tx + nx, tz + nz, refY, allowWater, preferDown);
                if (testY !== null) {
                    tx += nx;
                    tz += nz;
                    gy = testY;
                    break;
                }
            }
        }
        if (gy === null) return false;

        try {
            const target = { x: tx, y: gy, z: tz };
            const res = this.bot.navigateToLocation(target, safeSpeed);
            if (res && res.isFullPath) {
                return true;
            }
            // Bounded Mini-A* 2.5D fallback saat jalur native terhalang tebing/pagar/sungai/gua
            if (dist >= 2.2 && typeof this.tryMiniAStarNavigateStep === "function") {
                if (this.tryMiniAStarNavigateStep(dim, bLoc, destX, destZ, refY, safeSpeed, allowWater)) {
                    return true;
                }
            }
            // Rough-terrain intermediate step: if the 8-10m goal has no full path, step onto a walkable 3.2m ledge along the same heading.
            if (dist > 3.5) {
                const ux = dx / dist, uz = dz / dist;
                const midX = bLoc.x + ux * 3.2;
                const midZ = bLoc.z + uz * 3.2;
                const midY = this.findGroundY(dim, midX, midZ, bLoc.y, allowWater, preferDown);
                if (midY !== null && Math.abs(midY - bLoc.y) <= 1.5 && !this.hasAdjacentLava(dim, { x: midX, y: midY, z: midZ })) {
                    const midTarget = { x: midX, y: midY, z: midZ };
                    const midRes = this.bot.navigateToLocation(midTarget, safeSpeed);
                    if (midRes && midRes.isFullPath) return true;
                    this.bot.moveToLocation(midTarget, { speed: safeSpeed });
                    if (midY > bLoc.y + 0.35 || this.bot.isInWater) {
                        try { this.bot.jump(); } catch {}
                    }
                    return true;
                }
            }
            // Direct short-step fallback when target is close and within jumpable elevation.
            if (dist <= 11 && Math.abs(gy - bLoc.y) <= 2.2) {
                this.bot.moveToLocation(target, { speed: safeSpeed });
                if (gy > bLoc.y + 0.35 || this.bot.isInWater) {
                    try { this.bot.jump(); } catch {}
                }
                return true;
            }
            return false;
        } catch (err) {
            console.warn("[RealBotManager] navigateSmart warn:", err?.message || err);
            return false;
        }
    },

    hasOpenSkyAbove(dim, fx, fy, fz, maxH = 96) {
        try {
            const cap = Math.min(315 - fy, maxH);
            for (let dy = 2; dy <= cap; dy += (dy < 24 ? 1 : 2)) {
                const b = dim.getBlock({ x: fx, y: fy + dy, z: fz });
                if (b && !b.isAir && !this.isPassableBlock(b) && !this.isWaterBlock(b) && !(b.typeId || "").includes("leaves")) {
                    return false;
                }
            }
            return true;
        } catch {
            return true;
        }
    },

    roamExplore(bLoc, allowWater = false, preferDown = false) {
        const dim = this.bot.dimension || overworld;
        this.lastActionLabel = preferDown ? "explore_deep" : "roam";
        try {
            if (this.bot.isInWater) this.bot.jump();
        } catch {}

        // Deteksi nyangkut saat roaming: jika 2.5 detik tidak pindah >= 0.7 blok -> lompat, bersihkan daun, putar arah!
        if (!this.roamCheckPos) {
            this.roamCheckPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.roamCheckTick = Main.currentTick;
        } else if (Main.currentTick - this.roamCheckTick >= 50) {
            const moved = Math.hypot(bLoc.x - this.roamCheckPos.x, bLoc.z - this.roamCheckPos.z);
            this.roamCheckPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.roamCheckTick = Main.currentTick;
            if (moved < 0.7) {
                const aheadX = bLoc.x + Math.cos(this.roamAngle) * 2;
                const aheadZ = bLoc.z + Math.sin(this.roamAngle) * 2;
                if (ORE_TARGETS[this.mode] && this.isUnderStoneLayer(dim, Math.floor(bLoc.x), Math.floor(bLoc.y), Math.floor(bLoc.z))
                    && this.tryBreakBlockingObstacle(dim, aheadX, bLoc.y + (preferDown ? -0.5 : 0.5), aheadZ)) {
                    return true;
                }
                this.clearBlockingLeaves(dim, aheadX, aheadZ);
                try { this.bot.jump(); } catch {}
                this.roamAngle += 1.65;
                this.lastRoamNavTick = 0; // langsung cari arah baru
            }
        }

        if (Main.currentTick - this.lastRoamTurnTick > 240) {
            this.lastRoamTurnTick = Main.currentTick;
            if (typeof this.pickUnexploredAngle === "function") {
                this.roamAngle = this.pickUnexploredAngle(dim?.id || "minecraft:overworld", bLoc, this.roamAngle + (Math.random() - 0.5) * 1.4);
            } else {
                this.roamAngle += (Math.random() - 0.5) * 1.4;
            }
        }

        if (Main.currentTick - this.lastRoamNavTick >= 40) {
            this.lastRoamNavTick = Main.currentTick;

            // Mode jelajah gua/kedalaman (preferDown): cari arah jalan menurun paling dalam agar BERANI turun ke gua/jurang ore!
            if (preferDown) {
                let bestCand = null;
                let lowestY = Infinity;
                for (let attempt = 0; attempt < 8; attempt++) {
                    const angle = this.roamAngle + attempt * (Math.PI / 4);
                    for (const step of [9, 6]) {
                        const wx = bLoc.x + Math.cos(angle) * step;
                        const wz = bLoc.z + Math.sin(angle) * step;
                        const gy = this.findGroundY(dim, wx, wz, bLoc.y, allowWater || attempt >= 4, true);
                        if (gy === null) continue;
                        if (gy < lowestY && gy >= bLoc.y - 7) {
                            lowestY = gy;
                            bestCand = { wx, wz, gy, angle };
                        }
                    }
                }
                if (bestCand && this.navigateSmart(dim, bestCand.wx, bestCand.wz, bestCand.gy, 1.0, true, true)) {
                    this.roamAngle = bestCand.angle;
                    return true;
                }
            }

            // Surface roaming: pick smooth walkable ground (-1..+2 blocks) instead of chasing unreachable cliff walls.
            if (!preferDown) {
                let bestWalk = null;
                let bestScore = -Infinity;
                for (let attempt = 0; attempt < 8; attempt++) {
                    const angle = this.roamAngle + attempt * (Math.PI / 4);
                    for (const step of [7, 4, 3]) {
                        const wx = bLoc.x + Math.cos(angle) * step;
                        const wz = bLoc.z + Math.sin(angle) * step;
                        const gy = this.findGroundY(dim, wx, wz, bLoc.y, false, false);
                        if (gy === null) continue;
                        const dy = gy - bLoc.y;
                        // Reject steep cliffs (> +2.2m) and deep pits (< -2.0m) so the bot walks smoothly over rolling terrain.
                        if (dy > 2.2 || dy < -2.0) continue;
                        if (this.hasAdjacentLava(dim, { x: wx, y: gy, z: wz })) continue;
                        // Reward gentle level/slight-uphill terrain (+0..+1m) and penalize sharp elevation jumps.
                        const gentleBonus = (dy >= -0.5 && dy <= 1.2) ? 4.0 : 1.0;
                        const skyBonus = this.hasOpenSkyAbove(dim, Math.floor(wx), Math.floor(gy), Math.floor(wz), 24) ? 2.5 : 0;
                        const score = gentleBonus + skyBonus - Math.abs(dy - 0.3) * 1.6 - attempt * 0.45;
                        if (score > bestScore) {
                            bestScore = score;
                            bestWalk = { wx, wz, gy, angle };
                        }
                    }
                }
                if (bestWalk && this.navigateSmart(dim, bestWalk.wx, bestWalk.wz, bestWalk.gy, 1.0, false, false)) {
                    this.roamAngle = bestWalk.angle;
                    return true;
                }
            }

            for (let attempt = 0; attempt < 6; attempt++) {
                const angle = this.roamAngle + attempt * 1.05;
                const step = attempt < 3 ? 9 : 5;
                const wx = bLoc.x + Math.cos(angle) * step;
                const wz = bLoc.z + Math.sin(angle) * step;
                if (this.navigateSmart(dim, wx, wz, bLoc.y, 1.0, allowWater || attempt >= 2, preferDown)) {
                    this.roamAngle = angle;
                    return true;
                }
            }
            // Fallback terakhir: jalan lurus 4 blok ke arah terbuka
            this.roamAngle += 1.9;
            try {
                this.bot.moveToLocation(
                    { x: bLoc.x + Math.cos(this.roamAngle) * 4, y: bLoc.y, z: bLoc.z + Math.sin(this.roamAngle) * 4 },
                    { speed: 1.0 }
                );
                this.bot.jump();
            } catch {}
        }
        return false;
    },

    // Navigasi perjalanan jarak jauh tegas tanpa berputar-putar bingung (berenang aktif menyeberangi sungai/danau!)
    walkTowardPoint(dim, bLoc, targetX, targetZ) {
        const dx = targetX - bLoc.x;
        const dz = targetZ - bLoc.z;
        const totalD = Math.hypot(dx, dz) || 1;
        const ux = dx / totalD;
        const uz = dz / totalD;
        const baseAngle = Math.atan2(dz, dx);

        // 1. Jika sedang DI AIR -> berenang fisik aktif lurus menyeberang menuju target!
        let inWaterNow = false;
        try {
            const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
            inWaterNow = !!this.bot.isInWater
                || this.isWaterBlock(dim.getBlock({ x: fx, y: fy, z: fz }))
                || this.isWaterBlock(dim.getBlock({ x: fx, y: fy - 1, z: fz }));
        } catch {}

        if (inWaterNow) {
            this.swimCruiseTarget = { x: targetX, z: targetZ };
            this.swimCruiseUntilTick = Main.currentTick + 25;
            try {
                this.bot.lookAtLocation({ x: targetX, y: bLoc.y + 1.5, z: targetZ });
                if (this.bot.isInWater) this.bot.swim();
                this.bot.moveToLocation({ x: bLoc.x + ux * 6, y: bLoc.y + 0.5, z: bLoc.z + uz * 6 }, { speed: 1.0 });
                this.bot.jump();
                this.pushSwim(ux * 0.36, 0.24, uz * 0.36);
            } catch {}
            return true;
        }
        this.swimCruiseTarget = null;
        try { if (this.bot.isSwimming) this.bot.stopSwimming(); } catch {}

        // 2. Jika di tepi sungai/danau dan tepat di depan (1..3 blok searah tujuan) ada air -> langsung nyebur & berenang menyeberang!
        let waterAhead = false;
        try {
            for (let s = 1; s <= 3; s++) {
                const cx = Math.floor(bLoc.x + ux * s);
                const cz = Math.floor(bLoc.z + uz * s);
                const fy = Math.floor(bLoc.y);
                const b0 = dim.getBlock({ x: cx, y: fy, z: cz });
                const bDown = dim.getBlock({ x: cx, y: fy - 1, z: cz });
                const bDown2 = dim.getBlock({ x: cx, y: fy - 2, z: cz });
                if (this.isWaterBlock(b0) || this.isWaterBlock(bDown) || this.isWaterBlock(bDown2)) {
                    waterAhead = true;
                    break;
                }
            }
        } catch {}

        if (waterAhead) {
            try {
                this.bot.lookAtLocation({ x: targetX, y: bLoc.y + 1.5, z: targetZ });
                this.bot.moveToLocation({ x: bLoc.x + ux * 5, y: bLoc.y, z: bLoc.z + uz * 5 }, { speed: 1.0 });
                this.bot.jump();
                this.pushSwim(ux * 0.30, 0.22, uz * 0.30);
            } catch {}
            return true;
        }

        if (!this.travelStuckPos || Math.hypot(bLoc.x - this.travelStuckPos.x, bLoc.z - this.travelStuckPos.z) >= 1.2) {
            this.travelStuckPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.travelStuckTicks = 0;
        } else {
            this.travelStuckTicks += 10;
        }

        // Lacak kemajuan jarak nyata ke tujuan (mendeteksi bolak-balik / terjebak di dalam gorong-gorong atau bukit!)
        const tKey = Math.round(targetX / 4) + "," + Math.round(targetZ / 4);
        if (this.travelProgressTargetKey !== tKey || totalD < this.travelProgressDist - 2.5) {
            this.travelProgressTargetKey = tKey;
            this.travelProgressDist = totalD;
            this.travelProgressTicks = 0;
        } else {
            this.travelProgressTicks += 10;
        }

        // Jika Ahmad sedang di dalam ruangan Zona Aman (!openSky) dan mau berjalan ke luar rumah -> LANGSUNG arahkan keluar lewat pintu rumah (jangan mepet tembok dulu!)
        const fxW = Math.floor(bLoc.x), fyW = Math.floor(bLoc.y), fzW = Math.floor(bLoc.z);
        if (this.isPosProtected(bLoc, dim?.id) && !this.hasOpenSkyAbove(dim, fxW, fyW, fzW, 40) && !this.isPosProtected({ x: targetX, y: bLoc.y, z: targetZ }, dim?.id)) {
            if (this.navigateViaHouseDoor(dim, bLoc, { x: targetX, y: bLoc.y, z: targetZ }, true, "exit")) {
                return true;
            }
        }

        const stuck = this.travelStuckTicks >= 50 || this.travelProgressTicks >= 60;
        if (stuck) {
            const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
            const aheadX = bLoc.x + ux * 2;
            const aheadZ = bLoc.z + uz * 2;
            this.tryOpenNearbyDoor(dim, fx, fy, fz);
            this.clearBlockingLeaves(dim, aheadX, aheadZ);

            // Di DALAM Zona Aman / rumah bertembok: jika jalan terhalang tembok, CARI & LEWATI PINTU RUMAH (jangan seruduk tembok!)
            const inProtected = this.noBreakMode || this.isPosProtected(bLoc, dim?.id);
            if (inProtected && (this.travelProgressTicks >= 30 || this.travelStuckTicks >= 30)) {
                if (this.navigateViaHouseDoor(dim, bLoc, { x: targetX, y: bLoc.y, z: targetZ }, true)) {
                    return true;
                }
            }

            // VERIFIKASI PIJAKAN Y0 -> Y1 (openSky atau headroom >= 2 blok yang terjangkau utuh):
            // Cek dulu apakah ada jalan/pijakan naik alami dalam radius 12 blok sebelum bridging/bobol blok!
            if (this.travelProgressTicks >= 50 || this.travelStuckTicks >= 50) {
                const stepExit = this.findElevatedOpenExit(dim, bLoc, targetX, targetZ, 12);
                if (stepExit) {
                    this.lastActionLabel = "step_up_exit(Y:" + Math.floor(stepExit.y) + ")";
                    try {
                        const nav = this.bot.navigateToLocation(stepExit, 1.0);
                        if (!nav?.isFullPath) this.bot.moveToLocation(stepExit, { speed: 1.0 });
                    } catch {}
                    this.travelStuckTicks = 0;
                    return true;
                }
            }

            // Jika JAUH (>12 blok) atau TIDAK ADA pijakan terbuka -> di LUAR Zona Aman lakukan bridging/pillar ke atas atau bobol gorong-gorong!
            if (!inProtected && this.travelProgressTicks >= 70) {
                this.travelProgressTicks = 0;
                this.travelStuckTicks = 0;
                const openSky = this.hasOpenSkyAbove(dim, fx, fy, fz, 96);
                if (openSky && this.hasScaffoldBlock(true) && this.hasExitRimAbove(dim, fx, fy, fz, 10)) {
                    if (this.tryPillarUp(dim, false)) {
                        this.escapePillarCount += 1;
                        this.lastActionLabel = "bridge_up(" + this.escapePillarCount + ")";
                        return true;
                    }
                } else if (openSky && !this.hasScaffoldBlock(true)) {
                    const nearDirt = this.findNearbySurfaceDirt(dim, fx, fy, fz);
                    if (nearDirt && !this.isPosProtected(nearDirt, dim?.id)) {
                        try {
                            const dBlk = dim.getBlock(nearDirt);
                            if (dBlk && this.isBreakableEscapeBlock(dim, nearDirt, dBlk)) {
                                this.lastActionLabel = "gather_bridge_dirt";
                                return this.startEscapeBreak(dim, nearDirt, dBlk, null);
                            }
                        } catch {}
                    }
                }
                if (this.tryBreakPathWallToward(dim, bLoc, targetX, targetZ)) {
                    return true;
                }
                if (!openSky) {
                    if (this.digStaircaseUp(dim, bLoc, targetX, targetZ)) return true;
                }
            }

            try { this.bot.jump(); } catch {}
            this.lastWorkNavTick = 0;
            this.travelStuckTicks = 0;
        }

        if (Main.currentTick - this.lastWorkNavTick < 30) return true;
        this.lastWorkNavTick = Main.currentTick;

        // Coba lurus dulu (0 rad), baru sedikit belok ±25°, ±55°, ±85° (TIDAK pernah putar balik!)
        const offsets = stuck ? [0.95, -0.95, 1.4, -1.4, 0.45, -0.45] : [0, 0.42, -0.42, 0.9, -0.9, 1.35, -1.35];
        for (const off of offsets) {
            const ang = baseAngle + off;
            for (const step of [10, 6]) {
                const wx = bLoc.x + Math.cos(ang) * step;
                const wz = bLoc.z + Math.sin(ang) * step;
                if (this.navigateSmart(dim, wx, wz, bLoc.y, 1.0, true)) {
                    return true;
                }
            }
        }
        // Fallback: maju lurus fisik 5 blok sambil lompat
        try {
            this.bot.moveToLocation(
                { x: bLoc.x + ux * 5, y: bLoc.y, z: bLoc.z + uz * 5 },
                { speed: 1.0 }
            );
            this.bot.jump();
        } catch {}
        return false;
    },

    // SCAN PIJAKAN Y0 -> Y1 (Verifikasi pijakan padat dengan atap openSky ATAU ruang kepala >= 2 blok yang terjangkau utuh!):
    // Dipakai saat stuck di gorong-gorong / cekungan: jika ada pijakan Y1 dekat (<=12 blok) -> lewat situ; jika jauh/tidak ada -> fallback bridging/gali naik!
    findElevatedOpenExit(dim, bLoc, targetX = null, targetZ = null, maxRadius = 12) {
        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);

        // Gunakan cache sementara (3 detik) jika titik pijakan masih valid & belum sampai
        if (this.stepUpExitSpot && (Main.currentTick - this.stepUpExitTick < 60)) {
            const dCur = Math.hypot(bLoc.x - this.stepUpExitSpot.x, bLoc.z - this.stepUpExitSpot.z);
            if (dCur > 1.5 && dCur <= maxRadius + 2) {
                return this.stepUpExitSpot;
            }
            this.stepUpExitSpot = null;
        }

        const curOpenSky = this.hasOpenSkyAbove(dim, fx, fy, fz, 48);
        const curTargetD = (targetX !== null && targetZ !== null) ? Math.hypot(bLoc.x - targetX, bLoc.z - targetZ) : null;
        let best = null;
        let bestScore = Infinity;
        let navChecks = 0;

        for (let r = 2; r <= maxRadius; r += 2) {
            for (let dx = -r; dx <= r; dx += 2) {
                for (let dz = -r; dz <= r; dz += 2) {
                    if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                    const gx = fx + dx;
                    const gz = fz + dz;
                    const gy = this.findGroundY(dim, gx, gz, fy + 2, false);
                    if (gy === null) continue;
                    // Jika sudah di langit terbuka (Y0 di cekungan/parit) -> WAJIB cari pijakan yang BENAR-BENAR LEBIH TINGGI (Y1 >= Y0 + 1)!
                    // Hanya jika sedang di bawah atap/gorong-gorong (!curOpenSky) boleh menerima Y1 === Y0 yang menembus langit terbuka (openSky)!
                    if (curOpenSky ? (gy < fy + 1 || gy > fy + 4) : (gy < fy || gy > fy + 4)) continue;
                    // Cek ruang kepala >= 2 blok bebas (gy dan gy+1 passable)
                    try {
                        const b0 = dim.getBlock({ x: gx, y: gy, z: gz });
                        const b1 = dim.getBlock({ x: gx, y: gy + 1, z: gz });
                        if ((b0 && !this.isPassableBlock(b0)) || (b1 && !this.isPassableBlock(b1))) continue;
                        const b2 = dim.getBlock({ x: gx, y: gy + 2, z: gz });
                        const hasHeadroom3 = !b2 || this.isPassableBlock(b2);
                        const isOpenSky = this.hasOpenSkyAbove(dim, gx, gy, gz, 48);

                        if (!isOpenSky && !hasHeadroom3) continue;
                        if (!curOpenSky && !isOpenSky && gy <= fy) continue;

                        if (navChecks >= 14) continue;
                        navChecks++;
                        const spot = { x: gx + 0.5, y: gy, z: gz + 0.5 };
                        const nav = this.bot.navigateToLocation(spot, 1.0);
                        if (!nav?.isFullPath) continue;

                        const horiz = Math.hypot(dx, dz);
                        const dTarget = (targetX !== null && targetZ !== null) ? Math.hypot(gx + 0.5 - targetX, gz + 0.5 - targetZ) : null;
                        const openBonus = isOpenSky ? -28 : (hasHeadroom3 ? -6 : 0);
                        const elevBonus = -(gy - fy) * 4.5;
                        const goalBias = (curTargetD !== null && dTarget !== null) ? (dTarget - curTargetD) * 0.9 : 0;
                        const score = horiz + openBonus + elevBonus + goalBias;
                        if (score < bestScore) {
                            bestScore = score;
                            best = spot;
                        }
                    } catch {}
                }
            }
            if (best && bestScore < -15) break;
        }

        if (best) {
            this.stepUpExitSpot = best;
            this.stepUpExitTick = Main.currentTick;
        }
        return best;
    },

    // Bobol penghalang gorong-gorong / tembok bukit 2-blok ke arah tujuan (HANYA di luar Zona Aman & bukan kontainer/bedrock!)
    tryBreakPathWallToward(dim, bLoc, targetX, targetZ) {
        if (this.noBreakMode || this.isPosProtected(bLoc, dim?.id)) return false;
        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        const dxRaw = targetX - bLoc.x;
        const dzRaw = targetZ - bLoc.z;
        const primary = Math.abs(dxRaw) >= Math.abs(dzRaw)
            ? [dxRaw >= 0 ? 1 : -1, 0]
            : [0, dzRaw >= 0 ? 1 : -1];
        const secondary = Math.abs(dxRaw) >= Math.abs(dzRaw)
            ? [0, dzRaw >= 0 ? 1 : -1]
            : [dxRaw >= 0 ? 1 : -1, 0];
        const dirs = [primary, secondary, [-secondary[0], -secondary[1]]];

        for (const [dx, dz] of dirs) {
            if (dx === 0 && dz === 0) continue;
            // Cek jarak 1 blok di depan (kepala, kaki, lalu atap langkah naik y+2 jika dinding 1 blok)
            for (const dy of [1, 0, 2]) {
                const pos = { x: fx + dx, y: fy + dy, z: fz + dz };
                try {
                    const blk = dim.getBlock(pos);
                    if (blk && !this.isPassableBlock(blk) && this.isBreakableEscapeBlock(dim, pos, blk)) {
                        // Untuk dy===2 hanya pecahkan jika kepala & kaki di depan tertutup atau sempit (gorong-gorong pendek)
                        if (dy === 2) {
                            const b1 = dim.getBlock({ x: fx + dx, y: fy + 1, z: fz + dz });
                            const b0 = dim.getBlock({ x: fx + dx, y: fy, z: fz + dz });
                            if ((!b1 || this.isPassableBlock(b1)) && (!b0 || this.isPassableBlock(b0))) continue;
                        }
                        return this.startEscapeBreak(dim, pos, blk, [dx, dz]);
                    }
                } catch {}
            }
        }
        // Cek juga langit-langit tepat di atas kepala (fy+2) jika terjepit gorong-gorong 2 blok yang mau lompat naik!
        try {
            const ceilPos = { x: fx, y: fy + 2, z: fz };
            const bCeil = dim.getBlock(ceilPos);
            if (bCeil && !this.isPassableBlock(bCeil) && this.isBreakableEscapeBlock(dim, ceilPos, bCeil)) {
                return this.startEscapeBreak(dim, ceilPos, bCeil, primary);
            }
        } catch {}
        return false;
    },

    // Find a safe solid standing spot (supports both (dim, {x,y,z}, radius, ...) and (dim, cx, cy, cz, radius, ...)).
    findSafeStandingSpotNear(dim, cx, cy, cz, maxRadius = 10, requireOpenSky = false, avoidProtected = false) {
        if (cx && typeof cx === "object" && typeof cx.x === "number") {
            const pt = cx;
            const rArg = typeof cy === "number" ? cy : 10;
            const skyArg = typeof cz === "boolean" ? cz : false;
            const protArg = typeof maxRadius === "boolean" ? maxRadius : false;
            cx = pt.x;
            cy = pt.y;
            cz = pt.z;
            maxRadius = rArg;
            requireOpenSky = skyArg;
            avoidProtected = protArg;
        }
        const ix = Math.floor(cx), iy = Math.floor(cy), iz = Math.floor(cz);
        if (!Number.isFinite(ix) || !Number.isFinite(iy) || !Number.isFinite(iz)) return null;
        for (let r = 0; r <= maxRadius; r++) {
            for (let dx = -r; dx <= r; dx++) {
                for (let dz = -r; dz <= r; dz++) {
                    if (r > 0 && Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                    const gx = ix + dx, gz = iz + dz;
                    if (avoidProtected && this.isPosProtected({ x: gx, y: iy, z: gz }, dim?.id)) continue;
                    const gy = this.findGroundY(dim, gx, gz, iy, false, false);
                    if (gy === null || gy < -56 || gy > 310) continue;
                    if (requireOpenSky && !this.hasOpenSkyAbove(dim, gx, gy, gz, 48)) continue;
                    try {
                        const bBelow = dim.getBlock({ x: gx, y: gy - 1, z: gz });
                        const bFeet = dim.getBlock({ x: gx, y: gy, z: gz });
                        const bHead = dim.getBlock({ x: gx, y: gy + 1, z: gz });
                        if (!this.isSolidGround(bBelow)) continue;
                        if (this.isWaterBlock(bFeet) || this.isWaterBlock(bHead)) continue;
                        if ((bFeet && !this.isPassableBlock(bFeet)) || (bHead && !this.isPassableBlock(bHead))) continue;
                        return { x: gx + 0.5, y: gy + 0.05, z: gz + 0.5 };
                    } catch {}
                }
            }
        }
        return null;
    },

    // GLOBAL ANTI-LOOP FAILSAFE (2 Tahap: 45d Soft-Refresh + Breadcrumb -> 90d Hard Safe-TP + Circuit Breaker!)
    runGlobalAntiLoopFailsafe(dim, bLoc) {
        if (!this.isOnline()) return false;
        if (!this.isLocationLoaded(dim, bLoc)) return false;
        if (this.mode === "afk" || this.mode === "guard_base") {
            this.antiLoopTicks = 0;
            this.antiLoopSoftDone = false;
            return false;
        }
        if ((this.mode === "follow" || this.mode === "bodyguard") && this.targetPlayer?.isValid && dist3(bLoc, this.targetPlayer.location) <= 6.5) {
            this.antiLoopTicks = 0;
            this.antiLoopSoftDone = false;
            return false;
        }

        // Hitung signature isi tas ringan: jika tas aktif berubah (sedang menambang/menebang/craft/setor nyata) -> reset timer loop!
        let invTotal = 0;
        let usedSlots = 0;
        try {
            const c = this.bot.getComponent("minecraft:inventory")?.container;
            if (c) {
                for (let i = 0; i < c.size; i++) {
                    const it = c.getItem(i);
                    if (it) { usedSlots++; invTotal += it.amount; }
                }
            }
        } catch {}
        const movedFar = !this.antiLoopAnchor || dist3(bLoc, this.antiLoopAnchor) >= 10.0;
        const prevTotal = Number(this.antiLoopLastInvHash) || 0;
        const isTransitMode = this.mode === "milestone_return" || this.mode === "go_home" || this.mode === "haul_return" || this.mode === "store_chest";
        // Hanya reset timer jika benar-benar berpindah >= 10 blok, ATAU sedang kerja & panen naik >= 8 item nyata (bukan sekadar makan 1 gapple/ambil 1 rotten flesh!)
        const realProgress = !isTransitMode && Math.abs(invTotal - prevTotal) >= 8;
        if (movedFar || realProgress) {
            this.antiLoopAnchor = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.antiLoopTicks = 0;
            this.antiLoopSoftDone = false;
            this.antiLoopLastInvHash = String(invTotal);
            return false;
        }

        // Selama masih sibuk bertempur (HP aman & sedang mukul), perlambat hitungan sedikit tapi tetap tangkap jika macet total >90d
        this.antiLoopTicks += this.clearingThreatsActive ? 5 : 10;

        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        const prevAct = this.lastActionLabel || this.mode;

        // TAHAP 1 (45 detik di area radius 5.5 blok yang sama): Soft-Refresh semua cache navigasi dulu secara natural!
        if (this.antiLoopTicks >= 900 && !this.antiLoopSoftDone) {
            this.antiLoopSoftDone = true;
            this.doorWaypoint = null;
            this.dryMineTarget = null;
            this.stepUpExitSpot = null;
            this.waterEscapeTarget = null;
            this.climbingWaterfallTarget = null;
            this.waterfallCooldownUntilTick = Main.currentTick + 160;
            this.footholdBreakLoc = null;
            this.ascentHeading = -1;
            this.travelStuckTicks = 0;
            this.travelProgressTicks = 0;
            this.chestStuckTicks = 0;
            this.navTargetKey = null;
            this.roamAngle += Math.PI * 0.75;
            try { this.bot.stopMoving(); } catch {}
            try { this.bot.stopBreakingBlock(); } catch {}
            this.breakingLoc = null;
            this.breakingTypeId = null;
            this.astarCache = null;
            if (typeof this.tryBacktrackBreadcrumb === "function") {
                this.tryBacktrackBreadcrumb(dim, bLoc, this.mode === "surface" || this.mode === "go_home");
            }
            console.warn("[AntiLoop] SOFT-REFRESH at X:" + fx + " Y:" + fy + " Z:" + fz + " mode=" + this.mode + " act=" + prevAct + " (45s same 5m area)");
            this.recordEvent("anti-loop soft-refresh (" + prevAct + ")");
            return false;
        }

        // TAHAP 2 (90 detik masih di area yang sama -> bukti keras looping!): Safe-TP + Refresh State + Log Lengkap!
        if (this.antiLoopTicks >= 1800 && (Main.currentTick - this.antiLoopLastTpTick >= 1200)) {
            const pathSnap = this.pathHistory.slice(-6).join(" | ");
            const prevMode = this.mode;

            // Reset semua state navigasi & galian lama
            this.doorWaypoint = null;
            this.dryMineTarget = null;
            this.stepUpExitSpot = null;
            this.waterEscapeTarget = null;
            this.climbingWaterfallTarget = null;
            this.waterfallCooldownUntilTick = Main.currentTick + 160;
            this.footholdBreakLoc = null;
            this.ascentHeading = -1;
            this.travelStuckTicks = 0;
            this.travelProgressTicks = 0;
            this.chestStuckTicks = 0;
            this.trapStuckTicks = 0;
            this.areaStuckTicks = 0;
            this.pitStuckTicks = 0;
            this.escapePillarCount = 0;
            this.navTargetKey = null;
            this.breakingLoc = null;
            this.breakingTypeId = null;
            this.escapeBreakingLoc = null;
            this.escapeBreakingTypeId = null;
            try { this.bot.stopMoving(); } catch {}
            try { this.bot.stopBreakingBlock(); } catch {}

            const isHomebound = prevMode === "milestone_return" || prevMode === "go_home"
                || prevMode === "store_chest" || prevMode === "haul_return";
            const zone = this.getMilestoneTargetZone();
            let safeDest = null;
            let reasonTag = "refresh_outdoor";

            if (isHomebound) {
                // Sedang pulang/setor -> TP aman ke titik berdiri dekat chest/pusat Zona Aman tujuan (misal Rumah 2 / Base Rumah)!
                const targetRef = this.storeChestTarget
                    || this.milestoneLoop?.cachedChestPos
                    || (zone ? { x: Math.floor((zone.minX + zone.maxX) / 2), y: typeof zone.y === "number" ? zone.y : (this.homeLocation?.y ?? 64), z: Math.floor((zone.minZ + zone.maxZ) / 2) } : null)
                    || this.haulConfig?.dropoff
                    || this.homeLocation;
                if (targetRef) {
                    safeDest = this.findSafeStandingSpotNear(dim, targetRef.x, targetRef.y, targetRef.z, 8, false, false);
                    reasonTag = "home_base:" + (zone?.name || "Base");
                }
            }

            if (!safeDest) {
                // Sedang kerja luar (atau target rumah tak ketemu ubin aman) -> TP ke permukaan openSky aman di luar Zona Aman!
                const baseRef = zone
                    ? { x: zone.maxX + 12, y: Math.max(typeof zone.y === "number" ? zone.y : 64, 63), z: Math.floor((zone.minZ + zone.maxZ) / 2) }
                    : (this.homeLocation
                        ? { x: this.homeLocation.x + 18, y: Math.max(this.homeLocation.y, 63), z: this.homeLocation.z + 12 }
                        : { x: fx + Math.round(Math.cos(this.roamAngle) * 18), y: Math.max(fy, 64), z: fz + Math.round(Math.sin(this.roamAngle) * 18) });
                safeDest = this.findSafeStandingSpotNear(dim, baseRef.x, baseRef.y, baseRef.z, 14, true, true)
                    || this.findSafeStandingSpotNear(dim, fx + 14, Math.max(fy + 2, 64), fz + 14, 14, true, true)
                    || this.findSafeStandingSpotNear(dim, fx, Math.max(fy + 4, 66), fz, 12, false, false);
                reasonTag = "open_surface_refresh";
            }

            if (safeDest) {
                try {
                    if (typeof this.safeTeleport === "function") {
                        this.safeTeleport(dim, safeDest, { airborneCushion: true });
                    } else {
                        this.bot.teleport(safeDest, { dimension: dim });
                    }
                } catch {}
                if (ORE_TARGETS[prevMode] || prevMode === "find_item") {
                    this.recordSubsystemFailure?.("mining", "antiloop:" + prevMode);
                }
                this.astarCache = null;
                this.antiLoopAnchor = { x: safeDest.x, y: safeDest.y, z: safeDest.z };
                this.antiLoopTicks = 0;
                this.antiLoopSoftDone = false;
                this.antiLoopLastTpTick = Main.currentTick;
                this.deepMiningActive = false;
                this.surfaceShaftAnchor = null;
                this.pillarBlocks = [];

                const tx = Math.floor(safeDest.x), ty = Math.floor(safeDest.y), tz = Math.floor(safeDest.z);
                console.warn("[AntiLoop] HARD-TP unstuck from X:" + fx + " Y:" + fy + " Z:" + fz + " mode=" + prevMode + " act=" + prevAct + " -> TO X:" + tx + " Y:" + ty + " Z:" + tz + " (" + reasonTag + ") | PATH: " + pathSnap);
                this.notify("§d[Anti-Loop Failsafe] §5" + this.getBotName() + " §floop 90d di §eX:" + fx + " Y:" + fy + " Z:" + fz + " §7(" + prevMode + "/" + prevAct + ") → TP aman ke §aX:" + tx + " Y:" + ty + " Z:" + tz + " §7(" + reasonTag + ") & refresh!");
                this.recordEvent("anti-loop TP dari " + fx + "," + fy + "," + fz + " (" + prevAct + ")");

                if (!isHomebound) {
                    if (this.milestoneLoop?.active) {
                        this.milestoneLoop.phase = "work";
                        this.advanceMilestoneTask(false);
                    } else if (!this.playerCommandActive && !this.haulConfig) {
                        this.setMode("free", null, 0, "all", false, false);
                    }
                }
                return true;
            }
            // Jika gagal menemukan ubin TP aman -> reset timer 30 detik lalu coba lagi nanti
            this.antiLoopTicks = 1200;
        }
        return false;
    },

    canStepOutDir(dim, fx, fy, fz, dx, dz) {
        try {
            const f1 = dim.getBlock({ x: fx + dx, y: fy, z: fz + dz });
            const h1 = dim.getBlock({ x: fx + dx, y: fy + 1, z: fz + dz });
            if (this.isPassableBlock(f1) && this.isPassableBlock(h1)) return 0; // jalan datar
            const headUp = dim.getBlock({ x: fx, y: fy + 2, z: fz });
            const h2 = dim.getBlock({ x: fx + dx, y: fy + 2, z: fz + dz });
            if (this.isPassableBlock(headUp) && this.isPassableBlock(h1) && this.isPassableBlock(h2)) return 1; // bisa lompat naik 1 blok
        } catch {}
        return -1;
    },

    isBoxedIn(dim, fx, fy, fz) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [dx, dz] of dirs) {
            if (this.canStepOutDir(dim, fx, fy, fz, dx, dz) >= 0) return false;
        }
        return true;
    },

    hasTallWallAdjacent(dim, fx, fy, fz) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [dx, dz] of dirs) {
            try {
                const b0 = dim.getBlock({ x: fx + dx, y: fy, z: fz + dz });
                const b1 = dim.getBlock({ x: fx + dx, y: fy + 1, z: fz + dz });
                if (b0 && !this.isPassableBlock(b0) && b1 && !this.isPassableBlock(b1)) {
                    return true;
                }
            } catch {}
        }
        return false;
    },

    hasExitRimAbove(dim, fx, fy, fz, maxH = 5) {
        try {
            // Pastikan tidak mentok atap padat di atas kepala
            const headAbove = dim.getBlock({ x: fx, y: fy + 2, z: fz });
            if (headAbove && !headAbove.isAir && !this.isPassableBlock(headAbove) && !(headAbove.typeId || "").includes("leaves")) {
                return false;
            }
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            for (let up = 1; up <= maxH; up++) {
                // Pastikan lorong ke atas bebas (kecuali daun)
                const ceil = dim.getBlock({ x: fx, y: fy + 1 + up, z: fz });
                if (ceil && !ceil.isAir && !this.isPassableBlock(ceil) && !(ceil.typeId || "").includes("leaves")) {
                    return false;
                }
                for (const [dx, dz] of dirs) {
                    const step = this.canStepOutDir(dim, fx, fy + up, fz, dx, dz);
                    if (step >= 0) return true;
                    // Cek juga bibir tebing jarak 2 blok agar bisa bridging/pillar naik walau berdiri 2 blok dari dinding!
                    const fl2 = dim.getBlock({ x: fx + dx * 2, y: fy + up - 1, z: fz + dz * 2 });
                    const b20 = dim.getBlock({ x: fx + dx * 2, y: fy + up, z: fz + dz * 2 });
                    const b21 = dim.getBlock({ x: fx + dx * 2, y: fy + up + 1, z: fz + dz * 2 });
                    if (this.isSolidGround(fl2) && (!b20 || this.isPassableBlock(b20)) && (!b21 || this.isPassableBlock(b21))) {
                        return true;
                    }
                }
            }
        } catch {}
        return false;
    },

    findBestWallBreakDir(dim, fx, fy, fz) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        let bestDir = null;
        let bestScore = -Infinity;

        for (const [dx, dz] of dirs) {
            try {
                const bFeet = dim.getBlock({ x: fx + dx, y: fy, z: fz + dz });
                const bHead = dim.getBlock({ x: fx + dx, y: fy + 1, z: fz + dz });
                const feetNeed = bFeet && !this.isPassableBlock(bFeet);
                const headNeed = bHead && !this.isPassableBlock(bHead);
                if (!feetNeed && !headNeed) continue;
                if (feetNeed && !this.isBreakableEscapeBlock(dim, { x: fx + dx, y: fy, z: fz + dz }, bFeet)) continue;
                if (headNeed && !this.isBreakableEscapeBlock(dim, { x: fx + dx, y: fy + 1, z: fz + dz }, bHead)) continue;

                let score = 0;
                // Bonus besar jika di balik dinding 1-blok langsung ruang terbuka!
                const beyondF = dim.getBlock({ x: fx + dx * 2, y: fy, z: fz + dz * 2 });
                const beyondH = dim.getBlock({ x: fx + dx * 2, y: fy + 1, z: fz + dz * 2 });
                if (this.isPassableBlock(beyondF) && this.isPassableBlock(beyondH)) score += 30;
                // Lebih suka blok lunak (dirt/sand/gravel/leaves/wood) daripada batu
                if (bFeet && SOFT_OBSTACLES.has(bFeet.typeId)) score += 10;
                if (bHead && SOFT_OBSTACLES.has(bHead.typeId)) score += 10;
                if (!feetNeed || !headNeed) score += 8;
                // Bonus jika searah dengan player (mode follow)
                if (this.mode === "follow" && this.targetPlayer?.isValid) {
                    const pLoc = this.targetPlayer.location;
                    const dot = (pLoc.x - fx) * dx + (pLoc.z - fz) * dz;
                    if (dot > 0) score += 12;
                }
                if (score > bestScore) {
                    bestScore = score;
                    bestDir = [dx, dz];
                }
            } catch {}
        }
        return bestDir;
    },

    startEscapeBreak(dim, pos, blk, dir = null) {
        if (this.noBreakMode || this.isPosProtected(pos, dim?.id)) return false;
        try {
            this.bot.stopMoving();
            this.selectToolForBlock(blk.typeId);
            this.bot.lookAtBlock(pos);
            const started = this.bot.breakBlock(pos);
            if (started === false) {
                this.blacklistBlock(pos, 30);
                return false;
            }
            this.escapeBreakingLoc = { x: Math.floor(pos.x), y: Math.floor(pos.y), z: Math.floor(pos.z) };
            this.escapeBreakingTypeId = blk.typeId;
            this.escapeBreakingStartTick = Main.currentTick;
            this.escapeDir = dir;
            this.lastActionLabel = "escape_break:" + blk.typeId.replace("minecraft:", "");
            return true;
        } catch (err) {
            console.warn("[RealBotManager] escapeBreak warn:", err?.message || err);
            this.blacklistBlock(pos, 30);
            return false;
        }
    },

    tryEscapeTrap(dim, bLoc) {
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };

        // 1. Jika sedang menghancurkan dinding penghalang untuk keluar -> tunggu sampai benar-benar pecah!
        if (this.escapeBreakingLoc) {
            try {
                const cur = dim.getBlock(this.escapeBreakingLoc);
                const center = { x: this.escapeBreakingLoc.x + 0.5, y: this.escapeBreakingLoc.y + 0.5, z: this.escapeBreakingLoc.z + 0.5 };
                const elapsed = Main.currentTick - this.escapeBreakingStartTick;
                const stillSame = cur && !cur.isAir && cur.typeId === this.escapeBreakingTypeId;
                if (!stillSame) {
                    this.bot.stopBreakingBlock();
                    this.escapeBreakingLoc = null;
                    this.escapeBreakingTypeId = null;
                    // Cek apakah pintu keluar 2-blok di escapeDir sudah tembus, atau masih perlu hancurkan blok satunya!
                    if (this.escapeDir) {
                        const [dx, dz] = this.escapeDir;
                        const bHead = dim.getBlock({ x: fx + dx, y: fy + 1, z: fz + dz });
                        const bFeet = dim.getBlock({ x: fx + dx, y: fy, z: fz + dz });
                        if (bHead && !this.isPassableBlock(bHead) && this.isBreakableEscapeBlock(dim, { x: fx + dx, y: fy + 1, z: fz + dz }, bHead)) {
                            return this.startEscapeBreak(dim, { x: fx + dx, y: fy + 1, z: fz + dz }, bHead, this.escapeDir);
                        }
                        if (bFeet && !this.isPassableBlock(bFeet) && this.isBreakableEscapeBlock(dim, { x: fx + dx, y: fy, z: fz + dz }, bFeet)) {
                            return this.startEscapeBreak(dim, { x: fx + dx, y: fy, z: fz + dz }, bFeet, this.escapeDir);
                        }
                        // Jalan keluar 2-blok sudah terbuka -> langsung melangkah keluar!
                        this.bot.moveToLocation({ x: fx + dx * 2.2 + 0.5, y: fy, z: fz + dz * 2.2 + 0.5 }, { speed: 1.0 });
                        this.escapeDir = null;
                        this.trapStuckTicks = 0;
                        this.boxedTicks = 0;
                        return true;
                    }
                } else if (elapsed > 200 || dist3(eyeLoc, center) > 4.8) {
                    this.bot.stopBreakingBlock();
                    this.blacklistBlock(this.escapeBreakingLoc, 35);
                    this.escapeBreakingLoc = null;
                    this.escapeBreakingTypeId = null;
                } else {
                    this.lastActionLabel = "escape_break:" + cur.typeId.replace("minecraft:", "");
                    this.bot.lookAtBlock(this.escapeBreakingLoc);
                    return true;
                }
            } catch {
                this.escapeBreakingLoc = null;
                this.escapeBreakingTypeId = null;
            }
        }

        if (this.mode === "afk") {
            this.trapStuckTicks = 0;
            this.boxedTicks = 0;
            return false;
        }
        // Di dalam Zona Aman Rumah / Mode Anti-Hancur: BUKA PINTU jika ada pintu tertutup, JANGAN PERNAH bobol dinding atau pillar!
        // TAPI jika benar-benar terjepit di celah/lubang/sudut sempit Zona Aman (misal habis Riptide atau mode surface) -> keluar bersih tanpa merusak 1 blok pun!
        if (this.noBreakMode || this.isPosProtected(bLoc, dim?.id)) {
            if (this.tryOpenNearbyDoor(dim, fx, fy, fz)) {
                this.safeZoneTrapTicks = 0;
                return true;
            }
            const boxedSafe = this.isBoxedIn(dim, fx, fy, fz);
            const underRoofInSafe = !this.hasOpenSkyAbove(dim, fx, fy + 1, fz, 24);
            const movedSafe = !this.safeZoneTrapAnchor || dist3(bLoc, this.safeZoneTrapAnchor) >= 2.8;
            if (movedSafe) {
                this.safeZoneTrapAnchor = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
                this.safeZoneTrapTicks = 0;
            } else if (boxedSafe || underRoofInSafe || this.mode === "surface" || this.mode === "go_home" || this.mode === "goto" || this.mode === "milestone_return") {
                this.safeZoneTrapTicks = (this.safeZoneTrapTicks || 0) + 10;
            }
            // Escape caves or tight corners underneath a Safe Zone without breaking any protected block.
            if ((this.safeZoneTrapTicks || 0) >= 80 && (boxedSafe || this.mode === "surface" || underRoofInSafe)) {
                this.safeZoneTrapTicks = 0;
                this.safeZoneTrapAnchor = null;
                const nearDoor = this.findBestHouseDoor(dim, bLoc, this.homeLocation || bLoc, bLoc, "exit")
                    || this.findBestHouseDoor(dim, bLoc, this.homeLocation || bLoc, this.homeLocation || bLoc, "auto");
                const surfY = this.getGroundYAt ? this.getGroundYAt(dim, bLoc.x, bLoc.z, Math.max(bLoc.y + 8, 64)) : Math.max(bLoc.y + 8, 64);
                const destSafe = (underRoofInSafe && this.findSafeStandingSpotNear(dim, bLoc.x, surfY, bLoc.z, 10, true, false))
                    || (nearDoor && this.findSafeStandingSpotNear(dim, nearDoor.throughSpot || nearDoor.approachSpot, 3))
                    || this.findSafeStandingSpotNear(dim, this.homeLocation || bLoc, 10)
                    || this.findSafeStandingSpotNear(dim, bLoc, 12);
                if (destSafe) {
                    try {
                        this.bot.stopMoving();
                        this.bot.teleport({ x: destSafe.x, y: destSafe.y + 0.1, z: destSafe.z }, { dimension: dim });
                        this.doorWaypoint = null;
                        this.lastActionLabel = "safezone_unstick";
                        this.notify("§b[Zona Aman] §5" + this.getBotName() + " §fkeluar dari gua/celah sempit Zona Aman (0 blok dirusak)!");
                        return true;
                    } catch {}
                }
            }
            this.trapStuckTicks = 0;
            this.boxedTicks = 0;
            this.areaStuckTicks = 0;
            return false;
        }
        this.safeZoneTrapTicks = 0;
        // Di luar zona pun, selalu coba buka pintu terdekat dulu bila di dalam ruangan berpintu!
        if (this.trapStuckTicks >= 20 || this.boxedTicks >= 10) {
            if (this.tryOpenNearbyDoor(dim, fx, fy, fz)) return true;
        }
        // Jangan salah sangka terowongan tangga/strip-mining (1x2/1x3), proses naik tangga, atau sedang berdiri di atas pillar tebang pohon sebagai perangkap!
        if (this.mode === "surface" || (this.pillarBlocks.length > 0 && this.trapStuckTicks < 140) || (this.ascentHeading >= 0 && this.trapStuckTicks < 140) || (this.deepMiningActive && this.trapStuckTicks < 180)) {
            this.boxedTicks = 0;
            this.areaStuckTicks = 0;
            return false;
        }
        if (this.mode === "follow" && this.targetPlayer?.isValid && dist3(bLoc, this.targetPlayer.location) <= 4.5) {
            this.trapStuckTicks = 0;
            this.boxedTicks = 0;
            return false;
        }

        const boxed = this.isBoxedIn(dim, fx, fy, fz);
        this.boxedTicks = boxed ? (this.boxedTicks + 10) : 0;

        // Jika sudah keluar dari kurungan setelah pillar up -> bantu melangkah mantap ke bibir tepi (anti terpeleset masuk lubang lagi!)
        if (!boxed && this.escapePillarCount > 0) {
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            for (const [dx, dz] of dirs) {
                const step = this.canStepOutDir(dim, fx, fy, fz, dx, dz);
                if (step >= 0) {
                    try {
                        const floorOut = dim.getBlock({ x: fx + dx, y: fy + step - 1, z: fz + dz });
                        if (this.isSolidGround(floorOut)) {
                            const outPos = { x: fx + dx + 0.5, y: fy + step + 0.05, z: fz + dz + 0.5 };
                            this.bot.stopMoving();
                            this.bot.teleport(outPos, { dimension: dim });
                        } else {
                            const outPos = { x: fx + dx * 1.4 + 0.5, y: fy + step, z: fz + dz * 1.4 + 0.5 };
                            this.bot.moveToLocation(outPos, { speed: 1.0 });
                            if (step === 1) {
                                this.bot.jump();
                                this.bot.applyKnockback({ x: dx * 0.25, z: dz * 0.25 }, 0.34);
                            }
                        }
                    } catch {}
                    this.escapePillarCount = 0;
                    this.trapStuckTicks = 0;
                    this.pitStuckTicks = 0;
                    this.lastActionLabel = "escape_step_out";
                    return true;
                }
            }
            this.escapePillarCount = 0;
        }

        if (!this.trapStuckPos || dist3(bLoc, this.trapStuckPos) >= 1.2 || this.breakingLoc) {
            this.trapStuckPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.trapStuckTicks = 0;
        } else {
            this.trapStuckTicks += 10;
        }

        // Deteksi juga jika bolak-balik di dalam kotak tertutup 2x2 / 3x3 / 4x4 (tidak keluar dari radius 4.5 blok selama 5 detik!)
        if (!this.areaAnchorPos || dist3(bLoc, this.areaAnchorPos) >= 4.5 || this.breakingLoc) {
            this.areaAnchorPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.areaStuckTicks = 0;
        } else {
            this.areaStuckTicks += 10;
        }

        // Deteksi looping di dalam cekungan / lubang besar (bolak-balik naik-turun di area radius 7.5 blok selama >= 11 detik tanpa kerja nyata!)
        if (!this.pitAnchorPos || dist3(bLoc, this.pitAnchorPos) >= 7.5 || this.breakingLoc) {
            this.pitAnchorPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.pitStuckTicks = 0;
        } else {
            this.pitStuckTicks += 10;
        }

        // Aktif jika terkurung 4 sisi (>= 1 detik), stuck di titik sama (>= 3 detik), mondar-mandir kotak kecil (>= 5 detik), ATAU looping dalam lubang cekungan (>= 11 detik)!
        const trapped = this.boxedTicks >= 20 || this.trapStuckTicks >= 60 || this.areaStuckTicks >= 100 || this.pitStuckTicks >= 220;
        if (!trapped) {
            return false;
        }

        if (this.breakingLoc) {
            try { this.bot.stopBreakingBlock(); } catch {}
            this.breakingLoc = null;
            this.breakingTypeId = null;
        }

        // OPSI 00 (VERIFIKASI PIJAKAN Y0 -> Y1): Cari dulu pijakan terbuka yang LEBIH TINGGI (Y1 > Y0) / openSky dalam 12 blok;
        // Jika sudah stuck >= 7 detik (areaStuckTicks >= 140), langsung lanjut ke Opsi 1 (BRIDGING/PILLAR KE ATAS)!
        if (!boxed && this.areaStuckTicks < 140 && this.trapStuckTicks < 80) {
            const natExit = this.findElevatedOpenExit(dim, bLoc, null, null, 12);
            if (natExit) {
                this.lastActionLabel = "escape_step_exit(Y:" + Math.floor(natExit.y) + ")";
                try {
                    const nav = this.bot.navigateToLocation(natExit, 1.0);
                    if (!nav?.isFullPath) this.bot.moveToLocation(natExit, { speed: 1.0 });
                } catch {}
                return true;
            }
        }

        // Surface tasks stuck under a cave roof: dig a staircase straight up to open sky instead of roaming underground.
        const surfaceTaskModes = new Set(["logging", "hunt", "free", "haul_return", "haul_goback", "milestone_return", "store_chest", "go_home", "goto", "guard_base", "find_structure", "farm", "follow"]);
        const openSkyHere = this.hasOpenSkyAbove(dim, fx, fy, fz, 96);
        if (surfaceTaskModes.has(this.mode) && !openSkyHere) {
            let tx = null, tz = null, ty = null;
            if (this.mode === "milestone_return" && this.milestoneLoop?.active) {
                const z = this.getMilestoneTargetZone();
                const cp = this.milestoneLoop.cachedChestPos;
                if (cp) { tx = cp.x; tz = cp.z; ty = Math.max(cp.y, fy + 4); }
                else if (z) { tx = Math.floor((z.minX + z.maxX) / 2); tz = Math.floor((z.minZ + z.maxZ) / 2); ty = Math.max(typeof z.y === "number" ? z.y : fy + 4, fy + 4); }
            } else if (this.mode === "haul_return" && this.haulConfig?.dropoff) {
                tx = this.haulConfig.dropoff.x; tz = this.haulConfig.dropoff.z; ty = this.haulConfig.dropoff.y;
            } else if (this.mode === "haul_goback" && this.haulConfig?.mineSpot) {
                tx = this.haulConfig.mineSpot.x; tz = this.haulConfig.mineSpot.z; ty = this.haulConfig.mineSpot.y;
            } else if (this.mode === "store_chest" && this.storeChestTarget) {
                tx = this.storeChestTarget.x; tz = this.storeChestTarget.z; ty = this.storeChestTarget.y;
            } else if (this.mode === "go_home" && this.homeLocation) {
                tx = this.homeLocation.x; tz = this.homeLocation.z; ty = this.homeLocation.y;
            } else if (this.haulConfig?.dropoff) {
                tx = this.haulConfig.dropoff.x; tz = this.haulConfig.dropoff.z; ty = this.haulConfig.dropoff.y;
            } else if (this.homeLocation) {
                tx = this.homeLocation.x; tz = this.homeLocation.z; ty = this.homeLocation.y;
            }
            if (this.digStaircaseUp(dim, bLoc, tx, tz, ty)) {
                this.trapStuckTicks = 0;
                this.areaStuckTicks = 0;
                return true;
            }
        }

        // OPSI 0B (AIR TERJUN / WATERFALL ELEVATOR): Hanya jika puncaknya terbuka & ada batas waktu percobaan (anti loop enter_waterfall di gua!)
        if (Main.currentTick >= this.waterfallCooldownUntilTick) {
            const nearbyWf = this.findUpwardWaterColumn(dim, fx, fy, fz, 6);
            if (nearbyWf && nearbyWf.topY >= fy + 2) {
                let topExitClear = false;
                try {
                    const topBlk = dim.getBlock({ x: Math.floor(nearbyWf.x), y: nearbyWf.topY + 1, z: Math.floor(nearbyWf.z) });
                    topExitClear = (!topBlk || topBlk.isAir || this.isPassableBlock(topBlk))
                        && (this.hasOpenSkyAbove(dim, Math.floor(nearbyWf.x), nearbyWf.topY, Math.floor(nearbyWf.z), 96) || nearbyWf.topY >= fy + 5);
                } catch {}
                if (topExitClear && this.waterfallTryTicks < 40) {
                    this.waterfallTryTicks += 10;
                    try {
                        this.bot.moveToLocation({ x: nearbyWf.x, y: fy, z: nearbyWf.z }, { speed: 1.0 });
                        this.lastActionLabel = "enter_waterfall(Y:" + fy + "->Y:" + nearbyWf.topY + ")";
                        return true;
                    } catch {}
                } else if (this.waterfallTryTicks >= 40) {
                    this.waterfallTryTicks = 0;
                    this.waterfallCooldownUntilTick = Main.currentTick + 200;
                }
            }
        }

        const nearWall = boxed || this.hasTallWallAdjacent(dim, fx, fy, fz);

        // Cek apakah BENAR-BENAR terkurung di dalam kotak tertutup 4 sisi (radius <= 7), BUKAN di luar ruangan terbuka!
        const isSmallEnclosedRoom = () => {
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            for (const [dx, dz] of dirs) {
                let hitWall = false;
                for (let step = 1; step <= 7; step++) {
                    try {
                        const b0 = dim.getBlock({ x: fx + dx * step, y: fy, z: fz + dz * step });
                        const b1 = dim.getBlock({ x: fx + dx * step, y: fy + 1, z: fz + dz * step });
                        const solid0 = b0 && !this.isPassableBlock(b0) && !(b0.typeId || "").includes("leaves");
                        const solid1 = b1 && !this.isPassableBlock(b1) && !(b1.typeId || "").includes("leaves");
                        if (solid0 && solid1) { hitWall = true; break; }
                    } catch {}
                }
                if (!hitWall) return false;
            }
            return true;
        };

        // Jika di tengah kotak 2x2..7x7 yang benar-benar tertutup 4 sisi -> jalan menempel ke dinding terdekat (maks 4 detik)!
        // Jika beratap/di dalam gorong-gorong (!openSkyHere) -> JANGAN menyerah, langsung lanjut gali tangga naik / bobol dinding keluar!
        if (!nearWall && this.areaStuckTicks >= 100) {
            if (!openSkyHere) {
                if (this.digStaircaseUp(dim, bLoc)) {
                    this.areaStuckTicks = 0;
                    this.trapStuckTicks = 0;
                    return true;
                }
            } else if (!isSmallEnclosedRoom() || this.areaStuckTicks >= 180) {
                this.areaStuckTicks = 0;
                this.trapStuckTicks = 0;
                return false;
            }
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            for (const [dx, dz] of dirs) {
                for (let step = 1; step <= 7; step++) {
                    try {
                        const b0 = dim.getBlock({ x: fx + dx * step, y: fy, z: fz + dz * step });
                        const b1 = dim.getBlock({ x: fx + dx * step, y: fy + 1, z: fz + dz * step });
                        if (b0 && !this.isPassableBlock(b0) && b1 && !this.isPassableBlock(b1)) {
                            const dest = { x: fx + dx * Math.max(0.5, step - 0.8) + 0.5, y: fy, z: fz + dz * Math.max(0.5, step - 0.8) + 0.5 };
                            const nav = this.bot.navigateToLocation(dest, 1.0);
                            if (!nav?.isFullPath) this.bot.moveToLocation(dest, { speed: 1.0 });
                            this.lastActionLabel = "escape_to_wall";
                            return true;
                        }
                    } catch {}
                }
            }
        }

        // OPSI 1 (PRIORITAS jika terkurung/mepet dinding atau stuck di lubang 1-12 blok tanpa atap & punya blok di tas): BRIDGING / PILLAR KE ATAS!
        if ((nearWall || this.trapStuckTicks >= 60 || this.areaStuckTicks >= 120 || this.pitStuckTicks >= 180) && this.escapePillarCount < 12 && this.hasScaffoldBlock(true) && this.hasExitRimAbove(dim, fx, fy, fz, 12)) {
            if (this.tryPillarUp(dim, false)) {
                this.escapePillarCount += 1;
                this.areaStuckTicks = 0;
                this.pitStuckTicks = 0;
                this.lastActionLabel = "escape_pillar(" + this.escapePillarCount + ")";
                return true;
            }
        }

        // OPSI 2 (Tidak punya blok, atau kotak beratap, atau terhalang dinding): HANCURKAN DINDING 2-BLOK UNTUK KELUAR!
        const breakDir = this.findBestWallBreakDir(dim, fx, fy, fz);
        if (breakDir) {
            const [dx, dz] = breakDir;
            const headPos = { x: fx + dx, y: fy + 1, z: fz + dz };
            const feetPos = { x: fx + dx, y: fy, z: fz + dz };
            try {
                const bHead = dim.getBlock(headPos);
                if (bHead && !this.isPassableBlock(bHead) && this.isBreakableEscapeBlock(dim, headPos, bHead)) {
                    this.areaStuckTicks = 0;
                    return this.startEscapeBreak(dim, headPos, bHead, breakDir);
                }
                const bFeet = dim.getBlock(feetPos);
                if (bFeet && !this.isPassableBlock(bFeet) && this.isBreakableEscapeBlock(dim, feetPos, bFeet)) {
                    this.areaStuckTicks = 0;
                    return this.startEscapeBreak(dim, feetPos, bFeet, breakDir);
                }
            } catch {}
        }

        // OPSI 3 (Dinding tak bisa dihancurkan tapi atap bisa dihancurkan -> jebol atap!)
        if (boxed) {
            const ceilPos = { x: fx, y: fy + 2, z: fz };
            try {
                const bCeil = dim.getBlock(ceilPos);
                if (bCeil && !this.isPassableBlock(bCeil) && this.isBreakableEscapeBlock(dim, ceilPos, bCeil)) {
                    this.areaStuckTicks = 0;
                    return this.startEscapeBreak(dim, ceilPos, bCeil, null);
                }
            } catch {}
        }

        return false;
    },

    // WORK-SITE CHECKPOINT: setelah monster bersih (kondusif), balik dulu ke titik galian/kerja semula agar tidak menggali lubang baru!
    tryReturnToWorkAnchor(dim, bLoc) {
        const a = this.savedWorkAnchor;
        if (!a) return false;
        if (a.mode !== this.mode) {
            this.savedWorkAnchor = null;
            this.returnWorkTicks = 0;
            return false;
        }
        const d = dist3(bLoc, a);
        // Sudah kembali ke titik galian semula!
        if (d <= 2.6) {
            this.mineHeading = a.mineHeading;
            if (typeof a.ascentHeading === "number" && a.ascentHeading >= 0) this.ascentHeading = a.ascentHeading;
            if (a.surfaceShaftAnchor) this.surfaceShaftAnchor = { ...a.surfaceShaftAnchor };
            const resumeBlkPos = a.targetBlock;
            this.savedWorkAnchor = null;
            this.returnWorkTicks = 0;
            if (Main.currentTick - this.lastReturnAnnounceTick >= 200) {
                this.lastReturnAnnounceTick = Main.currentTick;
                this.notify("§a[Lanjut Galian] §5" + this.getBotName() + " §fkembali ke titik galian semula (§eX:" + Math.floor(a.x) + " Y:" + a.y + " Z:" + Math.floor(a.z) + "§f)!");
            }
            if (resumeBlkPos) {
                try {
                    const blk = dim.getBlock(resumeBlkPos);
                    if (blk && !blk.isAir && !this.isPassableBlock(blk) && !this.hasAdjacentHazard(dim, resumeBlkPos)) {
                        this.startBreakingBlock(dim, resumeBlkPos, blk);
                    }
                } catch {}
            }
            return false;
        }

        // Batas aman anti-stuck: jika terlalu jauh (>34m), kadaluwarsa >75 detik, atau gagal balik 13 detik -> lepas checkpoint
        this.returnWorkTicks += 10;
        if (d > 34 || this.returnWorkTicks >= 260 || (Main.currentTick - a.savedTick > 1500)) {
            this.savedWorkAnchor = null;
            this.returnWorkTicks = 0;
            return false;
        }

        this.lastActionLabel = "return_work_spot(" + Math.round(d) + "m)";
        this.idleTicks = 0;
        if (Main.currentTick - this.lastReturnWorkNavTick >= 16) {
            this.lastReturnWorkNavTick = Main.currentTick;
            try {
                const dest = { x: a.x, y: a.y, z: a.z };
                const nav = this.bot.navigateToLocation(dest, 1.0);
                if (!nav?.isFullPath) {
                    if (!this.navigateSmart(dim, a.x, a.z, a.y, 1.0, false)) {
                        this.bot.moveToLocation(dest, { speed: 1.0 });
                        if (a.y > bLoc.y + 0.3) this.bot.jump();
                    }
                }
            } catch {}
        }
        return true;
    },

    // REFLEKS ANTI-TERJEPIT / ANTI-SUFFOCATE INSTAN: cek tepat di koordinat MATA (bLoc.y + 1.55) & kepala (fy+1) agar tidak terjepit walau mengambang di air!
    tryAntiSuffocate(dim, bLoc) {
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);
        const eyeY = Math.floor(bLoc.y + 1.55);
        try {
            const headPos = { x: fx, y: fy + 1, z: fz };
            const eyePos = { x: fx, y: eyeY, z: fz };
            const feetPos = { x: fx, y: fy, z: fz };
            const headBlk = dim.getBlock(headPos);
            const eyeBlk = eyeY !== fy + 1 ? dim.getBlock(eyePos) : null;
            const feetBlk = dim.getBlock(feetPos);
            // Blok parsial/transparan (kasur, slab, tangga, pintu, trapdoor, chest, karpet, jalan tanah, dll.) TIDAK membuat player sesak napas!
            const nonSuffocatingPartial = [
                "bed", "_slab", "_stairs", "_door", "trapdoor", "fence_gate", "fence", "wall",
                "chest", "barrel", "pressure_plate", "button", "sign", "ladder", "lantern",
                "chain", "bars", "pane", "carpet", "snow", "farmland", "grass_path", "dirt_path",
                "soul_sand", "mud", "enchanting", "stonecutter", "lectern", "composter", "cauldron",
                "campfire", "brewing", "flower_pot", "candle", "bell", "cake", "banner", "skull",
                "head", "rod", "rail", "repeater", "comparator", "lever", "tripwire", "scaffolding",
                "bamboo", "leaves", "glass", "ice", "slime", "honey", "hopper", "anvil", "grindstone"
            ];
            const isSolidTrap = (b) => {
                if (!b || b.isAir || this.isPassableBlock(b) || this.isWaterBlock(b)) return false;
                const id = (b.typeId || "").toLowerCase();
                if (id.includes("lava")) return false;
                if (nonSuffocatingPartial.some((kw) => id.includes(kw))) return false;
                return true;
            };

            const headTrapped = isSolidTrap(headBlk);
            const eyeTrapped = isSolidTrap(eyeBlk);
            // Kaki hanya dianggap terjepit jika berada di dalam full-block padat (bukan kasur/slab/tangga/pintu!)
            const feetTrapped = isSolidTrap(feetBlk) && !this.bot.isSwimming && (bLoc.y - fy < 0.35);
            if (!headTrapped && !eyeTrapped && !feetTrapped) return false;

            const forbidden = [
                "bedrock", "barrier", "obsidian", "reinforced_deepslate", "spawner",
                "chest", "barrel", "furnace", "bed", "crafting_table", "enchanting", "anvil"
            ];
            const canClear = (pos, blk) => {
                if (!isSolidTrap(blk)) return false;
                if (this.noBreakMode || this.isPosProtected(pos, dim?.id)) return false;
                const id = (blk.typeId || "").toLowerCase();
                if (forbidden.some((kw) => id.includes(kw))) return false;
                return true;
            };

            // Di dalam Zona Aman -> geser ke ubin udara kosong BERLANTAI PADAT terdekat tanpa menghancurkan bangunan!
            if (this.noBreakMode || this.isPosProtected(bLoc, dim?.id)) {
                const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
                for (const dy of [0, 1, -1]) {
                    for (const [dx, dz] of dirs) {
                        const nx = fx + dx, ny = fy + dy, nz = fz + dz;
                        const nBelow = dim.getBlock({ x: nx, y: ny - 1, z: nz });
                        const nf = dim.getBlock({ x: nx, y: ny, z: nz });
                        const nh = dim.getBlock({ x: nx, y: ny + 1, z: nz });
                        if (this.isSolidGround(nBelow) && (!nf || nf.isAir || this.isPassableBlock(nf)) && (!nh || nh.isAir || this.isPassableBlock(nh))) {
                            this.bot.stopMoving();
                            if (typeof this.safeTeleport === "function") {
                                this.safeTeleport(dim, { x: nx + 0.5, y: ny + 0.05, z: nz + 0.5 }, {});
                            } else {
                                this.bot.teleport({ x: nx + 0.5, y: ny + 0.05, z: nz + 0.5 }, { dimension: dim });
                            }
                            this.lastActionLabel = "anti_suffocate_step";
                            return true;
                        }
                    }
                }
                return false;
            }

            let cleared = false;
            if (eyeTrapped && canClear(eyePos, eyeBlk)) {
                dim.setBlockType(eyePos, "minecraft:air");
                try { dim.playSound("dig.stone", { x: fx + 0.5, y: eyeY + 0.5, z: fz + 0.5 }); } catch {}
                cleared = true;
            }
            if (headTrapped && canClear(headPos, headBlk)) {
                dim.setBlockType(headPos, "minecraft:air");
                try { dim.playSound("dig.stone", { x: fx + 0.5, y: fy + 1.5, z: fz + 0.5 }); } catch {}
                cleared = true;
            }
            if (feetTrapped && canClear(feetPos, feetBlk)) {
                dim.setBlockType(feetPos, "minecraft:air");
                try { dim.playSound("dig.stone", { x: fx + 0.5, y: fy + 0.5, z: fz + 0.5 }); } catch {}
                cleared = true;
            }
            if (cleared) {
                this.lastActionLabel = "anti_suffocate_break";
                return true;
            }
        } catch {}
        return false;
    }
};
