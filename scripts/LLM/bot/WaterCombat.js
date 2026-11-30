// WaterCombat: Trident Riptide dashes and Loyalty/Channeling throws in water and rain.
import { EnchantmentTypes, ItemStack, WeatherType, system, world } from "@minecraft/server";
import { HOSTILE_TYPES, NEUTRAL_UNPROVOKED, dist3 } from "LLM/bot/BotConstants";

const TEMP_LOYALTY_NAME = "§bTrident Loyalty Ahmad";
const TEMP_RIPTIDE_NAME = "§bTrident Riptide Ahmad";

// Mob berbahaya: JANGAN ditubruk pakai Riptide! Jaga jarak & lempar Trident Loyalty III + Impaling V!
const LOYALTY_DANGER_MOBS = new Set([
    "minecraft:creeper",
    "minecraft:ravager",
    "minecraft:elder_guardian",
    "minecraft:vindicator",
    "minecraft:piglin_brute",
    "minecraft:warden",
    "minecraft:wither"
]);

const AQUATIC_PRIORITY_HOSTILES = new Set([
    "minecraft:elder_guardian",
    "minecraft:guardian",
    "minecraft:drowned"
]);

export const WaterCombat = {
    setAquaticCombatEnabled(enabled, player = null) {
        this.aquaticCombatEnabled = !!enabled;
        try { world.setDynamicProperty("ahmad_aquatic_combat", this.aquaticCombatEnabled); } catch {}
        if (!this.aquaticCombatEnabled && this.aquaticCombatActive) {
            this.stopAquaticCombat();
        }
        this.notify(
            "§3[Aquatic/Hujan Combat] §5" + this.getBotName() + " §fmode Trident §bRiptide III (Mob Biasa) §f+ §eLoyalty III (Mob Berbahaya)§f: "
            + (this.aquaticCombatEnabled ? "§aAKTIF (ON)" : "§cNONAKTIF (OFF)")
        );
        return this.aquaticCombatEnabled;
    },

    isTempAquaticTrident(item) {
        return !!(item && item.typeId === "minecraft:trident"
            && (item.nameTag === TEMP_LOYALTY_NAME || item.nameTag === TEMP_RIPTIDE_NAME));
    },

    // Cek apakah posisi berada di kedalaman air (>= 2 blok air di atas kaki / badan terendam penuh, bukan genangan 1 blok).
    isDeepUnderwater(dim, pos) {
        if (!dim || !pos) return false;
        const fx = Math.floor(pos.x), fy = Math.floor(pos.y), fz = Math.floor(pos.z);
        try {
            const b0 = dim.getBlock({ x: fx, y: fy, z: fz });
            const b1 = dim.getBlock({ x: fx, y: fy + 1, z: fz });
            const b2 = dim.getBlock({ x: fx, y: fy + 2, z: fz });
            if (this.isWaterBlock(b0) && this.isWaterBlock(b1)) return true;
            if (this.isWaterBlock(b1) && this.isWaterBlock(b2)) return true;
        } catch {}
        return false;
    },

    // Cek apakah Ahmad sedang di dalam air ATAU mengambang tepat di permukaan air (anti bimbang bobbing Elytra <-> Aquatic!)
    isWaterAtOrBelow(dim, bLoc) {
        if (!dim || !bLoc) return false;
        if (this.bot?.isInWater) return true;
        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        try {
            if (this.isWaterBlock(dim.getBlock({ x: fx, y: fy, z: fz }))) return true;
            if (this.isWaterBlock(dim.getBlock({ x: fx, y: fy - 1, z: fz }))) return true;
        } catch {}
        return false;
    },

    isRainingOnBot(dim, bLoc) {
        if (!dim || !bLoc) return false;
        if (dim.id !== "minecraft:overworld") return false;
        let raining = false;
        try {
            if (typeof dim.getWeather === "function") {
                const w = dim.getWeather();
                const ws = String(w || "").toLowerCase();
                if (w === WeatherType.Rain || w === WeatherType.Thunder || ws.includes("rain") || ws.includes("thunder")) {
                    raining = true;
                }
            }
        } catch {}
        if (!raining) {
            const cw = String(this.currentWeather || "").toLowerCase();
            if (cw.includes("rain") || cw.includes("thunder")) raining = true;
        }
        if (!raining) return false;
        // Cek langit terbuka (abaikan daun pohon agar hujan di hutan tetap memicu Trident Petir!)
        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        try {
            for (let dy = 2; dy <= 22; dy++) {
                const b = dim.getBlock({ x: fx, y: fy + dy, z: fz });
                if (!b || b.isAir || this.isPassableBlock(b)) continue;
                const bid = (b.typeId || "").toLowerCase();
                if (bid.includes("leaves") || bid.includes("vine")) continue;
                return false;
            }
            return true;
        } catch {
            return true;
        }
    },

    // Kondisi basah (di air / permukaan air / hujan terbuka) -> Riptide & Loyalty aktif & cegah Elytra bimbang!
    isWetForTridentCombat(dim, bLoc) {
        const wetNow = this.isWaterAtOrBelow(dim, bLoc) || this.isRainingOnBot(dim, bLoc);
        if (wetNow) {
            this.lastWetCombatTick = Main.currentTick;
            return true;
        }
        // Grace period 1.5 detik saat bobbing di permukaan air agar tidak berkedip ke Elytra!
        if (this.aquaticCombatActive && (Main.currentTick - (this.lastWetCombatTick || 0)) < 30) {
            return true;
        }
        return false;
    },

    shouldUseLoyaltyForTarget(target) {
        if (!target?.isValid) return true;
        // During outdoor rain, alternate between Channeling Loyalty throws and Riptide Sky-Mace combos instead of locking only Loyalty.
        if (this.adaptiveCombatEnabled && !this.bot?.isInWater && this.isRainingOnBot(this.bot?.dimension, this.bot?.location)) {
            if (LOYALTY_DANGER_MOBS.has(target.typeId)) return true;
            return (Main.currentTick % 120) < 70;
        }
        if (this.isDynamicBossEntity(target)) return true;
        return LOYALTY_DANGER_MOBS.has(target.typeId);
    },

    createTempTrident(mode = "riptide") {
        const isLoyalty = mode === "loyalty";
        const stack = new ItemStack("minecraft:trident", 1);
        try { stack.nameTag = isLoyalty ? TEMP_LOYALTY_NAME : TEMP_RIPTIDE_NAME; } catch {}
        try {
            const ench = stack.getComponent("minecraft:enchantable");
            if (ench) {
                const primary = EnchantmentTypes.get(isLoyalty ? "loyalty" : "riptide");
                const imp = EnchantmentTypes.get("impaling");
                const unbr = EnchantmentTypes.get("unbreaking");
                if (primary) ench.addEnchantment({ type: primary, level: 3 });
                if (imp) ench.addEnchantment({ type: imp, level: 5 });
                if (unbr) ench.addEnchantment({ type: unbr, level: 3 });
                if (isLoyalty) {
                    const chan = EnchantmentTypes.get("channeling");
                    if (chan) ench.addEnchantment({ type: chan, level: 1 });
                }
            }
        } catch {}
        return stack;
    },

    // Sambaran Petir Channeling untuk Trident saat Rain & Thunder (aman di dalam Zona Aman -> petir non-api!)
    triggerChannelingLightningStrike(dim, pos, primaryTarget = null) {
        if (!dim || !pos) return;
        const inSafe = this.isPosProtected(pos, dim?.id);
        const openSky = this.hasOpenSkyAbove(dim, Math.floor(pos.x), Math.floor(pos.y) + 1, Math.floor(pos.z), 20);
        if (!openSky) return;

        if (!inSafe) {
            try { dim.spawnEntity("minecraft:lightning_bolt", pos); } catch {}
        } else {
            try { dim.playSound("ambient.weather.thunder", pos); } catch {}
            try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: pos.x, y: pos.y + 1.2, z: pos.z }); } catch {}
        }
        // Bonus damage petir AoE radius 3.8m HANYA ke mob musuh (0% kena player/villager!)
        try {
            for (const e of dim.getEntities({ location: pos, maxDistance: 3.8 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (!HOSTILE_TYPES.has(e.typeId) && e.typeId !== "minecraft:warden") continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                try { e.applyDamage(inSafe ? 10 : 7, { cause: "lightning", damagingEntity: this.bot || undefined }); } catch {
                    try { e.applyDamage(inSafe ? 10 : 7, { cause: "magic", damagingEntity: this.bot || undefined }); } catch {}
                }
            }
        } catch {}
    },

    // Pastikan Ahmad memegang Trident yang tepat (Riptide III untuk tusuk cepat vs Loyalty III untuk mob berbahaya!)
    ensureAquaticTridentSlot(mode = "riptide") {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return -1;
        const wantName = mode === "loyalty" ? TEMP_LOYALTY_NAME : TEMP_RIPTIDE_NAME;

        // 1. Cari Trident sementara dengan mode yang cocok (atau ganti enchant bila berganti dari Riptide <-> Loyalty!)
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it || it.typeId !== "minecraft:trident") continue;
            if (it.nameTag === wantName) {
                if (i < 9) {
                    if (this.bot.selectedSlotIndex !== i) this.bot.selectedSlotIndex = i;
                    return i;
                }
                const dst = this.pickFreshHotbarSlot(container, 0);
                const oldDst = container.getItem(dst);
                container.setItem(dst, it);
                container.setItem(i, oldDst || undefined);
                this.refreshHeldSlotVisual(dst, it);
                return dst;
            }
            // Jika pegang Trident sementara jenis lain -> langsung tukar ke jenis yang dibutuhkan target sekarang!
            if (this.isTempAquaticTrident(it)) {
                const swapped = this.createTempTrident(mode);
                const dst = this.pickFreshHotbarSlot(container, 0);
                if (i !== dst) {
                    container.setItem(i, undefined);
                    const oldDst = container.getItem(dst);
                    let freeBag = -1;
                    for (let k = 9; k < container.size; k++) {
                        if (!container.getItem(k)) { freeBag = k; break; }
                    }
                    if (oldDst) {
                        if (freeBag >= 0) container.setItem(freeBag, oldDst);
                        else if (!this.savedItemBeforeAquaticTrident) this.savedItemBeforeAquaticTrident = oldDst;
                    }
                }
                container.setItem(dst, swapped);
                this.refreshHeldSlotVisual(dst, swapped);
                return dst;
            }
        }

        // 2. Jika mode Loyalty dan baru saja dilempar (< 3.5 detik) -> tunggu balik ke tangan (jangan duplikat!)
        if (mode === "loyalty" && this.lastTridentThrowTick && (Main.currentTick - this.lastTridentThrowTick) < 70) {
            return -1;
        }

        // 3. Munculkan Trident sementara (Riptide III / Loyalty III + Impaling V) & simpan item asli dengan aman!
        const trident = this.createTempTrident(mode);
        const targetSlot = this.pickFreshHotbarSlot(container, 0);
        const oldAtTarget = container.getItem(targetSlot);
        if (oldAtTarget) {
            let freeBag = -1;
            for (let i = 9; i < container.size; i++) {
                if (!container.getItem(i)) { freeBag = i; break; }
            }
            if (freeBag >= 0) {
                container.setItem(freeBag, oldAtTarget);
            } else if (!this.savedItemBeforeAquaticTrident) {
                this.savedItemBeforeAquaticTrident = oldAtTarget;
            }
        }
        try {
            container.setItem(targetSlot, trident);
            this.refreshHeldSlotVisual(targetSlot, trident);
            this.aquaticTridentSlot = targetSlot;
            return targetSlot;
        } catch {
            return -1;
        }
    },

    cleanupTempLoyaltyTrident() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return;
        try {
            let restored = false;
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (this.isTempAquaticTrident(it)) {
                    if (!restored && this.savedItemBeforeAquaticTrident) {
                        container.setItem(i, this.savedItemBeforeAquaticTrident);
                        this.savedItemBeforeAquaticTrident = null;
                        restored = true;
                    } else {
                        container.setItem(i, undefined);
                    }
                }
            }
            if (this.savedItemBeforeAquaticTrident) {
                container.addItem(this.savedItemBeforeAquaticTrident);
                this.savedItemBeforeAquaticTrident = null;
            }
        } catch {}
    },

    stopAquaticCombat() {
        if (this.aquaticChargingTrident) {
            this.aquaticChargingTrident = false;
            try { this.bot?.stopUsingItem(); } catch {}
        }
        this.aquaticCombatActive = false;
        this.aquaticTarget = null;
        this.aquaticTridentMode = null;
        this.cleanupTempLoyaltyTrident();
        system.runTimeout(() => {
            try {
                if (!this.aquaticCombatActive && this.isOnline()) {
                    this.cleanupTempLoyaltyTrident();
                }
            } catch {}
        }, 50);
    },

    findAquaticCombatTarget(dim, bLoc, inRainMode = false) {
        try {
            const nearby = dim.getEntities({ location: bLoc, maxDistance: 26 });
            let best = null;
            let bestScore = Infinity;
            for (const e of nearby) {
                if (!e?.isValid || e.id === this.bot.id) continue;
                if (this.isEntityBlacklisted(e.id)) continue;
                const tid = e.typeId;
                if (tid === "minecraft:player" || tid === "minecraft:wither" || tid === "minecraft:pufferfish") continue;
                // Allow Warden underwater when Ahmad is submerged (Impaling V 17-22m orbit); dry-rain Warden stays with land/gunship handler.
                if (tid === "minecraft:warden" && (inRainMode || !this.bot.isInWater)) continue;
                if (NEUTRAL_UNPROVOKED.has(tid) && e.id !== this.assistTarget?.id) continue;
                if (!this.isDynamicHostileEntity(e, true) && !AQUATIC_PRIORITY_HOSTILES.has(tid)) continue;

                // MULTI-AREA AIR <-> PANTAI: izinkan menarget mob di tepi pantai/tebing sampai 20m (dy <= 6.0m) agar transisi air-darat lancar!
                if (!inRainMode && !AQUATIC_PRIORITY_HOSTILES.has(tid) && tid !== "minecraft:warden" && !e.isInWater) {
                    const dy = Math.abs(e.location.y - bLoc.y);
                    if (dy > 6.0 || dist3(bLoc, e.location) > 20) continue;
                }

                const d = dist3(bLoc, e.location);
                const maxD = tid === "minecraft:warden" ? 26 : 22;
                if (d > maxD) continue;
                if (d > 3.5 && !this.hasLineOfSightToEntity(dim, bLoc, e)) continue;

                const prioBonus = tid === "minecraft:warden" ? -7.0
                    : (tid === "minecraft:elder_guardian" ? -6.0
                    : (tid === "minecraft:creeper" ? -4.5
                    : (tid === "minecraft:evocation_illager" ? -4.2
                    : (tid === "minecraft:ravager" ? -4.0
                    : (tid === "minecraft:guardian" ? -3.5
                    : (tid === "minecraft:drowned" ? -2.0 : 0))))));
                const score = d + prioBonus;
                if (score < bestScore) {
                    bestScore = score;
                    best = e;
                }
            }
            return best;
        } catch {
            return null;
        }
    },

    // COMBO AIR #1 — RIPTIDE WHIRLPOOL CLEAVE: saat meluncur Riptide menembus gerombolan -> tebas pusaran semua mob radius 3.8m!
    triggerRiptideWhirlpoolCleave(dim, bLoc) {
        if (!this.isOnline() || !dim || !bLoc) return 0;
        if (!this.riptideHitSet) this.riptideHitSet = new Set();
        let cleaved = 0;
        try {
            for (const e of dim.getEntities({ location: bLoc, maxDistance: 3.8 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (this.riptideHitSet.has(e.id)) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (!this.isDynamicHostileEntity(e, true) && !AQUATIC_PRIORITY_HOSTILES.has(e.typeId)) continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                this.riptideHitSet.add(e.id);
                try { e.applyDamage(7, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                const dx = e.location.x - bLoc.x, dz = e.location.z - bLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                try { e.applyKnockback({ x: (dx / h) * 0.72, z: (dz / h) * 0.72 }, 0.30); } catch {}
                try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: e.location.x, y: e.location.y + 0.9, z: e.location.z }); } catch {}
                cleaved++;
            }
            if (cleaved > 0) {
                try { dim.playSound("item.trident.riptide_1", bLoc); } catch {}
                try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.8, z: bLoc.z }); } catch {}
            }
        } catch {}
        return cleaved;
    },

    // COMBO AIR #2 — CHAIN LIGHTNING CONDUIT: petir air berantai ke maks 4 mob dalam 6.5m (0% rusak blok, 0% friendly-fire player!)
    triggerAquaticChainLightning(dim, originPos, primaryId = null, maxJumps = 4) {
        if (!this.isOnline() || !dim || !originPos) return 0;
        const now = Main.currentTick;
        if (now - (this.lastAquaticChainTick || 0) < 26) return 0;
        let jumped = 0;
        try {
            const cands = [];
            for (const e of dim.getEntities({ location: originPos, maxDistance: 6.5 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (!this.isDynamicHostileEntity(e, true) && !AQUATIC_PRIORITY_HOSTILES.has(e.typeId)) continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                cands.push({ e, d: dist3(originPos, e.location) });
            }
            if (cands.length < 2) return 0;
            this.lastAquaticChainTick = now;
            cands.sort((a, b) => a.d - b.d);
            try { dim.playSound("ambient.weather.thunder", originPos); } catch {}
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: originPos.x, y: originPos.y + 0.9, z: originPos.z }); } catch {}
            for (const { e } of cands) {
                if (jumped >= maxJumps) break;
                if (!e?.isValid) continue;
                const dmg = (primaryId && e.id === primaryId) ? 8 : 6;
                try { e.applyDamage(dmg, { cause: "magic", damagingEntity: this.bot }); } catch {}
                try { e.addEffect("slowness", 32, { amplifier: 1, showParticles: false }); } catch {}
                try { dim.spawnParticle("minecraft:end_rod", { x: e.location.x, y: e.location.y + 1.1, z: e.location.z }); } catch {}
                jumped++;
            }
        } catch {}
        return jumped;
    },

    // COMBO AIR #3 — TIDAL VORTEX BURST: anti-kepung 3D bawah air (>= 3 mob dalam 5.0m) -> pental semua & aktifkan Aquatic Rage jika terdesak!
    tryTidalVortexBurst(dim, bLoc) {
        if (!this.isOnline() || !dim || !bLoc || !this.bot.isInWater) return false;
        const now = Main.currentTick;
        if (now - (this.lastTidalVortexTick || 0) < 70) return false;
        const crowd = this.countCloseCrowdHostiles(dim, bLoc, 5.0);
        if (crowd.count < 3) return false;

        this.lastTidalVortexTick = now;
        this.lastActionLabel = "tidal_vortex_burst(" + crowd.count + ")";
        try {
            try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
                try { dim.playSound("item.trident.riptide_2", bLoc); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.8, z: bLoc.z }); } catch {}
            try { dim.spawnParticle("minecraft:knockback_roar_particle", { x: bLoc.x, y: bLoc.y + 0.8, z: bLoc.z }); } catch {}
            for (const e of dim.getEntities({ location: bLoc, maxDistance: 5.5 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (!this.isDynamicHostileEntity(e, true) && !AQUATIC_PRIORITY_HOSTILES.has(e.typeId)) continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                try { e.applyDamage(5, { cause: "magic", damagingEntity: this.bot }); } catch {}
                const dx = e.location.x - bLoc.x, dz = e.location.z - bLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                try { e.applyKnockback({ x: (dx / h) * 1.05, z: (dz / h) * 1.05 }, 0.35); } catch {}
            }
            // Dorong Ahmad naik/lepas dari keroyokan ke ruang air terbuka!
            this.pushSwim(0, 0.34, 0);
            if (this.adaptiveCombatEnabled && !this.rageModeActive && this.combatStance !== "peace") {
                this.startRageMode(dim, bLoc, "Kepungan Bawah Air");
            }
            return true;
        } catch {
            return false;
        }
    },

    // COMBO AIR #4 — RIPTIDE SKY-LAUNCH -> MACE SMASH (Pro-player 1.21+ water-surface & rain combo with full terrain safety).
    tryAquaticRiptideMaceLaunch(dim, bLoc, target, d, inWaterNow, inRainNow) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || !target?.isValid) return false;
        if (this.rageMaceDiveActive || this.eatingFoodId || this.aquaticChargingTrident) return false;
        if (dim?.id === "minecraft:the_end") return false;
        const now = Main.currentTick;
        if (now - (this.lastAquaticRiptideMaceTick || 0) < 130) return false;
        if (d < 4.2 || d > 14.5) return false;
        const tid = target.typeId;
        const isAggrStance = this.combatStance === "agresif" || this.combatStance === "nightmare";
        if (tid === "minecraft:warden" && (!isAggrStance || !inWaterNow)) return false;
        if (tid === "minecraft:creeper" || tid === "minecraft:wither"
            || tid === "minecraft:phantom" || tid === "minecraft:ghast" || tid === "minecraft:blaze") return false;

        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        if (!this.hasOpenSkyAbove(dim, fx, fy + 2, fz, 12)) return false;
        if (inWaterNow) {
            // Only breach from near the water surface (air within 2 blocks above head).
            let nearSurface = false;
            try {
                for (let dy = 1; dy <= 3; dy++) {
                    const b = dim.getBlock({ x: fx, y: fy + dy, z: fz });
                    if (b && b.isAir) { nearSurface = true; break; }
                }
            } catch {}
            if (!nearSurface) return false;
        }
        const tLoc = target.location;
        if (this.hasAdjacentLava(dim, tLoc)) return false;
        if (inRainNow) {
            const drop = this.getDropDepthAt(dim, tLoc.x, tLoc.z, bLoc.y, 5);
            if (drop.depth >= 4 || drop.hitLava) return false;
        }

        this.lastAquaticRiptideMaceTick = now;
        this.rageMaceDiveActive = true;
        this.lastActionLabel = "riptide_mace_launch:" + tid.replace("minecraft:", "");
        this.ensureAquaticTridentSlot("riptide");

        const initT = { x: tLoc.x, y: tLoc.y, z: tLoc.z };
        const dx0 = initT.x - bLoc.x, dz0 = initT.z - bLoc.z;
        const h0 = Math.hypot(dx0, dz0) || 1;
        const launchH = Math.min(0.65, Math.max(0.28, h0 * 0.08));
        try {
            this.bot.lookAtEntity(target);
            this.bot.applyKnockback({ x: (dx0 / h0) * launchH, z: (dz0 / h0) * launchH }, 1.15);
            try { dim.playSound("item.trident.riptide_3", bLoc); } catch {}
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.5, z: bLoc.z }); } catch {}
        } catch {}

        // Apex (Tick +6): swap to Mace and dive sharply onto the target.
        system.runTimeout(() => {
            try {
                if (!this.isOnline() || this.elytraActive) return;
                const curLoc = this.bot.location;
                const curDim = this.bot.dimension || dim;
                this.ensureRageMaceSlot();
                const tNow = target?.isValid ? target.location : initT;
                const dx = tNow.x - curLoc.x, dz = tNow.z - curLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                const diveH = Math.min(0.90, Math.max(0.25, h * 0.16));
                if (target?.isValid) try { this.bot.lookAtEntity(target); } catch {}
                this.bot.applyKnockback({ x: (dx / h) * diveH, z: (dz / h) * diveH }, -0.90);
                try { curDim.spawnParticle("minecraft:basic_flame_particle", { x: curLoc.x, y: curLoc.y + 0.4, z: curLoc.z }); } catch {}
            } catch {}
        }, 6);

        // Impact (Tick +12): Heavy Mace Smash + water shockwave (0% friendly fire).
        system.runTimeout(() => {
            try {
                if (!this.isOnline()) {
                    this.rageMaceDiveActive = false;
                    return;
                }
                const curDim = this.bot.dimension || dim;
                const curLoc = this.bot.location;
                const center = target?.isValid ? target.location : curLoc;
                try { this.bot.addEffect("resistance", 18, { amplifier: 4, showParticles: false }); } catch {}
                try { curDim.playSound("mace.heavy_smash_ground", center); } catch {
                    try { curDim.playSound("random.anvil_land", center); } catch {}
                }
                try { curDim.spawnParticle("minecraft:wind_explosion_emitter", { x: center.x, y: center.y + 0.5, z: center.z }); } catch {}
                try { curDim.spawnParticle("minecraft:knockback_roar_particle", { x: center.x, y: center.y + 0.7, z: center.z }); } catch {}

                if (target?.isValid && dist3(curLoc, target.location) <= 5.4) {
                    try { this.bot.lookAtEntity(target); } catch {}
                    try { this.bot.attackEntity(target); } catch {}
                    try { target.applyDamage(tid === "minecraft:warden" ? 28 : 22, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                    if (tid === "minecraft:warden") {
                        // Bounce backward into safe water orbit after Sky-Breach Mace Smash against Warden!
                        const bdx = curLoc.x - target.location.x, bdz = curLoc.z - target.location.z;
                        const bh = Math.hypot(bdx, bdz) || 1;
                        try { this.bot.applyKnockback({ x: (bdx / bh) * 1.15, z: (bdz / bh) * 1.15 }, 0.35); } catch {}
                    }
                }
                for (const e of curDim.getEntities({ location: center, maxDistance: 4.5 })) {
                    if (!e?.isValid || e.id === this.bot?.id) continue;
                    if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                    if (!this.isDynamicHostileEntity(e, true) && !AQUATIC_PRIORITY_HOSTILES.has(e.typeId)) continue;
                    if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                    if (!target?.isValid || e.id !== target.id) {
                        try { e.applyDamage(9, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                    }
                    const dx = e.location.x - center.x, dz = e.location.z - center.z;
                    const h = Math.hypot(dx, dz) || 1;
                    try { e.applyKnockback({ x: (dx / h) * 0.90, z: (dz / h) * 0.90 }, 0.45); } catch {}
                }
            } catch {}
            system.runTimeout(() => {
                this.rageMaceDiveActive = false;
                this.cleanupRageMace();
            }, 3);
        }, 12);
        return true;
    },

    // COMBO AIR #5 — RIPTIDE PINBALL CHAIN: after hitting 1 mob with Riptide, chain-dash immediately into up to 2 nearby water hostiles!
    tryRiptidePinballChain(dim, bLoc) {
        if (!this.isOnline() || !this.bot.isInWater || (this.riptidePinballChainsLeft || 0) <= 0) return false;
        const now = Main.currentTick;
        if (now - (this.lastRiptidePinballTick || 0) < 6) return false;
        let nextTarget = null;
        let bestD = 9.0;
        try {
            for (const e of dim.getEntities({ location: bLoc, maxDistance: 8.5 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (this.riptideHitSet?.has(e.id)) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip" || LOYALTY_DANGER_MOBS.has(e.typeId)) continue;
                if (!this.isDynamicHostileEntity(e, true) && !AQUATIC_PRIORITY_HOSTILES.has(e.typeId)) continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                const d = dist3(bLoc, e.location);
                if (d >= 2.0 && d < bestD && this.hasLineOfSightToEntity(dim, bLoc, e)) {
                    bestD = d;
                    nextTarget = e;
                }
            }
        } catch {}
        if (!nextTarget) return false;

        this.lastRiptidePinballTick = now;
        this.riptidePinballChainsLeft = (this.riptidePinballChainsLeft || 1) - 1;
        this.riptideDashUntilTick = Math.max(this.riptideDashUntilTick || 0, now + 10);
        this.aquaticTarget = nextTarget;
        this.lastActionLabel = "riptide_pinball(" + (3 - this.riptidePinballChainsLeft) + "x)";
        try {
            const dx = nextTarget.location.x - bLoc.x;
            const dy = (nextTarget.location.y + 0.8) - bLoc.y;
            const dz = nextTarget.location.z - bLoc.z;
            const h = Math.hypot(dx, dz) || 1;
            this.bot.lookAtEntity(nextTarget);
            this.bot.applyKnockback({ x: (dx / h) * 0.92, z: (dz / h) * 0.92 }, Math.max(-0.25, Math.min(0.45, dy * 0.14 + 0.12)));
            try { dim.playSound("item.trident.riptide_2", bLoc); } catch {}
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.7, z: bLoc.z }); } catch {}
            return true;
        } catch {
            return false;
        }
    },

    // COMBO AIR #6 — DEPTH-DIVE AMBUSH: dive below Guardian laser / Drowned trident / Warden Sonic angle, then surge upward!
    tryGuardianDepthDive(dim, bLoc, target, d) {
        if (!this.isOnline() || !this.bot.isInWater || !target?.isValid) return false;
        const tid = target.typeId;
        const isAggrWarden = tid === "minecraft:warden" && (this.combatStance === "agresif" || this.combatStance === "nightmare");
        if (tid !== "minecraft:guardian" && tid !== "minecraft:elder_guardian" && tid !== "minecraft:drowned" && !isAggrWarden) return false;
        if (d < (isAggrWarden ? 8.0 : 4.5) || d > (isAggrWarden ? 16.5 : 12.5)) return false;
        const now = Main.currentTick;
        if (now - (this.lastDepthDiveTick || 0) < 75) return false;

        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        try {
            if (!this.isWaterBlock(dim.getBlock({ x: fx, y: fy - 2, z: fz }))) return false;
        } catch { return false; }

        this.lastDepthDiveTick = now;
        this.lastActionLabel = "depth_dive:" + tid.replace("minecraft:", "");
        const dx = target.location.x - bLoc.x, dz = target.location.z - bLoc.z;
        const h = Math.hypot(dx, dz) || 1;
        const side = (this.aquaticOrbitDir || 1);
        const sx = (-dz / h) * side, sz = (dx / h) * side;

        // Phase 1: Quick downward + sideways dive to break laser/trident/Sonic line of fire.
        const fwdPush = isAggrWarden ? -0.20 : 0.25;
        this.pushSwim((dx / h) * fwdPush + sx * 0.42, -0.42, (dz / h) * fwdPush + sz * 0.42);
        try { dim.playSound("mob.dolphin.splash", bLoc); } catch {}

        // Phase 2 (Tick +8): Surge upward (against Guardians/Drowned: Impaling V uppercut; against Warden: sideways surge + Chain Lightning!).
        system.runTimeout(() => {
            try {
                if (!this.isOnline() || !this.aquaticCombatActive || !target?.isValid) return;
                const curLoc = this.bot.location;
                const curDim = this.bot.dimension || dim;
                const tNow = target.location;
                const ux = tNow.x - curLoc.x, uy = (tNow.y + 0.5) - curLoc.y, uz = tNow.z - curLoc.z;
                const len = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
                this.bot.lookAtEntity(target);
                if (isAggrWarden) {
                    this.pushSwim(sx * 0.48, 0.34, sz * 0.48);
                    this.triggerAquaticChainLightning(curDim, tNow, target.id, 3);
                } else {
                    this.bot.applyKnockback({ x: (ux / len) * 0.85, z: (uz / len) * 0.85 }, Math.max(0.28, (uy / len) * 0.55));
                    try { curDim.playSound("item.trident.riptide_1", curLoc); } catch {}
                    if (len <= 6.0) {
                        try { this.bot.attackEntity(target); } catch {}
                        try { target.applyDamage(11, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                        try { target.applyKnockback({ x: (ux / len) * 0.45, z: (uz / len) * 0.45 }, 0.42); } catch {}
                        try { curDim.spawnParticle("minecraft:critical_hit_emitter", { x: tNow.x, y: tNow.y + 0.8, z: tNow.z }); } catch {}
                    }
                }
            } catch {}
        }, 8);
        return true;
    },

    // UNDERWATER WARDEN RIPTIDE REPOSITION: 1x crisp Riptide burst away/sideways back toward 19m when Warden closes under 14m (replaces Ender Pearl spam!).
    tryWardenWaterRiptideReposition(dim, bLoc, warden, d) {
        if (!this.isOnline() || !this.bot.isInWater || !warden?.isValid) return false;
        if (warden.typeId !== "minecraft:warden" || d >= 14.0) return false;
        const now = Main.currentTick;
        if (now - (this.lastWardenWaterReposTick || 0) < 55) return false;

        this.lastWardenWaterReposTick = now;
        this.lastActionLabel = "warden_riptide_repos(" + Math.round(d) + "m)";
        const dx = bLoc.x - warden.location.x, dz = bLoc.z - warden.location.z;
        const h = Math.hypot(dx, dz) || 1;
        const side = (this.aquaticOrbitDir || 1);
        const rx = (dx / h) * 0.80 + (-dz / h) * side * 0.45;
        const rz = (dz / h) * 0.80 + (dx / h) * side * 0.45;
        const rLen = Math.hypot(rx, rz) || 1;
        try {
            this.bot.applyKnockback({ x: (rx / rLen) * 1.15, z: (rz / rLen) * 1.15 }, 0.16);
            try { dim.playSound("item.trident.riptide_2", bLoc); } catch {}
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.7, z: bLoc.z }); } catch {}
            return true;
        } catch {
            return false;
        }
    },

    computeTridentAimPoint(bLoc, target, isRiptide = false) {
        const tLoc = target.location;
        if (isRiptide) {
            // Riptide meluncur lurus ke badan target -> bidik sedikit di atas dada agar tidak nyangkut tanah!
            return { x: tLoc.x, y: tLoc.y + 1.15, z: tLoc.z };
        }
        const dx = tLoc.x - bLoc.x;
        const dz = tLoc.z - bLoc.z;
        const horiz = Math.hypot(dx, dz) || 1;
        const tFlight = Math.min(14, horiz / 2.45);

        let vx = 0, vy = 0, vz = 0;
        try {
            const vel = target.getVelocity();
            if (vel) {
                vx = Number.isFinite(vel.x) ? vel.x : 0;
                vy = Number.isFinite(vel.y) ? vel.y : 0;
                vz = Number.isFinite(vel.z) ? vel.z : 0;
            }
        } catch {}

        const aimX = tLoc.x + vx * tFlight * 0.72;
        const aimZ = tLoc.z + vz * tFlight * 0.72;
        const gravityArc = 0.025 * tFlight * tFlight;
        const aimY = tLoc.y + 1.05 + vy * tFlight * 0.40 + gravityArc;
        return { x: aimX, y: aimY, z: aimZ };
    },

    // Loop presisi 20Hz khusus saat membidik & melepas Trident Riptide III (torpedo tusuk cepat) / Loyalty III (bumerang)!
    tickAquaticTridentAim1Tick() {
        if (!this.aquaticCombatActive || !this.aquaticChargingTrident || !this.isOnline()) return;
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        const target = this.aquaticTarget;

        if (!target?.isValid || !this.isWetForTridentCombat(dim, bLoc) || dist3(bLoc, target.location) > 27) {
            this.aquaticChargingTrident = false;
            try { this.bot.stopUsingItem(); } catch {}
            return;
        }

        const isRiptide = this.aquaticTridentMode === "riptide";
        const aimPt = this.computeTridentAimPoint(bLoc, target, isRiptide);
        this.aimBotAtPoint(bLoc, aimPt);

        const held = Main.currentTick - (this.aquaticChargeStartTick || Main.currentTick);
        // 12 tick (~0.6 detik) -> lepas Riptide (melesat torpedo tusuk musuh!) atau Loyalty (lempar bumerang!)
        if (held >= 12) {
            try {
                this.aimBotAtPoint(bLoc, aimPt);
                this.bot.stopUsingItem();
            } catch {}
            this.aquaticChargingTrident = false;
            if (!isRiptide) {
                this.lastTridentThrowTick = Main.currentTick;
                // COMBO AIR #2: jika melempar Loyalty ke gerombolan (>= 2 mob) -> picu Chain Lightning Conduit!
                const tPos = target?.isValid ? { x: target.location.x, y: target.location.y, z: target.location.z } : null;
                const tid = target?.isValid ? target.id : null;
                if (tPos) {
                    const delay = Math.max(3, Math.min(10, Math.round(dist3(bLoc, tPos) / 2.6)));
                    system.runTimeout(() => {
                        try {
                            if (this.isOnline()) {
                                const livePos = target?.isValid ? target.location : tPos;
                                this.triggerAquaticChainLightning(this.bot.dimension || dim, livePos, tid, 4);
                            }
                        } catch {}
                    }, delay);
                }
            } else {
                // Setelah Riptide meluncur: aktifkan Whirlpool Cleave + 2x Riptide Pinball Chain!
                this.riptideDashUntilTick = Main.currentTick + 18;
                this.riptideHitSet = new Set();
                this.riptidePinballChainsLeft = 2;
            }
            this.lastAquaticProjTick = Main.currentTick;
        }
    },

    // Water and rain combat loop (10-tick entry). Runs only when submerged or raining outdoors, never in Peace mode or while mounted/flying.
    tryAquaticCombat(dim, bLoc) {
        if (!this.isOnline() || !this.aquaticCombatEnabled || this.mode === "afk" || this.combatStance === "peace"
            || this.elytraActive || this.destrGhastActive || this.destrFreefallMaceActive
            || this.ghastTravelActive || this.cavalryActive || this.travelHorseActive) {
            if (this.aquaticCombatActive) this.stopAquaticCombat();
            else this.cleanupTempLoyaltyTrident();
            return false;
        }
        if (Main.currentTick < (this.aquaticCooldownUntilTick || 0)) {
            if (this.aquaticCombatActive) this.stopAquaticCombat();
            return false;
        }
        const actuallyInWater = !!this.bot.isInWater;
        const inRainNow = !actuallyInWater && this.isRainingOnBot(dim, bLoc);
        if (!actuallyInWater && !inRainNow) {
            if (this.aquaticCombatActive && (Main.currentTick - (this.lastWetCombatTick || 0)) >= 20) {
                this.stopAquaticCombat();
            } else if (!this.aquaticCombatActive) {
                this.cleanupTempLoyaltyTrident();
            }
            return this.aquaticCombatActive;
        }
        if (this.rageModeActive && !actuallyInWater) {
            if (this.aquaticCombatActive) this.stopAquaticCombat();
            else this.cleanupTempLoyaltyTrident();
            return false;
        }
        this.lastWetCombatTick = Main.currentTick;

        let target = this.aquaticTarget;
        if (!target?.isValid || dist3(bLoc, target.location) > 27 || this.isEntityBlacklisted(target.id)) {
            target = this.findAquaticCombatTarget(dim, bLoc, inRainNow);
        }
        if (!target) {
            if (this.aquaticCombatActive) this.stopAquaticCombat();
            else this.cleanupTempLoyaltyTrident();
            return false;
        }

        // Validate terrain before Riptide dash in rain so the bot does not launch into lava, deep ravines, or the End void.
        const dInit = dist3(bLoc, target.location);
        const targetOnDryShore = actuallyInWater && !target.isInWater && dInit > 9.0;
        let rainDashUnsafe = false;
        if (inRainNow) {
            const tLoc = target.location;
            const drop = this.getDropDepthAt(dim, tLoc.x, tLoc.z, bLoc.y, 5);
            if (drop.depth >= 4 || drop.hitLava || this.hasAdjacentLava(dim, tLoc) || dim.id === "minecraft:the_end") {
                rainDashUnsafe = true;
            }
        }
        const wantMode = (this.shouldUseLoyaltyForTarget(target) || targetOnDryShore || rainDashUnsafe) ? "loyalty" : "riptide";

        if (!this.aquaticCombatActive) {
            this.aquaticCombatActive = true;
            this.aquaticOrbitAngle = Math.atan2(bLoc.z - target.location.z, bLoc.x - target.location.x);
            this.aquaticOrbitDir = 1;
            this.aquaticChargingTrident = false;
            this.aquaticStuckTicks = 0;
            this.aquaticLastPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.cancelRangedDraw();
            this.setShieldBlocking(false);
            if (this.breakingLoc) {
                try { this.bot.stopBreakingBlock(); } catch {}
                this.breakingLoc = null;
                this.breakingTypeId = null;
            }
            if (Main.currentTick - (this.lastAquaticAnnounceTick || 0) >= 300) {
                this.lastAquaticAnnounceTick = Main.currentTick;
                const envLabel = inRainNow ? "Hujan" : "Air";
                const modeLabel = wantMode === "loyalty" ? "Trident Loyalty III" : "Trident Riptide III";
                this.notify("§3[Trident " + envLabel + "] §5" + this.getBotName() + " §fmengaktifkan §b" + modeLabel + " §fmelawan §e" + target.typeId.replace("minecraft:", "") + "§f!");
            }
        }

        this.aquaticTarget = target;
        this.aquaticTridentMode = wantMode;
        this.idleTicks = 0;
        this.areaStuckTicks = 0;
        this.antiLoopTicks = 0;
        this.waterStuckTicks = 0;
        this.submergedTicks = 0;
        if (actuallyInWater) {
            try { this.bot.addEffect("water_breathing", 70, { amplifier: 0, showParticles: false }); } catch {}
            try { this.bot.addEffect("conduit_power", 70, { amplifier: 0, showParticles: false }); } catch {}
        }

        const d = dist3(bLoc, target.location);
        this.lastActionLabel = wantMode + ":" + target.typeId.replace("minecraft:", "") + "(" + Math.round(d) + "m)";
        return true;
    },

    // Loop presisi tiap 2 tick saat tempur di air / hujan (+ 4 Combo Multi-Target & Anti-Freeze Tepi Air!):
    tickAquaticCombat2Tick() {
        if (!this.aquaticCombatActive || !this.isOnline()) return;
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        const inWaterNow = !!this.bot.isInWater;
        const inRainNow = !inWaterNow && this.isRainingOnBot(dim, bLoc);

        // ANTI-FREEZE TEPI AIR: jika sudah tidak di air dan tidak hujan -> langsung keluar ke combat darat!
        if (!inWaterNow && !inRainNow) {
            this.stopAquaticCombat();
            return;
        }

        // MULTI-TARGET INSTANT SWITCH: jika target mati/jauh -> langsung pindah target air/pantai berikutnya tanpa putus!
        let target = this.aquaticTarget;
        if (!target?.isValid || dist3(bLoc, target.location) > 27) {
            target = this.findAquaticCombatTarget(dim, bLoc, inRainNow);
            this.aquaticTarget = target;
            if (!target) {
                this.stopAquaticCombat();
                return;
            }
        }

        const tLoc = target.location;
        const d = dist3(bLoc, tLoc);
        const isWardenTarget = target.typeId === "minecraft:warden";

        // SENSOR ANTI-STUCK TEPI PANTAI (2.5 detik tidak bergerak padahal musuh > 4.5m -> keluar mode air 1.5s agar langsung dikejar di darat!)
        if (!this.aquaticLastPos || dist3(bLoc, this.aquaticLastPos) >= 0.8 || d <= 4.5) {
            this.aquaticLastPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.aquaticStuckTicks = 0;
        } else {
            this.aquaticStuckTicks = (this.aquaticStuckTicks || 0) + 2;
            if (this.aquaticStuckTicks >= 50) {
                this.aquaticStuckTicks = 0;
                this.aquaticCooldownUntilTick = Main.currentTick + 36;
                this.stopAquaticCombat();
                return;
            }
        }

        if (this.rageMaceDiveActive) return;

        if (inWaterNow) {
            try { this.bot.swim(); } catch {}
            // COMBO AIR #3: Anti-Kepung 3D Bawah Air (>= 3 mob dalam 5.0m)!
            if (this.tryTidalVortexBurst(dim, bLoc)) return;
        }

        // COMBO AIR #1 + #5: Riptide Whirlpool Cleave -> langsung Pinball Chain ke mob air berikutnya!
        if (Main.currentTick <= (this.riptideDashUntilTick || 0)) {
            const cleaved = this.triggerRiptideWhirlpoolCleave(dim, bLoc);
            if (cleaved > 0 && inWaterNow) {
                this.tryRiptidePinballChain(dim, bLoc);
            }
        }

        // COMBO AIR #4: Riptide Sky-Launch -> Mace Smash (di permukaan air terbuka atau hujan di darat!)
        if (this.tryAquaticRiptideMaceLaunch(dim, bLoc, target, d, inWaterNow, inRainNow)) {
            return;
        }

        // UNDERWATER WARDEN RIPTIDE REPOSITION: if Warden closes under 14m, 1x crisp Riptide burst back toward 19m (outside Sonic Boom!).
        if (isWardenTarget && inWaterNow && this.tryWardenWaterRiptideReposition(dim, bLoc, target, d)) {
            return;
        }

        // COMBO AIR #6: Depth-Dive Ambush khusus Guardian / Elder Guardian / Drowned / Agresif Warden!
        if (inWaterNow && this.tryGuardianDepthDive(dim, bLoc, target, d)) {
            return;
        }

        const targetOnDryShore = inWaterNow && !target.isInWater && d > 9.0;
        const mode = (this.shouldUseLoyaltyForTarget(target) || targetOnDryShore) ? "loyalty" : "riptide";
        this.aquaticTridentMode = mode;
        const tridentSlot = this.ensureAquaticTridentSlot(mode);

        // 1. Combo Tusuk Cepat (jarak <= 4.2m) + tiap hit ke-3 memicu Chain Lightning Conduit!
        if (d <= 4.2) {
            if (this.aquaticChargingTrident && (mode === "riptide" || d <= 3.2)) {
                this.aquaticChargingTrident = false;
                try { this.bot.stopUsingItem(); } catch {}
            }
            if (!this.aquaticChargingTrident && Main.currentTick - (this.lastCombatTick || 0) >= 8) {
                this.lastCombatTick = Main.currentTick;
                if (tridentSlot >= 0) {
                    if (this.bot.selectedSlotIndex !== tridentSlot) this.bot.selectedSlotIndex = tridentSlot;
                } else {
                    this.selectBestItem(["netherite_sword", "diamond_sword", "iron_sword", "stone_sword", "wooden_sword", "_axe"]);
                }
                const savedPos = { x: tLoc.x, y: tLoc.y, z: tLoc.z };
                const tid = target.id;
                try {
                    this.bot.lookAtEntity(target);
                    this.bot.attackEntity(target);
                } catch {}
                this.aquaticMeleeHits = (this.aquaticMeleeHits || 0) + 1;
                if (this.aquaticMeleeHits % 3 === 0) {
                    this.triggerAquaticChainLightning(dim, target?.isValid ? target.location : savedPos, tid, 4);
                }
            }
        }

        // 2. Trigger Riptide III (HANYA jika benar-benar inWaterNow atau inRainNow!) ATAU Loyalty III!
        const canLaunchRiptide = mode === "riptide" && (inWaterNow || inRainNow);
        const wantRiptideDash = canLaunchRiptide && d >= 3.6 && d <= 18
            && Main.currentTick - (this.lastAquaticProjTick || 0) >= 18;
        const wantLoyaltyThrow = mode === "loyalty" && d >= 3.8 && d <= (isWardenTarget ? 25 : 21)
            && Main.currentTick - (this.lastAquaticProjTick || 0) >= 15;

        const clearShot = this.hasClearArrowShot(dim, bLoc, target);
        if (!this.aquaticChargingTrident && tridentSlot >= 0 && (wantRiptideDash || wantLoyaltyThrow) && clearShot) {
            const aimPt = this.computeTridentAimPoint(bLoc, target, mode === "riptide");
            this.aimBotAtPoint(bLoc, aimPt);
            this.aquaticChargingTrident = true;
            this.aquaticChargeStartTick = Main.currentTick;
            try {
                if (this.bot.selectedSlotIndex !== tridentSlot) this.bot.selectedSlotIndex = tridentSlot;
                this.bot.useItemInSlot(tridentSlot);
            } catch {
                this.aquaticChargingTrident = false;
            }
        } else if (!this.aquaticChargingTrident) {
            try { this.bot.lookAtEntity(target); } catch {}
        }

        // 3. Gerakan (Air 3D / Amphibious Leap / Hujan di Darat -> TIDAK PERNAH DIAM MEMATUNG!):
        if (this.aquaticChargingTrident) return;
        if (inWaterNow) {
            // COMBO AIR #7 (Amphibious Leap -> Beach Crit Finisher): melesat keluar air ke tepi pantai lalu langsung hantam kritikal!
            if (!target.isInWater && d <= 8.5 && (tLoc.y - bLoc.y) >= 0.4 && Main.currentTick - (this.lastAmphibiousLeapTick || 0) >= 40) {
                this.lastAmphibiousLeapTick = Main.currentTick;
                this.lastActionLabel = "amphibious_leap_crit";
                const dx = tLoc.x - bLoc.x, dz = tLoc.z - bLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                try {
                    this.bot.lookAtEntity(target);
                    this.bot.applyKnockback({ x: (dx / h) * 0.78, z: (dz / h) * 0.78 }, 0.58);
                    try { dim.playSound("item.trident.riptide_2", bLoc); } catch {}
                    try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.6, z: bLoc.z }); } catch {}
                    this.riptideDashUntilTick = Main.currentTick + 14;
                    this.riptideHitSet = new Set();
                    system.runTimeout(() => {
                        try {
                            if (!this.isOnline() || !target?.isValid) return;
                            const curLoc = this.bot.location;
                            const curDim = this.bot.dimension || dim;
                            if (dist3(curLoc, target.location) <= 4.4) {
                                this.bot.lookAtEntity(target);
                                this.bot.attackEntity(target);
                                target.applyDamage(10, { cause: "entityAttack", damagingEntity: this.bot });
                                try { curDim.spawnParticle("minecraft:critical_hit_emitter", { x: target.location.x, y: target.location.y + 1.0, z: target.location.z }); } catch {}
                                try { curDim.playSound("item.trident.hit", target.location); } catch {}
                            }
                        } catch {}
                    }, 8);
                } catch {}
                return;
            }
            this.aquaticOrbitAngle = (this.aquaticOrbitAngle || 0) + (mode === "riptide" ? 0.14 : (isWardenTarget ? 0.08 : 0.10)) * (this.aquaticOrbitDir || 1);
            const desiredR = isWardenTarget ? 19.0 : (mode === "loyalty" ? 8.5 : 5.5);
            const goalX = tLoc.x + Math.cos(this.aquaticOrbitAngle) * desiredR;
            const goalZ = tLoc.z + Math.sin(this.aquaticOrbitAngle) * desiredR;
            let desiredY = tLoc.y + 1.3;
            try {
                const topWater = dim.getBlock({ x: Math.floor(goalX), y: Math.floor(desiredY), z: Math.floor(goalZ) });
                if (topWater && !this.isWaterBlock(topWater) && !topWater.isAir) {
                    desiredY = tLoc.y;
                    this.aquaticOrbitDir = (this.aquaticOrbitDir || 1) * -1;
                }
            } catch {}

            const dx = goalX - bLoc.x;
            const dy = desiredY - bLoc.y;
            const dz = goalZ - bLoc.z;
            const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
            this.pushSwim((dx / len) * 0.34, Math.max(-0.22, Math.min(0.28, (dy / len) * 0.32)), (dz / len) * 0.34);
        } else if (!this.aquaticChargingTrident && Main.currentTick >= (this.riptideDashUntilTick || 0)) {
            // Di darat saat hujan: selalu bergerak aktif (mundur untuk Loyalty dekat, maju kejar untuk Riptide / jalur terhalang)!
            if (mode === "loyalty" && d < 7.5) {
                const ret = this.computeSmartRetreatSpot(dim, bLoc, tLoc, 5.5);
                if (ret.spot) {
                    try { this.bot.moveToLocation(ret.spot, { speed: 1.0 }); } catch {}
                }
            } else if (d > 4.2 && (!clearShot || mode === "riptide" || d > 16)) {
                if (Main.currentTick - (this.lastCombatNavTick || 0) >= 12) {
                    this.lastCombatNavTick = Main.currentTick;
                    try { this.bot.navigateToEntity(target, 1.0); } catch {}
                }
            }
        }
    }
};
