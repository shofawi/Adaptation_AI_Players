// AirCombat: Elytra aerial combat, Boss gunship, and 20Hz Happy Ghast travel/wingman steering.
import { EnchantmentTypes, EquipmentSlot, ItemStack, system, world } from "@minecraft/server";
import { HOSTILE_TYPES, NEUTRAL_UNPROVOKED, dist3 } from "LLM/bot/BotConstants";

const TEMP_ELYTRA_SWORD_NAME = "§bPedang Sayap Ahmad";
const TEMP_ELYTRA_CROSSBOW_NAME = "§cCrossbow Roket Ahmad";
const TEMP_RED_FIREWORK_NAME = "§cRoket Merah Ahmad";
const TEMP_FLIGHT_ROCKET_NAME = "§bRoket Terbang Ahmad";
const TRAVEL_GHAST_TAG = "ahmad_travel_ghast";

const ELYTRA_PRIORITY_MOBS = new Set([
    "minecraft:ravager", "minecraft:creeper", "minecraft:pillager", "minecraft:vindicator",
    "minecraft:evocation_illager", "minecraft:witch", "minecraft:skeleton", "minecraft:stray",
    "minecraft:bogged", "minecraft:phantom", "minecraft:ghast", "minecraft:blaze",
    "minecraft:breeze", "minecraft:piglin_brute", "minecraft:hoglin"
]);

export const AirCombat = {
    setElytraCombatEnabled(enabled, player = null) {
        this.elytraCombatEnabled = !!enabled;
        try { world.setDynamicProperty("ahmad_elytra_combat", this.elytraCombatEnabled); } catch {}
        if (!this.elytraCombatEnabled && this.skyRiderGhastActive && !this.skyRiderBossMode) {
            this.beginSkyRiderLanding("off");
        }
        this.sendFeedback(
            "§b[Sky-Rider Ghast] §5" + this.getBotName() + " §fmode tempur udara Happy Ghast (0% Elytra, 0% TNT): "
            + (this.elytraCombatEnabled ? "§aAKTIF (ON)" : "§cNONAKTIF (OFF)"),
            player
        );
        return this.elytraCombatEnabled;
    },

    setWardenEmergencyFlight(enabled, player = null) {
        this.wardenEmergencyFlight = !!enabled;
        try { world.setDynamicProperty("ahmad_warden_flight", this.wardenEmergencyFlight); } catch {}
        if (!this.wardenEmergencyFlight && this.skyRiderGhastActive && this.skyRiderBossMode) {
            this.beginSkyRiderLanding("off");
        }
        this.sendFeedback(
            "§5[Darurat Boss] §d" + this.getBotName() + " §fmode Sky-Rider Happy Ghast (Warden & Wither): "
            + (this.wardenEmergencyFlight ? "§aAKTIF (ON)" : "§cNONAKTIF (OFF)"),
            player
        );
        return this.wardenEmergencyFlight;
    },

    // Ukur tinggi ruang udara bersih lurus ke atas (cocok untuk langit terbuka MAUPUN gua raksasa Ancient City!)
    getCeilingClearanceAbove(dim, x, y, z, maxCheck = 26) {
        const fx = Math.floor(x);
        const fy = Math.floor(y);
        const fz = Math.floor(z);
        let clear = 0;
        try {
            for (let dy = 1; dy <= maxCheck; dy++) {
                const b = dim.getBlock({ x: fx, y: fy + dy, z: fz });
                if (!b || b.isAir || this.isPassableBlock(b)) {
                    clear++;
                } else {
                    break;
                }
            }
        } catch {}
        return clear;
    },

    // Munculkan Diamond Sword Full Enchant (Sharpness V + Fire Aspect II + Looting III + Unbreaking III) sementara saat mode Elytra / Wither!
    createTempElytraSword() {
        const stack = new ItemStack("minecraft:diamond_sword", 1);
        try { stack.nameTag = TEMP_ELYTRA_SWORD_NAME; } catch {}
        try {
            const ench = stack.getComponent("minecraft:enchantable");
            if (ench) {
                const sharp = EnchantmentTypes.get("sharpness");
                const fire = EnchantmentTypes.get("fire_aspect");
                const loot = EnchantmentTypes.get("looting");
                const unbr = EnchantmentTypes.get("unbreaking");
                if (sharp) ench.addEnchantment({ type: sharp, level: 5 });
                if (fire) ench.addEnchantment({ type: fire, level: 2 });
                if (loot) ench.addEnchantment({ type: loot, level: 3 });
                if (unbr) ench.addEnchantment({ type: unbr, level: 3 });
            }
        } catch {}
        return stack;
    },

    ensureTempElytraSwordSlot() {
        this.cleanupTempFireworkCrossbow();
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return -1;
        // 1. Jika Pedang Sayap sementara sudah ada di tas -> langsung pilih!
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && it.typeId === "minecraft:diamond_sword" && it.nameTag === TEMP_ELYTRA_SWORD_NAME) {
                if (i < 9) {
                    if (this.bot.selectedSlotIndex !== i) this.bot.selectedSlotIndex = i;
                    return i;
                }
                const dst = this.pickFreshHotbarSlot(container, 0);
                const sDst = container.getItem(dst);
                container.setItem(dst, it);
                container.setItem(i, sDst || undefined);
                this.refreshHeldSlotVisual(dst, it);
                return dst;
            }
        }
        // 2. Buat & simpan item slot lama secara aman (0% item hilang walau tas penuh 36/36!)
        const sword = this.createTempElytraSword();
        const targetSlot = this.pickFreshHotbarSlot(container, 0);
        const oldAt = container.getItem(targetSlot);
        if (oldAt) {
            let freeBag = -1;
            for (let i = 9; i < container.size; i++) {
                if (!container.getItem(i)) { freeBag = i; break; }
            }
            if (freeBag >= 0) {
                container.setItem(freeBag, oldAt);
            } else {
                this.savedItemBeforeElytraSword = oldAt;
            }
        }
        try {
            container.setItem(targetSlot, sword);
            this.refreshHeldSlotVisual(targetSlot, sword);
            return targetSlot;
        } catch {
            return -1;
        }
    },

    cleanupTempElytraSword() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return;
        try {
            let restored = false;
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && it.typeId === "minecraft:diamond_sword" && it.nameTag === TEMP_ELYTRA_SWORD_NAME) {
                    if (!restored && this.savedItemBeforeElytraSword) {
                        container.setItem(i, this.savedItemBeforeElytraSword);
                        this.savedItemBeforeElytraSword = null;
                        restored = true;
                    } else {
                        container.setItem(i, undefined);
                    }
                }
            }
            if (this.savedItemBeforeElytraSword) {
                container.addItem(this.savedItemBeforeElytraSword);
                this.savedItemBeforeElytraSword = null;
            }
        } catch {}
    },

    // Cek apakah ada player manusia terlalu dekat (< minDist) dengan target ledakan kembang api (agar 0% friendly-fire ke player!)
    isAnyHumanPlayerNear(dim, pos, minDist = 6.5) {
        try {
            const players = dim.getEntities({ type: "minecraft:player", location: pos, maxDistance: minDist });
            for (const p of players) {
                if (p?.isValid && p.id !== this.bot?.id) return true;
            }
        } catch {}
        return false;
    },

    // Muat Crossbow Multishot yang SUDAH TERISI (Pre-Loaded) Roket Merah 7-Star Large Ball dari structure ahmad:red_cb!
    // Keunggulan: 0 tick reload saat terbang Elytra, amunisi tak terbatas, & Offhand Totem/Shield tetap aman 100%!
    getLoadedRedCrossbowStack(dim, bLoc) {
        if (this.cachedLoadedRedCrossbow) {
            try {
                return this.cachedLoadedRedCrossbow.clone();
            } catch {
                this.cachedLoadedRedCrossbow = null;
            }
        }
        if (!this.redCbStructFailed && dim && bLoc) {
            try {
                const placePos = {
                    x: Math.floor(bLoc.x),
                    y: Math.min(310, Math.max(-58, Math.floor(bLoc.y) + 2)),
                    z: Math.floor(bLoc.z)
                };
                const beforeIds = new Set();
                for (const e of dim.getEntities({ type: "minecraft:item", location: placePos, maxDistance: 5 })) {
                    beforeIds.add(e.id);
                }
                try {
                    world.structureManager.place("ahmad:red_cb", dim, placePos, {
                        includeBlocks: false,
                        includeEntities: true
                    });
                } catch {
                    dim.runCommand("structure load ahmad:red_cb " + placePos.x + " " + placePos.y + " " + placePos.z);
                }
                for (const e of dim.getEntities({ type: "minecraft:item", location: placePos, maxDistance: 5 })) {
                    if (beforeIds.has(e.id)) continue;
                    const st = e.getComponent("minecraft:item")?.itemStack;
                    if (st && st.typeId === "minecraft:crossbow") {
                        const cloned = st.clone();
                        this.cachedLoadedRedCrossbow = cloned;
                        try { e.remove(); } catch {}
                        console.warn("[ElytraCombat] Loaded Pre-Loaded Multishot Red Firework Crossbow (ahmad:red_cb)!");
                        return cloned.clone();
                    }
                }
            } catch (err) {
                console.warn("[ElytraCombat] ahmad:red_cb load failed:", err);
                this.redCbStructFailed = true;
            }
        }
        return null;
    },

    // Pasang klon segar Crossbow Pre-Loaded Roket Merah 7-Star ke hotbar (selalu siap tembak 1-klik, amunisi tak pernah habis, Totem/Shield offhand aman!)
    equipFreshLoadedRedCrossbowSlot(dim, bLoc) {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return -1;
        const freshCb = this.getLoadedRedCrossbowStack(dim, bLoc);
        if (!freshCb) return -1;

        // 1. Jika Crossbow Roket sementara sudah ada di hotbar -> timpa langsung dengan klon segar yang sudah terisi penuh!
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && it.typeId === "minecraft:crossbow" && it.nameTag === TEMP_ELYTRA_CROSSBOW_NAME) {
                const slot = i < 9 ? i : this.pickFreshHotbarSlot(container, 1);
                if (i >= 9) container.setItem(i, undefined);
                container.setItem(slot, freshCb);
                this.refreshHeldSlotVisual(slot, freshCb);
                return slot;
            }
        }

        // 2. Cari slot hotbar kosong yang berbeda dari slot sekarang; jika penuh, simpan item lama dengan aman
        const targetSlot = this.pickFreshHotbarSlot(container, 1);
        const oldIt = container.getItem(targetSlot);
        if (oldIt) {
            let freeBag = -1;
            for (let i = 9; i < container.size; i++) {
                if (!container.getItem(i)) { freeBag = i; break; }
            }
            if (freeBag >= 0) {
                container.setItem(freeBag, oldIt);
            } else {
                this.savedItemBeforeElytraCrossbow = oldIt;
            }
        }
        try {
            container.setItem(targetSlot, freshCb);
            this.refreshHeldSlotVisual(targetSlot, freshCb);
            return targetSlot;
        } catch {
            return -1;
        }
    },

    cancelAerialCrossbow() {
        if (this.aerialCbState && this.aerialCbState !== "idle") {
            try { this.bot?.stopUsingItem(); } catch {}
        }
        this.aerialCbState = "idle";
        this.aerialCbStartTick = 0;
        this.aerialCbFireTick = 0;
        this.aerialCbSlot = -1;
    },

    cleanupTempFireworkCrossbow() {
        this.cancelAerialCrossbow();
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        const eq = this.bot?.getComponent("minecraft:equippable");
        if (eq) {
            try {
                const curOff = eq.getEquipment(EquipmentSlot.Offhand);
                if (curOff && curOff.typeId === "minecraft:firework_rocket" && curOff.nameTag === TEMP_RED_FIREWORK_NAME) {
                    eq.setEquipment(EquipmentSlot.Offhand, this.savedOffhandBeforeElytraCrossbow || undefined);
                    this.savedOffhandBeforeElytraCrossbow = null;
                } else if (this.savedOffhandBeforeElytraCrossbow && !curOff) {
                    eq.setEquipment(EquipmentSlot.Offhand, this.savedOffhandBeforeElytraCrossbow);
                    this.savedOffhandBeforeElytraCrossbow = null;
                }
            } catch {}
        }
        if (container) {
            try {
                let restored = false;
                for (let i = 0; i < container.size; i++) {
                    const it = container.getItem(i);
                    if (!it) continue;
                    if (it.typeId === "minecraft:crossbow" && it.nameTag === TEMP_ELYTRA_CROSSBOW_NAME) {
                        if (!restored && this.savedItemBeforeElytraCrossbow) {
                            container.setItem(i, this.savedItemBeforeElytraCrossbow);
                            this.savedItemBeforeElytraCrossbow = null;
                            restored = true;
                        } else {
                            container.setItem(i, undefined);
                        }
                    } else if (it.typeId === "minecraft:firework_rocket" && it.nameTag === TEMP_RED_FIREWORK_NAME) {
                        container.setItem(i, undefined);
                    }
                }
                if (this.savedItemBeforeElytraCrossbow) {
                    container.addItem(this.savedItemBeforeElytraCrossbow);
                    this.savedItemBeforeElytraCrossbow = null;
                }
            } catch {}
        }
    },

    // Bidik Roket Kembang Api Crossbow PRESISI:
    // - Mob darat: bidik LANTAI / KAKI (tLoc.y + 0.18) agar 3 Roket Multishot menabrak tanah tepat di kaki musuh & MELEDAK AoE 5 blok (tidak bablas lewat bahu!)
    // - Mob terbang / Wither: bidik pusat badan + prediksi kecepatan terkalibrasi!
    aimCrossbowAtTarget(bLoc, target) {
        if (!target?.isValid) return;
        let eyeOrigin = bLoc;
        try {
            const hl = this.bot?.getHeadLocation?.();
            if (hl && Number.isFinite(hl.x)) eyeOrigin = hl;
        } catch {}
        const tLoc = target.location;
        const tid = target.typeId;
        const dist = dist3(eyeOrigin, tLoc);
        const tFlight = Math.min(12, dist / 1.6);
        let vx = 0, vy = 0, vz = 0;
        try {
            const vel = target.getVelocity();
            if (vel) {
                vx = Number.isFinite(vel.x) ? vel.x : 0;
                vy = Number.isFinite(vel.y) ? vel.y : 0;
                vz = Number.isFinite(vel.z) ? vel.z : 0;
            }
        } catch {}
        const isAerialTarget = tid === "minecraft:wither" || tid === "minecraft:phantom"
            || tid === "minecraft:ghast" || tid === "minecraft:blaze"
            || tid === "minecraft:vex" || tid === "minecraft:breeze";
        const leadDx = Math.max(-2.4, Math.min(2.4, vx * tFlight * 0.62));
        const leadDz = Math.max(-2.4, Math.min(2.4, vz * tFlight * 0.62));
        // Abaikan vy palsu (-0.0784) saat mob menginjak tanah!
        const leadDy = (!isAerialTarget && target.isOnGround) ? 0 : Math.max(-1.8, Math.min(1.8, vy * tFlight * 0.35));
        let aimYOff = isAerialTarget
            ? (tid === "minecraft:wither" ? 1.45 : 0.45)
            : (tid === "minecraft:warden" ? 0.35 : 0.18);

        // VERIFIKASI RAYCAST TITIK BIDIK (anti nyangkut bibir jurang/tebing!):
        // Jika bidikan ke kaki/lantai terhalang bibir tebing/batu -> otomatis naikkan bidikan ke dada target!
        if (!isAerialTarget) {
            try {
                const dim = this.bot?.dimension || overworld;
                const fx = tLoc.x + leadDx;
                const fy = tLoc.y + aimYOff + leadDy;
                const fz = tLoc.z + leadDz;
                const rdx = fx - eyeOrigin.x, rdy = fy - eyeOrigin.y, rdz = fz - eyeOrigin.z;
                const rDist = Math.sqrt(rdx * rdx + rdy * rdy + rdz * rdz);
                if (rDist > 1.8) {
                    const hit = dim.getBlockFromRay(eyeOrigin, { x: rdx / rDist, y: rdy / rDist, z: rdz / rDist }, {
                        maxDistance: Math.max(1.0, rDist - 0.75),
                        includePassableBlocks: false,
                        includeLiquidBlocks: false
                    });
                    if (hit?.block) {
                        const hid = (hit.block.typeId || "").toLowerCase();
                        const passThru = hid.includes("vine") || hid.includes("grass") || hid.includes("fern") || hid.includes("flower") || hid.includes("torch");
                        if (!passThru) {
                            aimYOff = tid === "minecraft:warden" ? 1.55 : 1.05;
                        }
                    }
                }
            } catch {}
        }

        const aimPt = {
            x: tLoc.x + leadDx,
            y: tLoc.y + aimYOff + leadDy,
            z: tLoc.z + leadDz
        };
        this.aimBotAtPoint(bLoc, aimPt);
    },

    // Siklus 20Hz RAPID-FIRE Crossbow Pre-Loaded Multishot + 3x Roket Merah 7-Star Large Ball di udara!
    // Tiap ~0.75 detik (15 tick): pasang klon segar Pre-Loaded Crossbow -> kunci bidikan 2 tick -> TEMBAK 3 ROKET MERAH SEKALIGUS -> ulangi terus sampai habis!
    tickAerialCrossbowFire1Tick(dim, bLoc, target) {
        if (!target?.isValid || this.eatingFoodId) {
            this.cancelAerialCrossbow();
            return false;
        }
        const now = Main.currentTick;

        if (!this.aerialCbState || this.aerialCbState === "idle") {
            if (now < (this.aerialCbCooldownUntil || 0)) return false;
            const cbSlot = this.equipFreshLoadedRedCrossbowSlot(dim, bLoc);
            if (cbSlot < 0) return false;
            this.aerialCbSlot = cbSlot;
            this.aerialCbState = "ready_fire";
            this.aerialCbFireTick = now + 2;
            this.aimCrossbowAtTarget(bLoc, target);
            return true;
        }

        if (this.aerialCbState === "ready_fire") {
            this.aimCrossbowAtTarget(bLoc, target);
            // Lepas glide 1 tick sebelum tembak agar SimulatedPlayer.useItemInSlot 100% tembus di Bedrock (lalu langsung glide lagi di tick tembak!)
            if (now === (this.aerialCbFireTick || now) - 1) {
                try { if (this.bot.isGliding) this.bot.stopGliding(); } catch {}
                return true;
            }
            if (now >= (this.aerialCbFireTick || now)) {
                try {
                    const slot = (typeof this.aerialCbSlot === "number" && this.aerialCbSlot >= 0) ? this.aerialCbSlot : 1;
                    this.bot.selectedSlotIndex = slot;
                    this.aimCrossbowAtTarget(bLoc, target);
                    this.bot.useItemInSlot(slot);
                    this.bot.stopUsingItem();
                    if (!this.bot.isGliding && !this.bot.isOnGround) this.bot.glide();
                } catch {}
                this.aerialCbState = "idle";
                // Jeda 13 tick + 2 tick aim = 15 tick (0.75 detik) per 3 Roket Merah Multishot -> tembak beruntun non-stop!
                this.aerialCbCooldownUntil = now + 13;
                this.elytraAirSnipeShots = (this.elytraAirSnipeShots || 0) + 1;
                this.lastWardenArrowTick = now;
                this.lastAirSnipeTick = now;
                return true;
            }
            return true;
        }
        this.aerialCbState = "idle";
        return false;
    },

    pickNextBossTarget(dim, bLoc) {
        try {
            const nearby = dim.getEntities({ location: bLoc, maxDistance: 48 });
            let best = null;
            let bestD = Infinity;
            for (const e of nearby) {
                if (!e?.isValid || (e.typeId !== "minecraft:warden" && e.typeId !== "minecraft:wither")) continue;
                const d = dist3(bLoc, e.location);
                if (d < bestD) { bestD = d; best = e; }
            }
            return best;
        } catch {
            return null;
        }
    },

    // Hitung jumlah musuh/Warden berkerumun di sekitar titik target (untuk memicu Firework Rocket AoE otomatis!)
    countClusteredHostiles(dim, centerLoc, radius = 6.0) {
        let hostiles = 0;
        let wardens = 0;
        try {
            const ents = dim.getEntities({ location: centerLoc, maxDistance: radius });
            for (const e of ents) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (e.typeId === "minecraft:warden") {
                    wardens++;
                    hostiles++;
                } else if (this.isDynamicHostileEntity(e, false) && (!NEUTRAL_UNPROVOKED.has(e.typeId) || e.id === this.assistTarget?.id)) {
                    hostiles++;
                }
            }
        } catch {}
        return { hostiles, wardens };
    },

    // FIREWORK ROCKET AoE (Vanilla-balanced: 0% rusak blok, 0% kena player/villager, kena SEMUA mob musuh & gerombolan Warden dalam radius!)
    triggerFireworkAoE(dim, pos, isBossBlast = false) {
        if (!dim || !pos) return 0;
        const radius = isBossBlast ? 5.8 : 5.0;
        try { dim.playSound("firework.large_blast", pos); } catch {}
        try { dim.playSound("firework.twinkle", pos); } catch {}
        try { dim.spawnParticle("minecraft:huge_explosion_emitter", { x: pos.x, y: pos.y + 0.5, z: pos.z }); } catch {}
        try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: pos.x, y: pos.y + 0.8, z: pos.z }); } catch {}

        let hitCount = 0;
        try {
            const ents = dim.getEntities({ location: pos, maxDistance: radius });
            for (const e of ents) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                const isWarden = e.typeId === "minecraft:warden";
                const isWither = e.typeId === "minecraft:wither";
                const isHostile = isWarden || (HOSTILE_TYPES.has(e.typeId) && (!NEUTRAL_UNPROVOKED.has(e.typeId) || e.id === this.assistTarget?.id));
                if (!isHostile) continue;
                if (isWither) {
                    const ws = this.getWitherCombatState(e);
                    if (ws.spawning || ws.dying || ws.phase2Armor) continue;
                }

                const d = dist3(pos, e.location);
                const falloff = Math.max(0.68, 1 - (d / (radius * 2.2)));
                const baseDmg = isWarden ? 18 : (isWither ? 14 : 13);
                const dmg = Math.max(8, Math.round(baseDmg * falloff));
                try {
                    e.applyDamage(dmg, { cause: "magic", damagingEntity: this.bot || undefined });
                    hitCount++;
                } catch {}
                if (!isWarden && !isWither) {
                    try {
                        const dx = e.location.x - pos.x;
                        const dz = e.location.z - pos.z;
                        const h = Math.hypot(dx, dz) || 1;
                        e.applyKnockback({ x: (dx / h) * 0.35, z: (dz / h) * 0.35 }, 0.24);
                    } catch {}
                }
            }
        } catch {}
        return hitCount;
    },

    // SWEEPING SHOCKWAVE saat tukik Pedang (Bedrock tidak punya Sweeping Edge -> tebasan area 4.2m menebas seluruh kerumunan & Wither Skeleton di sekitar target!)
    triggerDiveSweepingShockwave(dim, centerLoc, primaryTarget, isBossDive = false) {
        if (!dim || !centerLoc) return 0;
        const radius = 4.2;
        let swept = 0;
        try {
            const ents = dim.getEntities({ location: centerLoc, maxDistance: radius });
            for (const e of ents) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (primaryTarget?.isValid && e.id === primaryTarget.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                const isWarden = e.typeId === "minecraft:warden";
                const isHostile = isWarden || (HOSTILE_TYPES.has(e.typeId) && (!NEUTRAL_UNPROVOKED.has(e.typeId) || e.id === this.assistTarget?.id));
                if (!isHostile) continue;

                const sweepDmg = isBossDive ? 11 : 9;
                try {
                    e.applyDamage(sweepDmg, { cause: "entityAttack", damagingEntity: this.bot || undefined });
                    swept++;
                } catch {}
                if (!isWarden && e.typeId !== "minecraft:wither") {
                    try {
                        const dx = e.location.x - centerLoc.x;
                        const dz = e.location.z - centerLoc.z;
                        const h = Math.hypot(dx, dz) || 1;
                        e.applyKnockback({ x: (dx / h) * 0.42, z: (dz / h) * 0.42 }, 0.26);
                    } catch {}
                }
            }
        } catch {}
        if (swept > 0 || isBossDive) {
            try { dim.playSound("item.trident.riptide_1", centerLoc); } catch {}
            try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: centerLoc.x, y: centerLoc.y + 1.0, z: centerLoc.z }); } catch {}
            try { dim.spawnParticle("minecraft:knockback_roar_particle", { x: centerLoc.x, y: centerLoc.y + 0.8, z: centerLoc.z }); } catch {}
        }
        return swept;
    },

    // Fallback panah / Firework Rocket AoE udara aman (untuk mob/gerombolan terjebak di lubang/gorong-gorong agar Ahmad tidak menabrakkan diri ke tanah!)
    fireAerialFallbackArrow(dim, bLoc, target) {
        if (!target?.isValid) return false;
        const cluster = this.countClusteredHostiles(dim, target.location, 5.5);
        const useFireworkAoE = cluster.hostiles >= 2 || this.elytraPhase === "air_snipe";
        const clearShot = this.hasClearArrowShot(dim, bLoc, target);

        if (!clearShot) {
            if (!useFireworkAoE) return false;
            // Khusus Firework AoE ke lubang/gorong-gorong: izinkan tembak selama tidak menabrak blok tepat di depan wajah Ahmad (>= 4m) dan ledakannya masih menjangkau target (<= 4.2m)!
            try {
                const eyeChk = { x: bLoc.x, y: bLoc.y + 1.2, z: bLoc.z };
                const tPos = { x: target.location.x, y: target.location.y + 1.0, z: target.location.z };
                const rdx = tPos.x - eyeChk.x, rdy = tPos.y - eyeChk.y, rdz = tPos.z - eyeChk.z;
                const rLen = Math.sqrt(rdx * rdx + rdy * rdy + rdz * rdz) || 1;
                const hit = dim.getBlockFromRay(eyeChk, { x: rdx / rLen, y: rdy / rLen, z: rdz / rLen }, {
                    maxDistance: Math.max(1, rLen),
                    includePassableBlocks: false,
                    includeLiquidBlocks: false
                });
                if (hit?.block) {
                    const hitDistFromBot = dist3(eyeChk, hit.block.location);
                    const hitDistToTarget = dist3(hit.block.location, tPos);
                    if (hitDistFromBot < 4.0 || hitDistToTarget > 4.2) return false;
                }
            } catch {
                return false;
            }
        }

        const eye = { x: bLoc.x, y: bLoc.y + 1.2, z: bLoc.z };
        const tLoc = target.location;
        const speed = 3.2;
        const rawDx = tLoc.x - eye.x;
        const rawDz = tLoc.z - eye.z;
        const horiz = Math.hypot(rawDx, rawDz) || 1;
        const tFlight = Math.min(14, horiz / (speed * Math.max(0.84, 1 - horiz * 0.004)));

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
        const aimY = tLoc.y + 1.0 + vy * tFlight * 0.35 + (0.025 * tFlight * tFlight);
        const dx = aimX - eye.x, dy = aimY - eye.y, dz = aimZ - eye.z;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const ux = dx / len, uy = dy / len, uz = dz / len;
        const spawnPos = { x: eye.x + ux * 1.3, y: eye.y + uy * 1.3, z: eye.z + uz * 1.3 };

        try {
            const arrow = dim.spawnEntity("minecraft:arrow", spawnPos);
            arrow.addTag("ahmad_magic_proj");
            if (useFireworkAoE) arrow.addTag("ahmad_firework_aoe");
            const proj = arrow.getComponent("minecraft:projectile");
            if (proj) {
                proj.owner = this.bot;
                proj.shoot({ x: ux * speed, y: uy * speed, z: uz * speed });
                try { dim.playSound(useFireworkAoE ? "firework.launch" : "random.bow", bLoc); } catch {}
                if (useFireworkAoE) {
                    try { dim.spawnParticle("minecraft:basic_flame_particle", spawnPos); } catch {}
                }
                system.runTimeout(() => {
                    try { if (arrow?.isValid) arrow.remove(); } catch {}
                }, 45);
                return true;
            }
            try { arrow.remove(); } catch {}
        } catch {}
        return false;
    },

    // Analisis status Wither Bedrock (3 bahaya ledakan + cutoff akurat 50.8% Wither Armor + anti false-spawn saat heal!):
    // - spawning: HANYA saat Wither baru lahir (belum pernah penuh >= 92% HP) -> KEBAL & akan meledak keras!
    // - dying: HP <= 2 setelah spawn selesai -> animasi sekarat 3 detik sebelum ledakan kematian Wither Bedrock!
    // - phase2Blast: 1x jeda menjauh 2.5 detik tepat saat menembus <= 50.8% (menghindari ledakan transisi 50%!)
    // - phase2Armor: HP <= 50.8% (langsung OFF lagi jika Wither heal > 51.5% agar langsung dihujani panah/trident lagi!)
    getWitherCombatState(wither) {
        const res = { spawning: false, dying: false, phase2Blast: false, phase2Armor: false, hpPct: 1 };
        if (!wither?.isValid || wither.typeId !== "minecraft:wither") return res;
        if (!this.witherStateMap) this.witherStateMap = new Map();
        try {
            const hp = wither.getComponent("minecraft:health");
            if (!hp || !hp.effectiveMax) return res;
            const cur = hp.currentValue;
            const max = hp.effectiveMax;
            const pct = cur / max;
            res.hpPct = pct;

            const now = Main.currentTick;
            let st = this.witherStateMap.get(wither.id);
            if (!st) {
                st = {
                    peakHp: cur,
                    lastHp: cur,
                    lastCheckTick: now,
                    risingCount: 0,
                    spawnCompleted: pct >= 0.92,
                    spawnSafeUntil: pct < 0.90 ? (now + 240) : 0, // jika baru muncul dengan HP belum penuh -> sedang animasi spawn!
                    phase2Latched: pct <= 0.508,
                    didPhase2Blast: false,
                    phase2BlastUntil: 0
                };
                this.witherStateMap.set(wither.id, st);
            }
            if (now - st.lastCheckTick >= 6) {
                if (!st.spawnCompleted) {
                    if (cur > st.lastHp + 2) {
                        st.risingCount = Math.min(10, st.risingCount + 1);
                        if (pct < 0.96) st.spawnSafeUntil = Math.max(st.spawnSafeUntil, now + 50);
                    } else {
                        st.risingCount = Math.max(0, st.risingCount - 1);
                    }
                    // Begitu pernah penuh >= 92% ATAU HP mulai turun kena hit player/bot -> animasi spawn SELESAI selamanya (heal tidak akan pernah dianggap spawn lagi!)
                    if (pct >= 0.92 || cur < st.peakHp - 8) {
                        st.spawnCompleted = true;
                        st.risingCount = 0;
                    }
                }
                if (cur > st.peakHp) st.peakHp = cur;
                st.lastHp = cur;
                st.lastCheckTick = now;
            }
            if (pct >= 0.92 || cur < st.peakHp - 8) {
                st.spawnCompleted = true;
            }

            // 1. Sedang animasi SPAWN (HANYA jika spawn belum selesai -> tidak pernah false-trigger saat Wither heal di tengah pertarungan!)
            if (!st.spawnCompleted && ((st.risingCount >= 1 && pct < 0.96) || now < st.spawnSafeUntil)) {
                res.spawning = true;
                return res;
            }

            // 2. Sedang animasi MATI (HP <= 2 setelah pernah hidup penuh -> 3 detik lagi meledak keras!)
            if (cur <= 2 && (st.spawnCompleted || st.peakHp >= max * 0.50)) {
                res.dying = true;
                return res;
            }

            // 3. Masuk Fase 2 tepat di <= 50.8% HP (Wither Armor aktif di 50%!); jika Wither heal naik > 51.5% -> LANGSUNG buka lagi mode Panah/Trident!
            if (pct <= 0.508) {
                st.phase2Latched = true;
                if (!st.didPhase2Blast) {
                    st.didPhase2Blast = true;
                    // Beri 1x jeda menjauh 2.5 detik tepat saat ledakan transisi 50% Wither Bedrock!
                    st.phase2BlastUntil = now + 50;
                }
            } else if (pct > 0.515) {
                st.phase2Latched = false;
            }

            res.phase2Armor = st.phase2Latched;
            res.phase2Blast = st.didPhase2Blast && now < (st.phase2BlastUntil || 0) && pct <= 0.515;
        } catch {}
        return res;
    },

    // VERIFIKASI VOLUME 3D (Bukan cuma 1 titik atas!): bedakan OUTDOOR vs MEGA CAVERN vs INDOOR (Trial Chamber / gua sempit ber-atap tak rata!)
    classifyCombatArena3D(dim, pos) {
        const res = { arena: "indoor", canFly: false, openSkyCount: 0, ceilClear: 0, clearHorizDirs: 0, safeOrbitR: 12 };
        if (!dim || !pos) return res;
        const fx = Math.floor(pos.x), fy = Math.floor(pos.y), fz = Math.floor(pos.z);

        // 1. Cek Langit 5-Titik (tengah + N/S/E/W radius 6 blok)
        const skyPts = [
            [fx, fz], [fx + 6, fz], [fx - 6, fz], [fx, fz + 6], [fx, fz - 6]
        ];
        let openSkyCount = 0;
        for (const [sx, sz] of skyPts) {
            if (this.hasOpenSkyAbove(dim, sx, fy + 1, sz, 28)) openSkyCount++;
        }
        res.openSkyCount = openSkyCount;
        res.ceilClear = this.getCeilingClearanceAbove(dim, fx, fy + 1, fz, 26);

        if (openSkyCount >= 4) {
            res.arena = "outdoor";
            res.canFly = true;
            res.clearHorizDirs = 8;
            res.safeOrbitR = 17.5;
            return res;
        }

        // 2. Di bawah atap/gua -> cek lebar ruang horizontal 8-arah pada ketinggian terbang (Y + 10)
        // Trial Chamber punya pilar/jembatan/dinding tak rata -> < 6 arah bersih -> KUNCI KE INDOOR!
        if (res.ceilClear < 18) return res;
        const scanOrigin = { x: pos.x, y: pos.y + Math.min(11, res.ceilClear - 4), z: pos.z };
        let clearDirs = 0;
        let minDist = 18;
        for (let i = 0; i < 8; i++) {
            const ang = (i * Math.PI) / 4;
            const dir = { x: Math.cos(ang), y: 0, z: Math.sin(ang) };
            try {
                const hit = dim.getBlockFromRay(scanOrigin, dir, {
                    maxDistance: 18,
                    includePassableBlocks: false,
                    includeLiquidBlocks: false
                });
                if (!hit?.block) {
                    clearDirs++;
                } else {
                    const hd = dist3(scanOrigin, hit.block.location);
                    if (hd >= 14) clearDirs++;
                    if (hd < minDist) minDist = hd;
                }
            } catch {}
        }
        res.clearHorizDirs = clearDirs;
        if (clearDirs >= 6) {
            res.arena = "mega_cavern";
            res.canFly = true;
            res.safeOrbitR = Math.min(16.0, Math.max(10.5, minDist - 3.0));
        }
        return res;
    },

    // VERIFIKASI "DI BAWAH ADA APA?" saat turun darurat dari atap gua/Trial Chamber -> hindari lava, jurang, & kepala Warden!
    beginVerifiedSafeLanding(dim, bLoc, threat = null, reason = "indoor_stuck") {
        if (!this.elytraActive) return;
        this.indoorFlightBlockedUntilTick = Main.currentTick + 400; // kunci Mode Adaptif Indoor 20 detik agar tidak terbang nabrak plafon lagi!
        this.cleanupTempFireworkCrossbow();

        // 1. Cek tepat di bawah Ahmad (scan 30 blok ke bawah)
        const fx = Math.floor(bLoc.x), fz = Math.floor(bLoc.z);
        let belowSafe = false;
        let belowY = null;
        try {
            for (let dy = 1; dy <= 30; dy++) {
                const ty = Math.floor(bLoc.y) - dy;
                const b = dim.getBlock({ x: fx, y: ty, z: fz });
                if (b && !b.isAir && (!this.isPassableBlock(b) || b.isLiquid)) {
                    belowY = ty + 1;
                    const bid = (b.typeId || "").toLowerCase();
                    if (!b.isLiquid && !bid.includes("lava") && !bid.includes("magma") && !bid.includes("fire")) {
                        belowSafe = true;
                    }
                    break;
                }
            }
        } catch {}

        // Cek apakah ada Warden / Ravager / Creeper tepat di bawah Ahmad (< 6.5m)
        if (belowSafe && belowY !== null) {
            const dropPt = { x: bLoc.x, y: belowY, z: bLoc.z };
            try {
                for (const e of dim.getEntities({ location: dropPt, maxDistance: 6.5 })) {
                    if (!e?.isValid || e.id === this.bot?.id) continue;
                    if (e.typeId === "minecraft:warden" || e.typeId === "minecraft:ravager" || e.typeId === "minecraft:creeper") {
                        belowSafe = false;
                        break;
                    }
                }
            } catch {}
        }

        // 2. Jika di bawah BAHAYA (lava / Warden / jurang) -> pakai Smart Ender Pearl langsung mendarat ke lantai aman jauh dari ancaman!
        if (!belowSafe) {
            const refLoc = { x: bLoc.x, y: belowY !== null ? belowY : bLoc.y, z: bLoc.z };
            const safePt = this.findSafeEnderPearlSpot(dim, refLoc, threat?.location || null, false);
            if (safePt) {
                try { this.bot.addEffect("slow_falling", 60, { amplifier: 0, showParticles: false }); } catch {}
                try { this.bot.addEffect("resistance", 40, { amplifier: 2, showParticles: false }); } catch {}
                this.abortElytraImmediate(400);
                try {
                    this.bot.teleport(safePt, { dimension: dim });
                    try { dim.playSound("mob.endermen.portal", safePt); } catch {}
                    try { dim.spawnParticle("minecraft:portal_directional", { x: safePt.x, y: safePt.y + 1.0, z: safePt.z }); } catch {}
                } catch {}
                this.notify("§d🟣 [Turun Aman Indoor] §5" + this.getBotName() + " §fberalih ke Mode Adaptif Indoor di lantai aman!");
                return;
            }
        }

        // 3. Di bawah aman -> aktifkan Slow Falling & turun mulus!
        try { this.bot.addEffect("slow_falling", 100, { amplifier: 0, showParticles: false }); } catch {}
        this.beginElytraLanding(reason);
    },

    canTriggerWardenGunship(dim, bLoc, boss) {
        if (!this.isOnline() || !this.wardenEmergencyFlight || this.skyRiderGhastActive || this.destrGhastActive) return false;
        if (this.bot.isInWater || this.isWaterAtOrBelow(dim, bLoc) || this.isDeepUnderwater(dim, bLoc)) return false;
        if (Main.currentTick < (this.skyRiderCooldownUntilTick || 0)) return false;
        if (Main.currentTick < (this.indoorFlightBlockedUntilTick || 0)) return false;
        if (!boss?.isValid) return false;
        if (boss.isInWater || this.isDeepUnderwater(dim, boss.location)) return false;
        const isWarden = boss.typeId === "minecraft:warden";
        const isWither = boss.typeId === "minecraft:wither";
        if (!isWarden && !isWither) return false;

        // VERIFIKASI VOLUME 3D: dilarang terbang di Trial Chamber / gua ber-atap sempit!
        const myArena = this.classifyCombatArena3D(dim, bLoc);
        if (!myArena.canFly) return false;
        const bossArena = this.classifyCombatArena3D(dim, boss.location);
        if (!bossArena.canFly) return false;
        return true;
    },

    startWardenGunship(dim, bLoc, boss) {
        return this.startSkyRiderCombat(dim, bLoc, boss, true);
    },

    // KHUSUS LAWAN WARDEN / WITHER (FASE 1): jika gerombolan (>= 2 Warden atau >= 3 musuh ngumpul) -> otomatis FIREWORK ROCKET AoE! Jika sendirian -> Trident/Panah Ajaib!
    fireMagicWardenArrow(dim, bLoc, boss) {
        if (!boss?.isValid || (boss.typeId !== "minecraft:warden" && boss.typeId !== "minecraft:wither")) return false;
        if (!this.hasClearArrowShot(dim, bLoc, boss)) return false;

        const cluster = this.countClusteredHostiles(dim, boss.location, 6.5);
        const useFireworkAoE = (boss.typeId === "minecraft:warden" && (cluster.wardens >= 2 || cluster.hostiles >= 3))
            || (boss.typeId === "minecraft:wither" && cluster.hostiles >= 3);
        this.lastBossShotWasAoE = useFireworkAoE;

        const eye = { x: bLoc.x, y: bLoc.y + 1.55, z: bLoc.z };
        const tLoc = boss.location;
        const speed = 3.5;

        const rawDx = tLoc.x - eye.x;
        const rawDz = tLoc.z - eye.z;
        const horiz = Math.hypot(rawDx, rawDz) || 1;
        const tFlight = Math.min(14, horiz / (speed * Math.max(0.84, 1 - horiz * 0.004)));

        let vx = 0, vy = 0, vz = 0;
        try {
            const vel = boss.getVelocity();
            if (vel) {
                vx = Number.isFinite(vel.x) ? vel.x : 0;
                vy = Number.isFinite(vel.y) ? vel.y : 0;
                vz = Number.isFinite(vel.z) ? vel.z : 0;
            }
        } catch {}

        const aimOffsetY = boss.typeId === "minecraft:wither" ? 1.8 : 1.55;
        const aimX = tLoc.x + vx * tFlight * 0.80;
        const aimZ = tLoc.z + vz * tFlight * 0.80;
        const gravityArc = 0.025 * tFlight * tFlight;
        const aimY = tLoc.y + aimOffsetY + vy * tFlight * 0.35 + gravityArc;

        const dx = aimX - eye.x;
        const dy = aimY - eye.y;
        const dz = aimZ - eye.z;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const uz = dz / len;

        const spawnPos = { x: eye.x + ux * 1.35, y: eye.y + uy * 1.35, z: eye.z + uz * 1.35 };
        let ent = null;
        let isTrident = false;

        // Coba spawn thrown_trident dulu untuk single-target; untuk Firework AoE langsung pakai proyektil roket!
        if (!useFireworkAoE && !this.tridentSpawnBlocked) {
            try {
                ent = dim.spawnEntity("minecraft:thrown_trident", spawnPos);
                isTrident = true;
            } catch {
                this.tridentSpawnBlocked = true;
            }
        }
        if (!ent) {
            try {
                ent = dim.spawnEntity("minecraft:arrow", spawnPos);
            } catch {
                return false;
            }
        }

        try {
            // Tag proyektil ajaib -> langsung dihapus begitu kena blok/musuh (0% bisa di-loot, 0 lag!)
            ent.addTag("ahmad_magic_proj");
            if (useFireworkAoE) {
                ent.addTag("ahmad_firework_aoe");
                ent.addTag("ahmad_firework_boss");
            }
            const proj = ent.getComponent("minecraft:projectile");
            if (proj) {
                proj.owner = this.bot;
                proj.shoot({ x: ux * speed, y: uy * speed, z: uz * speed });
                try { dim.playSound(useFireworkAoE ? "firework.launch" : (isTrident ? "item.trident.throw" : "random.bow"), bLoc); } catch {}
                try { dim.spawnParticle(useFireworkAoE ? "minecraft:basic_flame_particle" : "minecraft:critical_hit_emitter", spawnPos); } catch {}
                // Fallback auto-hapus 2.5 detik jika proyektil meleset ke langit
                system.runTimeout(() => {
                    try { if (ent?.isValid) ent.remove(); } catch {}
                }, 50);
                return true;
            }
            try { ent.remove(); } catch {}
        } catch {
            try { if (ent?.isValid) ent.remove(); } catch {}
        }
        return false;
    },

    isElytraUsable(item) {
        if (!item || item.typeId !== "minecraft:elytra") return false;
        try {
            const dur = item.getComponent("minecraft:durability");
            if (dur && dur.damage >= dur.maxDurability - 15) return false;
        } catch {}
        return true;
    },

    // Saat mode Elytra Combat ON ATAU Travel/Wingman ATAU Darurat Boss ATAU Destructive Jet aktif -> Elytra & Roket ∞ tersedia otomatis!
    getElytraFlightGear() {
        if (!this.isOnline() || (!this.elytraCombatEnabled && !this.elytraWardenMode && !this.elytraDestructiveMode && !this.destructiveModeEnabled && !this.elytraTravelMode)) return null;
        const eq = this.bot.getComponent("minecraft:equippable");
        if (!eq) return null;
        let elytraEquipped = false;
        try {
            const chest = eq.getEquipment(EquipmentSlot.Chest);
            if (this.isElytraUsable(chest)) elytraEquipped = true;
        } catch {}
        return { elytraEquipped, rocketCount: 999 };
    },

    // Firework Rocket tak terbatas (untuk Elytra Combat, Travel Cruise, Darurat Boss, & Mode Destructive Jet!)
    consumeOneRocket() {
        return !!(this.elytraCombatEnabled || this.elytraWardenMode || this.elytraDestructiveMode || this.destructiveModeEnabled || this.elytraTravelMode);
    },

    // Mode Elytra dihapus total & digantikan Tactical Sky-Rider Happy Ghast -> blokir swap Elytra selamanya!
    swapToElytra() {
        return false;
    },

    // Setelah mendarat: pasang kembali Chestplate asli (dan hapus Elytra sementara jika tadi dimunculkan otomatis agar tas tetap rapi!)
    restoreChestplateFromElytra() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        const eq = this.bot?.getComponent("minecraft:equippable");
        if (!container || !eq) return false;
        try {
            const current = eq.getEquipment(EquipmentSlot.Chest);
            if (!current || current.typeId !== "minecraft:elytra") return false;

            if (this.savedChestplateBeforeElytra) {
                eq.setEquipment(EquipmentSlot.Chest, this.savedChestplateBeforeElytra);
                this.savedChestplateBeforeElytra = null;
                this.elytraWasSummoned = false;
                try { this.bot.dimension.playSound("armor.equip_generic", this.bot.location); } catch {}
                return true;
            }

            let bestIdx = -1;
            let bestRank = 0;
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (!it || !it.typeId.toLowerCase().endsWith("_chestplate")) continue;
                const r = this.getArmorRank(it.typeId);
                if (r > bestRank) { bestRank = r; bestIdx = i; }
            }
            if (bestIdx >= 0) {
                const plate = container.getItem(bestIdx);
                eq.setEquipment(EquipmentSlot.Chest, plate);
                container.setItem(bestIdx, this.elytraWasSummoned ? undefined : current);
                this.elytraWasSummoned = false;
                try { this.bot.dimension.playSound("armor.equip_generic", this.bot.location); } catch {}
                return true;
            }
            if (this.elytraWasSummoned) {
                eq.setEquipment(EquipmentSlot.Chest, undefined);
                this.elytraWasSummoned = false;
                return true;
            }
        } catch {}
        return false;
    },

    // Hitung ketinggian Ahmad di atas permukaan tanah/air terdekat (pakai getTopmostBlock agar akurat walau sangat tinggi!)
    getHeightAboveGround(dim, bLoc) {
        const fx = Math.floor(bLoc.x);
        const fy = Math.floor(bLoc.y);
        const fz = Math.floor(bLoc.z);
        try {
            // Cek dulu 12 blok tepat di bawah (untuk kasus di bawah atap/pohon)
            for (let dy = 1; dy <= 12; dy++) {
                const b = dim.getBlock({ x: fx, y: fy - dy, z: fz });
                if (b && !b.isAir && (!this.isPassableBlock(b) || b.isLiquid)) {
                    return Math.max(0, bLoc.y - (fy - dy + 1));
                }
            }
            const top = dim.getTopmostBlock({ x: fx, z: fz });
            if (top && top.y < fy) {
                return Math.max(0, bLoc.y - (top.y + 1));
            }
        } catch {}
        return 28;
    },

    getGroundYAt(dim, x, z, fallbackY = 64) {
        const fx = Math.floor(x);
        const fz = Math.floor(z);
        const dimId = dim?.id || "minecraft:overworld";
        // FAILSAFE NETHER: jangan pakai getTopmostBlock() karena selalu kena atap Bedrock Y:127! Scan ke bawah dari ketinggian aman!
        if (dimId === "minecraft:the_nether") {
            const startY = Math.min(118, Math.max(24, Math.floor(Number.isFinite(fallbackY) ? fallbackY : 64) + 12));
            try {
                for (let y = startY; y >= 5; y--) {
                    const b = dim.getBlock({ x: fx, y, z: fz });
                    if (b && !b.isAir && (!this.isPassableBlock(b) || b.isLiquid)) {
                        return y + 1;
                    }
                }
            } catch {}
            return Math.max(10, Math.min(112, Number.isFinite(fallbackY) ? fallbackY : 50));
        }
        try {
            const top = dim.getTopmostBlock({ x: fx, z: fz });
            if (top && typeof top.y === "number" && top.y < 312 && top.y > -64) return top.y + 1;
        } catch {}
        return Math.max(-55, Math.min(260, Number.isFinite(fallbackY) ? fallbackY : 64));
    },

    // Cek apakah ada dinding/pohon padat dalam jarak pendek di depan arah terbang (anti tabrak kinetic energy!)
    hasFlightObstacleAhead(dim, bLoc, dirX, dirY, dirZ, maxDist = 3.2) {
        try {
            const eye = { x: bLoc.x, y: bLoc.y + 1.0, z: bLoc.z };
            const len = Math.sqrt(dirX * dirX + dirY * dirY + dirZ * dirZ) || 1;
            const hit = dim.getBlockFromRay(eye, { x: dirX / len, y: dirY / len, z: dirZ / len }, {
                maxDistance: maxDist,
                includePassableBlocks: false,
                includeLiquidBlocks: true
            });
            return !!hit?.block;
        } catch {
            return false;
        }
    },

    // Cek apakah jalur tukik dari udara ke target bersih dari kanopi pohon/bukit
    hasClearDiveLine(dim, bLoc, target) {
        if (!target?.isValid) return false;
        try {
            const from = { x: bLoc.x, y: bLoc.y + 0.8, z: bLoc.z };
            const to = { x: target.location.x, y: target.location.y + 1.1, z: target.location.z };
            const dx = to.x - from.x;
            const dy = to.y - from.y;
            const dz = to.z - from.z;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (d < 2.0) return true;
            const hit = dim.getBlockFromRay(from, { x: dx / d, y: dy / d, z: dz / d }, {
                maxDistance: Math.max(1, d - 1.2),
                includePassableBlocks: false,
                includeLiquidBlocks: false
            });
            return !hit?.block;
        } catch {
            return false;
        }
    },

    // Kemudikan arah hidung + PD Velocity Stabilizer + Yaw/Pitch LERP Smoothing (anti glitch, anti gergaji naik-turun, anti stall!)
    steerElytraAlong(dirX, dirY, dirZ, horizForce, vertForce, skipRotation = false, isDive = false) {
        const horiz = Math.hypot(dirX, dirZ) || 0.0001;
        // 1. Selalu kunci status glide selama berada di udara (termasuk saat bidik Crossbow agar tidak berdiri miring di langit!)
        try {
            if (!this.bot.isGliding && !this.bot.isOnGround) this.bot.glide();
        } catch {}

        // 2. Smooth Yaw & Pitch (LERP) + batas pitch anti-stall (-28..+26 saat terbang normal, -35..+56 saat tukik)
        if (!skipRotation) {
            const targetYaw = Math.atan2(-dirX, dirZ) * (180 / Math.PI);
            const rawPitch = -Math.atan2(dirY, horiz) * (180 / Math.PI);
            const targetPitch = isDive
                ? Math.max(-35, Math.min(56, rawPitch))
                : Math.max(-28, Math.min(26, rawPitch));
            let curYaw = this.elytraLastYaw;
            let curPitch = this.elytraLastPitch;
            if (typeof curYaw !== "number" || typeof curPitch !== "number") {
                try {
                    const r = this.bot.getRotation();
                    curYaw = r?.y ?? targetYaw;
                    curPitch = r?.x ?? targetPitch;
                } catch {
                    curYaw = targetYaw;
                    curPitch = targetPitch;
                }
            }
            const dYaw = ((targetYaw - curYaw + 540) % 360) - 180;
            const dPitch = targetPitch - curPitch;
            const maxYaw = isDive ? 34 : 22;
            const maxPitch = isDive ? 22 : 12;
            const nextYaw = curYaw + Math.max(-maxYaw, Math.min(maxYaw, dYaw));
            const nextPitch = curPitch + Math.max(-maxPitch, Math.min(maxPitch, dPitch));
            this.elytraLastYaw = nextYaw;
            this.elytraLastPitch = nextPitch;
            try { this.bot.setRotation({ x: nextPitch, y: nextYaw }); } catch {}
        }

        // 3. PD Velocity Blend: haluskan perubahan arah horizontal & redam lonjakan vertikal agar meluncur rata tanpa getar!
        try {
            const nx = dirX / horiz;
            const nz = dirZ / horiz;
            let cvx = 0, cvy = 0, cvz = 0;
            try {
                const v = this.bot.getVelocity();
                if (v) {
                    cvx = Number.isFinite(v.x) ? v.x : 0;
                    cvy = Number.isFinite(v.y) ? v.y : 0;
                    cvz = Number.isFinite(v.z) ? v.z : 0;
                }
            } catch {}
            const blend = isDive ? 0.68 : (horizForce > 1.0 ? 0.72 : 0.48);
            const outX = cvx * (1 - blend) + (nx * horizForce) * blend;
            const outZ = cvz * (1 - blend) + (nz * horizForce) * blend;
            const dampY = isDive ? 0.08 : (horizForce > 1.0 ? 0.14 : 0.24);
            const outY = Math.max(-0.82, Math.min(0.92, vertForce - cvy * dampY));
            this.bot.applyKnockback({ x: outX, z: outZ }, outY);
        } catch {}
    },

    // Siapkan Diamond Spear untuk Mode Tawon ("Sengatan Tawon" — reach 5.4m + damage skala kecepatan tukik!), fallback Pedang Sayap
    ensureModeTawonSpearSlot() {
        this.cleanupTempFireworkCrossbow();
        this.cleanupTempFlightRocket();
        const sp = this.ensureTempSpearSlot();
        if (sp >= 0) return sp;
        return this.ensureTempElytraSwordSlot();
    },

    // =========================================================================
    // ROKET TERBANG ASLI FLIGHT DURATION 2 (ahmad:flight_fw, 0% ledakan, auto-muncul & auto-bersih!)
    // =========================================================================
    getFlightRocketStack(dim, bLoc) {
        if (this.cachedFlightRocket) {
            try { return this.cachedFlightRocket.clone(); } catch { this.cachedFlightRocket = null; }
        }
        if (!this.flightFwStructFailed && dim && bLoc) {
            try {
                const placePos = {
                    x: Math.floor(bLoc.x),
                    y: Math.min(310, Math.max(-58, Math.floor(bLoc.y) + 2)),
                    z: Math.floor(bLoc.z)
                };
                const beforeIds = new Set();
                for (const e of dim.getEntities({ type: "minecraft:item", location: placePos, maxDistance: 5 })) {
                    beforeIds.add(e.id);
                }
                try {
                    world.structureManager.place("ahmad:flight_fw", dim, placePos, {
                        includeBlocks: false,
                        includeEntities: true
                    });
                } catch {
                    dim.runCommand("structure load ahmad:flight_fw " + placePos.x + " " + placePos.y + " " + placePos.z);
                }
                for (const e of dim.getEntities({ type: "minecraft:item", location: placePos, maxDistance: 5 })) {
                    if (beforeIds.has(e.id)) continue;
                    const st = e.getComponent("minecraft:item")?.itemStack;
                    if (st && st.typeId === "minecraft:firework_rocket") {
                        const cloned = st.clone();
                        this.cachedFlightRocket = cloned;
                        try { e.remove(); } catch {}
                        console.warn("[ElytraCombat] Loaded Flight-2 Plain Firework Rocket (ahmad:flight_fw)!");
                        return cloned.clone();
                    }
                }
            } catch (err) {
                console.warn("[ElytraCombat] ahmad:flight_fw load failed:", err);
                this.flightFwStructFailed = true;
            }
        }
        try {
            const fallback = new ItemStack("minecraft:firework_rocket", 16);
            fallback.nameTag = TEMP_FLIGHT_ROCKET_NAME;
            return fallback;
        } catch {
            return null;
        }
    },

    ensureFlightRocketSlot(dim = null, bLoc = null) {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return -1;
        const dUse = dim || this.bot?.dimension || overworld;
        const lUse = bLoc || this.bot?.location;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && it.typeId === "minecraft:firework_rocket" && it.nameTag === TEMP_FLIGHT_ROCKET_NAME) {
                if (it.amount < 8) {
                    const refill = this.getFlightRocketStack(dUse, lUse);
                    if (refill) try { container.setItem(i, refill); } catch {}
                }
                if (i < 9) {
                    if (this.bot.selectedSlotIndex !== i) this.bot.selectedSlotIndex = i;
                    return i;
                }
                const dst = this.pickFreshHotbarSlot(container, 1);
                const sDst = container.getItem(dst);
                const fresh = container.getItem(i);
                container.setItem(dst, fresh);
                container.setItem(i, sDst || undefined);
                this.refreshHeldSlotVisual(dst, fresh);
                return dst;
            }
        }
        const rocket = this.getFlightRocketStack(dUse, lUse);
        if (!rocket) return -1;
        const targetSlot = this.pickFreshHotbarSlot(container, 1);
        const oldAt = container.getItem(targetSlot);
        if (oldAt) {
            let freeBag = -1;
            for (let i = 9; i < container.size; i++) {
                if (!container.getItem(i)) { freeBag = i; break; }
            }
            if (freeBag >= 0) container.setItem(freeBag, oldAt);
            else this.savedItemBeforeFlightRocket = oldAt;
        }
        try {
            container.setItem(targetSlot, rocket);
            this.refreshHeldSlotVisual(targetSlot, rocket);
            return targetSlot;
        } catch {
            return -1;
        }
    },

    cleanupTempFlightRocket() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return;
        try {
            let restored = false;
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && it.nameTag === TEMP_FLIGHT_ROCKET_NAME) {
                    if (!restored && this.savedItemBeforeFlightRocket) {
                        container.setItem(i, this.savedItemBeforeFlightRocket);
                        this.savedItemBeforeFlightRocket = null;
                        restored = true;
                    } else {
                        container.setItem(i, undefined);
                    }
                }
            }
            if (this.savedItemBeforeFlightRocket) {
                container.addItem(this.savedItemBeforeFlightRocket);
                this.savedItemBeforeFlightRocket = null;
            }
        } catch {}
    },

    // Pastikan pose glide() TERKUNCI (Bedrock SimulatedPlayer wajib !isOnGround & vy < 0 agar glide() return true!)
    ensureSimulatedGlideLocked() {
        if (!this.isOnline() || this.bot.isOnGround) return false;
        if (this.bot.isGliding) return true;
        try {
            if (this.bot.glide()) return true;
        } catch {}
        // Jika ditolak karena vy >= 0 -> beri sedikit turun (-0.08) lalu panggil glide() di tick berikutnya!
        try {
            const v = this.bot.getVelocity();
            if (v && v.y >= -0.02) {
                this.bot.applyKnockback({ x: v.x || 0, z: v.z || 0 }, -0.08);
            }
            return !!this.bot.glide();
        } catch {
            return false;
        }
    },

    // Nyalakan minecraft:firework_rocket Flight Duration 2 ASLI lewat useItemInSlot()!
    fireNativeElytraRocket(dim, bLoc) {
        if (!this.isOnline() || !this.elytraActive) return false;
        const rSlot = this.ensureFlightRocketSlot(dim, bLoc);
        if (rSlot < 0) return false;
        this.lastNativeRocketTick = Main.currentTick;
        try {
            if (this.bot.selectedSlotIndex !== rSlot) this.bot.selectedSlotIndex = rSlot;
            this.ensureSimulatedGlideLocked();
            this.bot.useItemInSlot(rSlot);
            system.runTimeout(() => {
                try { if (this.isOnline()) this.bot.stopUsingItem(); } catch {}
            }, 1);
            return true;
        } catch {
            return false;
        }
    },

    // Kemudi meluncur NATIVE ELYTRA (setRotation halus + kunci glide() saat vy < 0!)
    steerElytraNativeGlide(dirX, dirY, dirZ) {
        const horiz = Math.hypot(dirX, dirZ) || 0.0001;
        const targetYaw = Math.atan2(-dirX, dirZ) * (180 / Math.PI);
        const rawPitch = -Math.atan2(dirY, horiz) * (180 / Math.PI);
        const targetPitch = Math.max(-38, Math.min(35, rawPitch));
        let curYaw = this.elytraLastYaw;
        let curPitch = this.elytraLastPitch;
        if (typeof curYaw !== "number" || typeof curPitch !== "number") {
            try {
                const r = this.bot.getRotation();
                curYaw = r?.y ?? targetYaw;
                curPitch = r?.x ?? targetPitch;
            } catch {
                curYaw = targetYaw;
                curPitch = targetPitch;
            }
        }
        const dYaw = ((targetYaw - curYaw + 540) % 360) - 180;
        const dPitch = targetPitch - curPitch;
        const nextYaw = curYaw + Math.max(-24, Math.min(24, dYaw));
        const nextPitch = curPitch + Math.max(-14, Math.min(14, dPitch));
        this.elytraLastYaw = nextYaw;
        this.elytraLastPitch = nextPitch;
        try { this.bot.setRotation({ x: nextPitch, y: nextYaw }); } catch {}
        this.ensureSimulatedGlideLocked();
    },

    // Eksekusi Tusukan Spear Kecepatan Tinggi Mode Tawon ("Sengatan Tawon")!
    executeElytraSpearStrike(dim, target, isBossDive = false) {
        if (!this.isOnline() || !target?.isValid) return false;
        const tLoc = target.location;
        try {
            this.ensureModeTawonSpearSlot();
            this.bot.lookAtEntity(target);
            this.bot.attackEntity(target);
            this.lastCombatTick = Main.currentTick;
            // Bonus damage kinetik Spear berbasis kecepatan tukik Elytra!
            let spd = 0.75;
            try {
                const v = this.bot.getVelocity();
                if (v) spd = Math.hypot(v.x || 0, v.y || 0, v.z || 0);
            } catch {}
            const kineticDmg = Math.min(isBossDive ? 14 : 11, Math.max(4, Math.round(spd * 8.5)));
            try { target.applyDamage(kineticDmg, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
            try { dim.playSound("item.trident.hit", tLoc); } catch {}
            try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: tLoc.x, y: tLoc.y + 1.0, z: tLoc.z }); } catch {}
            try { dim.spawnParticle("minecraft:basic_flame_particle", { x: tLoc.x, y: tLoc.y + 1.0, z: tLoc.z }); } catch {}
            if (target.typeId !== "minecraft:wither" && target.typeId !== "minecraft:warden") {
                const dx = tLoc.x - this.bot.location.x;
                const dz = tLoc.z - this.bot.location.z;
                const h = Math.hypot(dx, dz) || 1;
                try { target.applyKnockback({ x: (dx / h) * 0.58, z: (dz / h) * 0.58 }, 0.28); } catch {}
            }
            this.triggerDiveSweepingShockwave(dim, tLoc, target, isBossDive);
            return true;
        } catch {
            return false;
        }
    },

    shouldStartElytraCombat(dim, bLoc, target, d, hostileCount) {
        return this.shouldStartSkyRiderCombat(dim, bLoc, target, d, hostileCount);
    },

    startElytraCombat(dim, bLoc, target) {
        return this.startSkyRiderCombat(dim, bLoc, target, false);
    },

    pickNextElytraTarget(dim, bLoc) {
        try {
            const nearby = dim.getEntities({ location: bLoc, maxDistance: 28 });
            let best = null;
            let bestD = Infinity;
            for (const e of nearby) {
                if (!e?.isValid || e.id === this.bot.id) continue;
                const allowWardenAggr = this.combatStance === "agresif" || this.combatStance === "nightmare";
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip" || (e.typeId === "minecraft:warden" && !allowWardenAggr)) continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                if (!this.isDynamicHostileEntity(e, allowWardenAggr)) continue;
                if (this.isEntityBlacklisted(e.id)) continue;
                const ex = Math.floor(e.location.x), ey = Math.floor(e.location.y), ez = Math.floor(e.location.z);
                if (!this.hasOpenSkyAbove(dim, ex, ey + 1, ez, 14)) continue;
                // Abaikan Phantom/mob terbang yang terlalu tinggi (> +18 blok di atas tanah) agar tetap fokus menyambar musuh di bawah!
                const eGround = this.getGroundYAt(dim, ex, ez, Math.floor(bLoc.y));
                if (e.location.y > eGround + 18) continue;
                const d = dist3(bLoc, e.location);
                if (d < bestD) { bestD = d; best = e; }
            }
            return best;
        } catch {
            return null;
        }
    },

    beginElytraLanding(reason = "done") {
        if (this.skyRiderGhastActive) {
            this.beginSkyRiderLanding(reason);
        }
        this.elytraActive = false;
    },

    abortElytraImmediate(cooldownTicks = 80) {
        if (this.skyRiderGhastActive || this.skyRiderMaceDiveActive) {
            this.stopSkyRiderGhast(cooldownTicks, "abort");
        }
        this.elytraActive = false;
        this.elytraWardenMode = false;
        this.elytraDestructiveMode = false;
        this.elytraTravelMode = false;
        this.elytraPhase = null;
        this.elytraTarget = null;
        this.cleanupTempElytraSword();
        this.cleanupTempFlightRocket();
        if (!this.cavalryActive) this.cleanupTempSpear();
        this.cleanupTempFireworkCrossbow();
    },

    // =========================================================================
    // HAPPY GHAST WIND-CHARGE & 20Hz KINEMATIC TRAVEL / WINGMAN / PULANG BERSAMA
    // (0% Resource Pack, 0% tali putus, 4 kursi co-op, kecepatan 1.35–2.25 blok/tick!)
    // =========================================================================
    cleanupStrayTravelGhasts(dim = null) {
        const dUse = dim || this.bot?.dimension || overworld;
        const myTag = this.getEntityTag("travel_ghast");
        try {
            for (const e of dUse.getEntities({ tags: [myTag] })) {
                if (!e?.isValid) continue;
                if (this.ghastTravelActive && this.travelGhast?.isValid && e.id === this.travelGhast.id) continue;
                try { e.getComponent("minecraft:rideable")?.ejectRiders(); } catch {}
                try { e.remove(); } catch {}
            }
        } catch {}
    },

    ensureTempHarnessSlot(harnessId = "minecraft:purple_harness") {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return -1;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && it.typeId === harnessId) {
                if (i < 9) {
                    if (this.bot.selectedSlotIndex !== i) this.bot.selectedSlotIndex = i;
                    return i;
                }
                const dst = this.pickFreshHotbarSlot(container, 1);
                const sDst = container.getItem(dst);
                container.setItem(dst, it);
                container.setItem(i, sDst || undefined);
                this.refreshHeldSlotVisual(dst, it);
                return dst;
            }
        }
        try {
            const harness = new ItemStack(harnessId, 1);
            const targetSlot = this.pickFreshHotbarSlot(container, 1);
            const oldAt = container.getItem(targetSlot);
            if (oldAt) {
                let freeBag = -1;
                for (let i = 9; i < container.size; i++) {
                    if (!container.getItem(i)) { freeBag = i; break; }
                }
                if (freeBag >= 0) container.setItem(freeBag, oldAt);
                else this.savedItemBeforeHarness = oldAt;
            }
            container.setItem(targetSlot, harness);
            this.refreshHeldSlotVisual(targetSlot, harness);
            return targetSlot;
        } catch {
            return -1;
        }
    },

    cleanupTempHarness() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return;
        try {
            let restored = false;
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && (it.typeId === "minecraft:purple_harness" || it.typeId === "minecraft:red_harness" || it.typeId === "minecraft:blue_harness")) {
                    if (!restored && this.savedItemBeforeHarness) {
                        container.setItem(i, this.savedItemBeforeHarness);
                        this.savedItemBeforeHarness = null;
                        restored = true;
                    } else {
                        container.setItem(i, undefined);
                    }
                }
            }
            if (this.savedItemBeforeHarness) {
                container.addItem(this.savedItemBeforeHarness);
                this.savedItemBeforeHarness = null;
            }
        } catch {}
    },

    spawnHarnessedHappyGhast(dim, spawnPos, opts = null) {
        const isTravel = !opts?.tag;
        const tag = opts?.tag || this.getEntityTag("travel_ghast");
        const baseTag = opts?.baseTag || (isTravel ? TRAVEL_GHAST_TAG : "");
        const harnessId = opts?.harnessId || "minecraft:purple_harness";
        const nameTag = opts?.nameTag || ("§5Ghast Awan " + this.getBotName());
        const combatVulnerable = !!opts?.combatVulnerable;
        if (isTravel) this.cleanupStrayTravelGhasts(dim);
        else if (baseTag === "ahmad_destr_ghast" && this.cleanupStrayDestrGhasts) this.cleanupStrayDestrGhasts(dim);
        let ghast = null;
        try {
            const safePos = { x: spawnPos.x, y: Math.min(305, Math.max(-50, spawnPos.y)), z: spawnPos.z };
            ghast = dim.spawnEntity("minecraft:happy_ghast", safePos);
        } catch (err) {
            console.warn("[GhastTravel] spawn minecraft:happy_ghast failed:", err);
            return null;
        }
        if (!ghast?.isValid) return null;
        try {
            ghast.addTag(tag);
            if (baseTag && baseTag !== tag) ghast.addTag(baseTag);
            ghast.addTag(this.getOwnerTag());
            ghast.nameTag = nameTag;
            // Ghast Travel = Tank Kebal (Res V + Reg III); Ghast Tempur NIGHTMARE = Realistis (Res II + Reg I -> bisa ditembak jatuh untuk memicu Dead Boom + Mace Drop!)
            try { ghast.addEffect("resistance", 12000, { amplifier: combatVulnerable ? 1 : 4, showParticles: false }); } catch {}
            try { ghast.addEffect("regeneration", 12000, { amplifier: combatVulnerable ? 0 : 2, showParticles: false }); } catch {}
            try { ghast.addEffect("fire_resistance", 12000, { amplifier: 0, showParticles: false }); } catch {}

            const hSlot = this.ensureTempHarnessSlot(harnessId);
            if (hSlot >= 0) {
                try { if (this.bot.selectedSlotIndex !== hSlot) this.bot.selectedSlotIndex = hSlot; } catch {}
                try { this.bot.interactWithEntity(ghast); } catch {}
            }
            try { ghast.triggerEvent("minecraft:on_harnessed"); } catch {}
            try { dim.spawnParticle("minecraft:campfire_smoke_particle", { x: spawnPos.x, y: spawnPos.y + 1.5, z: spawnPos.z }); } catch {}
            return ghast;
        } catch (err) {
            console.warn("[GhastTravel] setup error:", err);
            try { if (ghast?.isValid) ghast.remove(); } catch {}
            this.cleanupTempHarness();
            return null;
        }
    },

    stopGhastTravel(cooldownTicks = 60, reason = "done") {
        if (!this.ghastTravelActive && !this.travelGhast) return;
        const dim = this.bot?.dimension || overworld;
        const ghast = this.travelGhast;
        const trackedHumans = this.ghastTrackedHumans;
        this.ghastTravelActive = false;
        this.travelGhast = null;
        this.ghastTravelPhase = null;
        this.ghastTravelDest = null;
        this.ghastEscortPlayer = null;
        this.ghastBoardingPlayer = null;
        this.ghastHasHumanPassenger = false;
        this.ghastTrackedHumans = null;
        this.ghastKinVel = null;
        this.ghastLastYaw = null;
        this.ghastAvoidUntilTick = 0;
        this.ghastAvoidDir = null;
        this.ghastCooldownUntilTick = Main.currentTick + cooldownTicks;

        // Lindungi semua player penumpang yang tercatat (termasuk jika Ghast mati mendadak & getRiders sudah kosong!) -> 0% mati jatuh!
        if (trackedHumans) {
            for (const hp of trackedHumans.values()) {
                if (!hp?.isValid) continue;
                try { hp.addEffect("slow_falling", 120, { amplifier: 0, showParticles: false }); } catch {}
                try { hp.addEffect("resistance", 60, { amplifier: 3, showParticles: false }); } catch {}
            }
        }
        try {
            if (ghast?.isValid) {
                const gLoc = ghast.location;
                try {
                    const rideable = ghast.getComponent("minecraft:rideable");
                    const riders = rideable?.getRiders?.() || [];
                    for (const r of riders) {
                        if (!r?.isValid) continue;
                        try { r.addEffect("slow_falling", 120, { amplifier: 0, showParticles: false }); } catch {}
                        try { r.addEffect("resistance", 60, { amplifier: 3, showParticles: false }); } catch {}
                    }
                    rideable?.ejectRiders();
                } catch {}
                try { dim.spawnParticle("minecraft:campfire_smoke_particle", { x: gLoc.x, y: gLoc.y + 1.5, z: gLoc.z }); } catch {}
                try { ghast.remove(); } catch {}
            }
        } catch {}
        this.cleanupTempHarness();
        try {
            const curRot = this.bot?.getRotation?.();
            if (curRot) this.bot.setRotation({ x: 0, y: curRot.y || 0 });
        } catch {}
        try { this.bot?.addEffect("slow_falling", 60, { amplifier: 0, showParticles: false }); } catch {}
        try { this.bot?.stopMoving(); } catch {}
    },

    findNearestHumanPlayer(dim, pos, maxDist = 28) {
        if (!dim || !pos) return null;
        let best = null;
        let bestD = maxDist;
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || p.id === this.bot?.id || p.name === this.getBotName()) continue;
                if (p.dimension?.id && dim.id && p.dimension.id !== dim.id) continue;
                const d = dist3(pos, p.location);
                if (d <= bestD) { bestD = d; best = p; }
            }
        } catch {}
        return best;
    },

    startGhastTravelTo(dim, bLoc, destX, destY, destZ, label = "tujuan", escortPlayer = null, allowCoopBoarding = false, skipWindLaunch = false) {
        if (this.isSubsystemTripped?.("air")) return false;
        if (!this.isOnline() || this.ghastTravelActive || this.elytraActive || this.destrGhastActive
            || this.destrFreefallMaceActive || this.cavalryActive || this.travelHorseActive || this.rageMaceDiveActive) return false;
        if (this.bot.isInWater || this.isDeepUnderwater(dim, bLoc) || this.eatingFoodId) return false;
        if (escortPlayer?.isValid && (escortPlayer.isInWater || this.isDeepUnderwater(dim, escortPlayer.location))) return false;
        if (Main.currentTick < (this.ghastCooldownUntilTick || 0)) return false;
        if (Main.currentTick < (this.indoorFlightBlockedUntilTick || 0)) return false;

        const bx = Math.floor(bLoc.x), by = Math.floor(bLoc.y), bz = Math.floor(bLoc.z);
        let skyOk = this.hasOpenSkyAbove(dim, bx, by + 1, bz, 12) || this.getCeilingClearanceAbove(dim, bx, by + 1, bz, 16) >= 14;
        if (!skyOk) {
            for (const [ox, oz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
                if (this.hasOpenSkyAbove(dim, bx + ox, by + 1, bz + oz, 12)) { skyOk = true; break; }
            }
        }
        if (!skyOk) return false;

        // Verify horizontal clearance at launch height (y + 4.5) so fences/porch walls do not block takeoff, while narrow deep ravines and caves still stay blocked.
        let clearCardinals = 0;
        const scanOrigin = { x: bLoc.x, y: bLoc.y + 4.5, z: bLoc.z };
        for (const dir of [{ x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }]) {
            try {
                const hit = dim.getBlockFromRay(scanOrigin, dir, { maxDistance: 3.0, includePassableBlocks: false, includeLiquidBlocks: false });
                if (!hit?.block) clearCardinals++;
            } catch {
                clearCardinals++;
            }
        }
        if (clearCardinals < 2) {
            this.ghastCooldownUntilTick = Main.currentTick + 40;
            return false;
        }

        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        try { this.bot.removeEffect("slow_falling"); } catch {}
        try { this.bot.addEffect("resistance", 60, { amplifier: 3, showParticles: false }); } catch {}

        this.ghastTravelActive = true;
        this.travelGhast = null;
        this.ghastTravelDest = { x: destX, y: destY ?? 64, z: destZ, label };
        this.ghastEscortPlayer = escortPlayer || null;
        const isCoopEligibleMode = this.mode === "go_home" || this.mode === "find_structure" || this.mode === "goto";
        this.ghastBoardingPlayer = (!escortPlayer && (allowCoopBoarding || isCoopEligibleMode))
            ? this.findNearestHumanPlayer(dim, bLoc, 28)
            : null;
        this.ghastHasHumanPassenger = false;
        this.ghastTrackedHumans = new Map();
        this.ghastTravelPhaseStartTick = Main.currentTick;
        this.ghastKinVel = null;
        this.ghastLastYaw = this.normalizeYawDeg(Math.atan2(-(destX - bLoc.x), destZ - bLoc.z) * (180 / Math.PI));
        this.ghastAvoidUntilTick = 0;
        this.ghastAvoidDir = null;
        this.ghastCruiseLastDist = Math.hypot(destX - bLoc.x, destZ - bLoc.z);
        this.ghastCruiseLastProgTick = Main.currentTick;
        this.ghastPlayerGroundTicks = 0;
        this.ghastLandingWaitTicks = 0;
        this.ghastLandingAnnounced = false;
        this.lastGhastDiagTick = 0;

        if (skipWindLaunch) {
            const gSpawn = { x: bLoc.x, y: Math.min(305, Math.max(-50, bLoc.y - 1.2)), z: bLoc.z };
            const ghast = this.spawnHarnessedHappyGhast(dim, gSpawn);
            if (!ghast) {
                this.ghastTravelActive = false;
                this.ghastCooldownUntilTick = Main.currentTick + 100;
                return false;
            }
            this.travelGhast = ghast;
            this.ghastTravelPhase = "mounting";
            this.ghastTravelPhaseStartTick = Main.currentTick;
            this.lastActionLabel = "ghast_mounting";
            return true;
        }

        // FASE 1 SINEMATIK: Lompat + Wind Charge Burst ke atas, lalu di puncak lonjakan Summon & Naik Happy Ghast!
        this.ghastTravelPhase = "wind_launch";
        this.lastActionLabel = "ghast_wind_launch";
        try {
            this.bot.jump();
            this.bot.applyKnockback({ x: 0, z: 0 }, 0.72);
            try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
                try { dim.playSound("wind_charge.burst", bLoc); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.2, z: bLoc.z }); } catch {}
        } catch {}
        return true;
    },

    normalizeYawDeg(yaw) {
        const y = ((yaw + 180) % 360 + 360) % 360 - 180;
        return Number.isFinite(y) ? y : 0;
    },

    // Sinkronkan kepala Ahmad di atas Happy Ghast secara HALUS (anti glitch/kedut!):
    // HANYA panggil setRotation jika pitch melenceng > 4° atau yaw melenceng >= 8° (0 spam paket 10Hz saat terbang lurus!)
    syncMountedGhastHead(targetYaw, force = false) {
        if (!this.isOnline()) return;
        const yaw = this.normalizeYawDeg(targetYaw);
        try {
            if (!force) {
                const cur = this.bot.getRotation?.();
                if (cur && Number.isFinite(cur.x) && Number.isFinite(cur.y)) {
                    const pitchDrift = Math.abs(cur.x);
                    const yawDrift = Math.abs(((yaw - cur.y + 540) % 360) - 180);
                    if (pitchDrift <= 4 && yawDrift < 8) return;
                }
            }
            this.bot.setRotation({ x: 0, y: yaw });
        } catch {}
    },

    stepKinematicGhastFlight(dim, ghast, targetPos, desiredSpd, maxSpd, isWingman = false, playerVel = null) {
        const gLoc = ghast.location;
        const dx0 = targetPos.x - gLoc.x;
        const dy0 = targetPos.y - gLoc.y;
        const dz0 = targetPos.z - gLoc.z;
        const hDist = Math.hypot(dx0, dz0) || 0.0001;
        let ux = dx0 / hDist;
        let uz = dz0 / hDist;

        // 1. Sensor medan 3-titik ke depan (+8m, +18m, +28m untuk travel; +5m, +12m untuk wingman) dengan clearance lega 4x4 untuk Happy Ghast!
        const groundHere = this.getGroundYAt(dim, gLoc.x, gLoc.z, gLoc.y - 6);
        let maxGroundAhead = groundHere;
        const probes = isWingman ? [5, 12] : [8, 18, 28];
        for (const pr of probes) {
            const g = this.getGroundYAt(dim, gLoc.x + ux * pr, gLoc.z + uz * pr, groundHere);
            if (g > maxGroundAhead) maxGroundAhead = g;
        }
        const maxCeilLimit = (dim?.id === "minecraft:the_nether") ? 116 : 245;
        const safeFloorY = isWingman ? (maxGroundAhead + 4.5) : Math.min(maxCeilLimit - 10, maxGroundAhead + 19.0);
        let goalY = Math.max(safeFloorY, targetPos.y);
        if (goalY > maxCeilLimit) goalY = maxCeilLimit;

        // 2. Raycast anti-nabrak dinding/pohon (dengan latch 12 tick agar tidak kedut kiri-kanan tiap tick di dekat pohon!)
        const rayDist = Math.max(5.5, Math.min(11.0, desiredSpd * 3.5 + 3.5));
        const rawDy = goalY - gLoc.y;
        const rawLen = Math.hypot(dx0, rawDy, dz0) || 1;
        const hitAhead = this.hasFlightObstacleAhead(dim, { x: gLoc.x, y: gLoc.y + 1.5, z: gLoc.z }, dx0 / rawLen, rawDy / rawLen, dz0 / rawLen, rayDist);
        let steeredAvoid = false;
        if (hitAhead) {
            goalY = Math.min(246, Math.max(goalY, gLoc.y + 8.0));
            const baseAng = Math.atan2(uz, ux);
            if (this.ghastAvoidDir && Main.currentTick < (this.ghastAvoidUntilTick || 0)) {
                ux = this.ghastAvoidDir.x;
                uz = this.ghastAvoidDir.z;
                steeredAvoid = true;
            } else {
                for (const off of [0.75, -0.75]) {
                    const sx = Math.cos(baseAng + off);
                    const sz = Math.sin(baseAng + off);
                    if (!this.hasFlightObstacleAhead(dim, { x: gLoc.x, y: gLoc.y + 1.5, z: gLoc.z }, sx, 0.25, sz, rayDist)) {
                        ux = sx; uz = sz;
                        this.ghastAvoidDir = { x: sx, z: sz };
                        this.ghastAvoidUntilTick = Main.currentTick + 12;
                        steeredAvoid = true;
                        break;
                    }
                }
            }
        }

        // 3. Smooth 20Hz velocity blend
        const dirX = steeredAvoid ? (ux * hDist) : dx0;
        const dirZ = steeredAvoid ? (uz * hDist) : dz0;
        const dirY = goalY - gLoc.y;
        const dist3D = Math.hypot(dirX, dirY, dirZ) || 0.0001;
        const spdClamped = Math.max(0.35, Math.min(maxSpd, desiredSpd));

        let desVx = (dirX / dist3D) * spdClamped;
        let desVy = (dirY / dist3D) * spdClamped;
        let desVz = (dirZ / dist3D) * spdClamped;

        if (isWingman && playerVel && dist3D < 9.5) {
            const pull = Math.min(1.0, dist3D / 9.5);
            desVx = playerVel.x * (1 - pull * 0.45) + (dirX * 0.15);
            desVy = playerVel.y * (1 - pull * 0.45) + (dirY * 0.16);
            desVz = playerVel.z * (1 - pull * 0.45) + (dirZ * 0.15);
            const curM = Math.hypot(desVx, desVy, desVz);
            if (curM > maxSpd) {
                const sc = maxSpd / curM;
                desVx *= sc; desVy *= sc; desVz *= sc;
            }
        }
        desVy = Math.max(-0.85, Math.min(0.85, desVy));

        if (!this.ghastKinVel) {
            this.ghastKinVel = { x: desVx * 0.45, y: desVy * 0.45, z: desVz * 0.45 };
        }
        const alpha = isWingman ? 0.34 : 0.24;
        const vx = this.ghastKinVel.x * (1 - alpha) + desVx * alpha;
        const vy = this.ghastKinVel.y * (1 - alpha) + desVy * alpha;
        const vz = this.ghastKinVel.z * (1 - alpha) + desVz * alpha;
        this.ghastKinVel = { x: vx, y: vy, z: vz };

        // 4. Smooth Yaw LERP (ternormalisasi [-180,180), deadzone hover >= 0.12, maks ±8°/tick -> 0% kepala kedut/berputar 360°!)
        const hVel = Math.hypot(vx, vz);
        const curYaw = typeof this.ghastLastYaw === "number" ? this.normalizeYawDeg(this.ghastLastYaw) : 0;
        let nextYaw = curYaw;
        if (hVel >= 0.12) {
            const targetYaw = this.normalizeYawDeg(Math.atan2(-vx, vz) * (180 / Math.PI));
            const dYaw = ((targetYaw - curYaw + 540) % 360) - 180;
            nextYaw = this.normalizeYawDeg(curYaw + Math.max(-8, Math.min(8, dYaw)));
        }
        this.ghastLastYaw = nextYaw;

        // 5. Clearance 4 blok vertikal + UNLOADED-CHUNK EDGE BRAKE (anti melaju cepat keluar chunk saat 0 player online -> Standby di Y:106!)
        let nx = gLoc.x + vx;
        let ny = Math.max(-52, Math.min(248, gLoc.y + vy));
        let nz = gLoc.z + vz;
        const probeAhead = { x: gLoc.x + vx * 4.5, y: ny, z: gLoc.z + vz * 4.5 };
        if (!this.isLocationLoaded(dim, probeAhead)) {
            const brakeScale = 0.25;
            nx = gLoc.x + vx * brakeScale;
            nz = gLoc.z + vz * brakeScale;
            this.ghastKinVel = { x: vx * brakeScale, y: vy * 0.5, z: vz * brakeScale };
            if (!this.isLocationLoaded(dim, { x: nx, y: ny, z: nz })) {
                nx = gLoc.x;
                nz = gLoc.z;
            }
        }
        try {
            for (let lift = 0; lift < 4; lift++) {
                const bLow = dim.getBlock({ x: Math.floor(nx), y: Math.floor(ny), z: Math.floor(nz) });
                const bMid = dim.getBlock({ x: Math.floor(nx), y: Math.floor(ny) + 2, z: Math.floor(nz) });
                const bTop = dim.getBlock({ x: Math.floor(nx), y: Math.floor(ny) + 4, z: Math.floor(nz) });
                const ok = (!bLow || bLow.isAir || this.isPassableBlock(bLow))
                    && (!bMid || bMid.isAir || this.isPassableBlock(bMid))
                    && (!bTop || bTop.isAir || this.isPassableBlock(bTop));
                if (ok) break;
                ny += 1.6;
            }
        } catch {}

        try {
            ghast.teleport(
                { x: nx, y: ny, z: nz },
                { dimension: dim, rotation: { x: 0, y: nextYaw }, keepVelocity: true, checkForBlocks: false }
            );
        } catch {
            try { ghast.teleport({ x: nx, y: ny, z: nz }, { dimension: dim, rotation: { x: 0, y: nextYaw } }); } catch {}
        }
        this.syncMountedGhastHead(nextYaw, false);

        const stepSpd = Math.hypot(vx, vy, vz);
        if (stepSpd >= 0.85 && Main.currentTick % 4 === 0) {
            try { dim.spawnParticle("minecraft:campfire_smoke_particle", { x: gLoc.x, y: gLoc.y + 0.5, z: gLoc.z }); } catch {}
        }
        return stepSpd;
    },

    tickGhastTravel1Tick() {
        if (!this.ghastTravelActive) return;
        this.touchSubsystemHeartbeat?.("ghastTravelActive", 2400);
        if (!this.isOnline()) {
            this.stopGhastTravel(40, "offline");
            return;
        }
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        const phaseTicks = Main.currentTick - (this.ghastTravelPhaseStartTick || Main.currentTick);

        // FASE 1: WIND_LAUNCH (Lompat + Wind Charge ke udara -> Summon Happy Ghast & pasang Harness di puncak lonjakan!)
        if (this.ghastTravelPhase === "wind_launch") {
            this.lastActionLabel = "ghast_wind_launch";
            const agl = this.getHeightAboveGround(dim, bLoc);
            if (phaseTicks >= 4 || agl >= 2.0) {
                const gGround = this.getGroundYAt(dim, bLoc.x, bLoc.z, bLoc.y - 2);
                const gSpawn = { x: bLoc.x, y: Math.min(305, Math.max(-50, Math.max(gGround + 1.0, bLoc.y - 1.4))), z: bLoc.z };
                const ghast = this.spawnHarnessedHappyGhast(dim, gSpawn);
                if (!ghast) {
                    this.stopGhastTravel(120, "spawn_fail");
                    return;
                }
                this.travelGhast = ghast;
                this.ghastTravelPhase = "mounting";
                this.ghastTravelPhaseStartTick = Main.currentTick;
            }
            return;
        }

        const ghast = this.travelGhast;
        if (!ghast?.isValid) {
            this.stopGhastTravel(80, "ghast_missing");
            return;
        }
        const gLoc = ghast.location;

        // FASE 1B: MOUNTING (Beri jeda 1-10 tick agar interactWithEntity(purple_harness) mengaktifkan minecraft:rideable 4 kursi!)
        if (this.ghastTravelPhase === "mounting") {
            this.lastActionLabel = "ghast_mounting";
            // Tahan Happy Ghast tetap rapat di bawah Ahmad selama proses pasang harness & naik!
            try {
                ghast.teleport({ x: bLoc.x, y: Math.max(-50, bLoc.y - 1.3), z: bLoc.z }, { dimension: dim, rotation: { x: 0, y: this.ghastLastYaw || 0 }, keepVelocity: true, checkForBlocks: false });
            } catch {}
            const rideable = ghast.getComponent("minecraft:rideable");
            let mounted = false;
            if (rideable) {
                try { mounted = !!rideable.addRider(this.bot); } catch {}
            }
            if (!mounted) {
                try {
                    const r = this.bot.getComponent("minecraft:riding");
                    if (r?.entityRidingOn?.id === ghast.id) mounted = true;
                } catch {}
            }
            if (mounted) {
                this.cleanupTempHarness();
                this.syncMountedGhastHead(this.ghastLastYaw || 0, true);
                this.ghastTravelPhaseStartTick = Main.currentTick;
                console.warn("[GhastTravel] Mounted Ahmad onto Happy Ghast (tick +" + phaseTicks + ")!");
                const bp = this.ghastBoardingPlayer || (!this.ghastEscortPlayer && (this.mode === "go_home" || this.mode === "find_structure" || this.mode === "goto") ? this.findNearestHumanPlayer(dim, bLoc, 28) : null);
                this.ghastBoardingPlayer = bp;
                if (!this.ghastEscortPlayer && bp?.isValid && (!bp.dimension?.id || bp.dimension.id === dim.id) && dist3(bLoc, bp.location) <= 28) {
                    this.ghastTravelPhase = "boarding";
                    const tag = this.mode === "go_home" ? "[Pulang Bersama!]" : (this.mode === "find_structure" ? "[Ekspedisi Bersama!]" : "[Terbang Bersama!]");
                    this.notify("§d☁ " + tag + " §5" + this.getBotName() + " §fmemanggil §dHappy Ghast §fmenuju §e" + (this.ghastTravelDest?.label || "Tujuan") + "§f! Klik kanan Ghast untuk ikut naik §7(berangkat otomatis dalam 10 detik)...");
                } else {
                    this.ghastTravelPhase = "cruise";
                    if (!this.ghastEscortPlayer && this.ghastTravelDest) {
                        const d = Math.round(Math.hypot(this.ghastTravelDest.x - bLoc.x, this.ghastTravelDest.z - bLoc.z));
                        this.notify("§d☁ [Ghast Travel] §5" + this.getBotName() + " §fmeluncur naik Happy Ghast menuju §e" + this.ghastTravelDest.label + " §7(~" + d + " blok)!");
                    }
                }
                return;
            }
            // Ulangi interaksi pasang purple_harness di tick +1, +3, +5 + fallback /ride command!
            if (phaseTicks === 1 || phaseTicks === 3 || phaseTicks === 5) {
                const hSlot = this.ensureTempHarnessSlot();
                if (hSlot >= 0) {
                    try { if (this.bot.selectedSlotIndex !== hSlot) this.bot.selectedSlotIndex = hSlot; } catch {}
                    try { this.bot.interactWithEntity(ghast); } catch {}
                }
                if (phaseTicks >= 3) {
                    const myTrTag = this.getEntityTag("travel_ghast");
                    try { dim.runCommand("replaceitem entity @e[tag=" + myTrTag + ",c=1] slot.armor.body 0 purple_harness 1"); } catch {}
                    try { ghast.triggerEvent("minecraft:on_harnessed"); } catch {}
                    try { dim.runCommand("ride \"" + this.getBotName() + "\" start_riding @e[tag=" + myTrTag + ",c=1] teleport_rider"); } catch {}
                }
            }
            if (phaseTicks >= 10) {
                let compNames = "";
                try { compNames = ghast.getComponents().map((c) => c.typeId).join(","); } catch {}
                console.warn("[GhastTravel] Mount timeout after 10 ticks! components=" + compNames);
                this.stopGhastTravel(120, "mount_timeout");
            }
            return;
        }

        // Pastikan Ahmad masih duduk di Happy Ghast (kalau terpental, coba naik lagi sekali lalu abort jika gagal)
        let botSeated = false;
        const curHumans = new Map();
        try {
            const riders = ghast.getComponent("minecraft:rideable")?.getRiders?.() || [];
            for (const r of riders) {
                if (!r?.isValid) continue;
                if (r.id === this.bot.id) botSeated = true;
                else if (r.typeId === "minecraft:player") curHumans.set(r.id, r);
            }
        } catch {}
        if (!botSeated) {
            if (phaseTicks <= 4) {
                try { ghast.getComponent("minecraft:rideable")?.addRider(this.bot); } catch {}
                return;
            }
            this.stopGhastTravel(80, "unseated");
            return;
        }

        // Lindungi player penumpang yang sengaja turun di tengah jalan di ketinggian agar 0% mati jatuh!
        if (this.ghastTrackedHumans) {
            for (const [hid, hp] of this.ghastTrackedHumans.entries()) {
                if (!curHumans.has(hid) && hp?.isValid) {
                    const pAgl = this.getHeightAboveGround(dim, hp.location);
                    if (pAgl >= 3.5) {
                        try { hp.addEffect("slow_falling", 100, { amplifier: 0, showParticles: false }); } catch {}
                    }
                }
            }
        }
        this.ghastTrackedHumans = curHumans;
        this.ghastHasHumanPassenger = curHumans.size > 0;

        // FASE 2: BOARDING ("Pulang / Ekspedisi Bersama" — mendekat & melayang rendah di dekat player sampai 10 detik agar mudah diklik kanan!)
        if (this.ghastTravelPhase === "boarding") {
            const bp = this.ghastBoardingPlayer;
            this.lastActionLabel = "ghast_boarding(" + Math.max(1, Math.ceil((200 - phaseTicks) / 20)) + "s)";
            if (curHumans.size > 0) {
                const names = [...curHumans.values()].map((p) => p.name).join(", ");
                this.notify("§a☁ [Berangkat!] §5" + this.getBotName() + " §fmembawa §e" + names + " §fterbang menuju §b" + (this.ghastTravelDest?.label || "Tujuan") + "§f!");
                this.ghastTravelPhase = "cruise";
                this.ghastTravelPhaseStartTick = Main.currentTick;
                this.ghastCruiseLastProgTick = Main.currentTick;
                return;
            }
            if (phaseTicks >= 200 || !bp?.isValid || dist3(gLoc, bp.location) > 36) {
                this.ghastTravelPhase = "cruise";
                this.ghastTravelPhaseStartTick = Main.currentTick;
                this.ghastCruiseLastProgTick = Main.currentTick;
                return;
            }
            // Mendekat & melayang rendah (~3.5m dari player, Y = ground + 1.2) supaya gampang langsung diklik kanan!
            const pLoc = bp.location;
            const dB = Math.hypot(pLoc.x - gLoc.x, pLoc.z - gLoc.z);
            const gBase = this.getGroundYAt(dim, gLoc.x, gLoc.z, pLoc.y);
            const targetY = Math.min(305, Math.max(-50, gBase + 1.2));
            const approachSpd = dB > 3.8 ? Math.min(0.45, (dB - 3.2) * 0.14) : 0;
            const hoverX = approachSpd > 0 ? (gLoc.x + ((pLoc.x - gLoc.x) / dB) * approachSpd) : gLoc.x;
            const hoverZ = approachSpd > 0 ? (gLoc.z + ((pLoc.z - gLoc.z) / dB) * approachSpd) : gLoc.z;
            const hoverY = gLoc.y + Math.max(-0.24, Math.min(0.24, targetY - gLoc.y));
            const curYaw = typeof this.ghastLastYaw === "number" ? this.normalizeYawDeg(this.ghastLastYaw) : 0;
            let nextYaw = curYaw;
            if (dB >= 1.2) {
                const lookYaw = this.normalizeYawDeg(Math.atan2(-(pLoc.x - gLoc.x), pLoc.z - gLoc.z) * (180 / Math.PI));
                const dYaw = ((lookYaw - curYaw + 540) % 360) - 180;
                nextYaw = this.normalizeYawDeg(curYaw + Math.max(-6, Math.min(6, dYaw)));
            }
            this.ghastLastYaw = nextYaw;
            try {
                ghast.teleport({ x: hoverX, y: hoverY, z: hoverZ }, { dimension: dim, rotation: { x: 0, y: nextYaw }, keepVelocity: true, checkForBlocks: false });
            } catch {}
            this.syncMountedGhastHead(nextYaw, false);
            return;
        }

        // FASE 4: LANDING (Turun pelan & lembut ke dekat tanah; jika ada player penumpang -> TUNGGU player turun dulu, 0% despawn di udara!)
        if (this.ghastTravelPhase === "landing") {
            const gAgl = this.getHeightAboveGround(dim, gLoc);
            const landYaw = this.normalizeYawDeg(this.ghastLastYaw || 0);
            this.lastActionLabel = "ghast_landing(" + Math.round(gAgl) + "m)";
            if (gAgl <= 2.4 || phaseTicks >= 60) {
                if (this.ghastHasHumanPassenger) {
                    this.ghastLandingWaitTicks = (this.ghastLandingWaitTicks || 0) + 1;
                    if (!this.ghastLandingAnnounced) {
                        this.ghastLandingAnnounced = true;
                        this.notify("§a☁ [Sampai!] §fHappy Ghast sudah mendarat rendah — silakan turun (Sneak)!");
                    }
                    // Tunggu tenang di dekat tanah sampai player turun sendiri (maks 15 detik)!
                    if (this.ghastLandingWaitTicks < 300) {
                        const gBase = this.getGroundYAt(dim, gLoc.x, gLoc.z, gLoc.y);
                        const stayY = Math.min(305, Math.max(-50, gBase + 1.3));
                        const ny = gLoc.y + Math.max(-0.18, Math.min(0.18, stayY - gLoc.y));
                        try {
                            ghast.teleport({ x: gLoc.x, y: ny, z: gLoc.z }, { dimension: dim, rotation: { x: 0, y: landYaw }, keepVelocity: true, checkForBlocks: false });
                        } catch {}
                        this.syncMountedGhastHead(landYaw, false);
                        return;
                    }
                }
                this.stopGhastTravel(50, "landed");
                return;
            }
            const downStep = Math.min(0.55, Math.max(0.22, (gAgl - 1.5) * 0.16));
            // SAFE LANDING SPOT: jika tepat di bawah Ghast ada Lava atau Void The End -> geser halus ke pijakan padat terdekat sebelum turun!
            let landX = gLoc.x;
            let landZ = gLoc.z;
            let holdAlt = false;
            try {
                const gYBelow = this.getGroundYAt(dim, gLoc.x, gLoc.z, gLoc.y - 2);
                const floorBlk = dim.getBlock({ x: Math.floor(gLoc.x), y: Math.floor(gYBelow) - 1, z: Math.floor(gLoc.z) });
                const isEndVoid = dim?.id === "minecraft:the_end" && (!floorBlk || floorBlk.isAir);
                const isHazardBelow = isEndVoid || (floorBlk && (floorBlk.typeId?.includes("lava") || floorBlk.typeId?.includes("magma")));
                if (isHazardBelow && phaseTicks < 52) {
                    holdAlt = true;
                    for (let i = 0; i < 8; i++) {
                        const ang = (i * Math.PI) / 4;
                        const cx = gLoc.x + Math.cos(ang) * 6.0;
                        const cz = gLoc.z + Math.sin(ang) * 6.0;
                        const cy = this.getGroundYAt(dim, cx, cz, gLoc.y - 2);
                        const cb = dim.getBlock({ x: Math.floor(cx), y: Math.floor(cy) - 1, z: Math.floor(cz) });
                        if (cb && !cb.isAir && !cb.isLiquid && !cb.typeId?.includes("lava") && !cb.typeId?.includes("magma")) {
                            landX = gLoc.x + Math.cos(ang) * 0.45;
                            landZ = gLoc.z + Math.sin(ang) * 0.45;
                            break;
                        }
                    }
                }
            } catch {}
            try {
                ghast.teleport(
                    { x: landX, y: holdAlt ? gLoc.y : Math.max(-50, gLoc.y - downStep), z: landZ },
                    { dimension: dim, rotation: { x: 0, y: landYaw }, keepVelocity: true, checkForBlocks: false }
                );
            } catch {}
            this.syncMountedGhastHead(landYaw, false);
            return;
        }

        // FASE 3A: WINGMAN ESCORT HAPPY GHAST 20Hz (Follow & Bodyguard + Stay-Hover 6 detik + Passenger Steering!)
        if (this.ghastEscortPlayer) {
            const p = this.ghastEscortPlayer;
            if (!p?.isValid || (this.mode !== "follow" && this.mode !== "bodyguard")) {
                this.ghastTravelPhase = "landing";
                this.ghastTravelPhaseStartTick = Main.currentTick;
                this.ghastLandingWaitTicks = 0;
                this.ghastLandingAnnounced = false;
                return;
            }
            if (p.dimension?.id && p.dimension.id !== dim.id) {
                this.teleportToPlayer(p);
                return;
            }

            // PASSENGER LOCK (Follow / Guard Me): jika player IKUT NAIK duduk di Happy Ghast -> JANGAN PERNAH despawn! Terbang mulus mengikuti arah pandang player!
            if (this.ghastHasHumanPassenger) {
                this.ghastPlayerGroundTicks = 0;
                const pilot = curHumans.values().next().value || p;
                let lx = 0, ly = 0, lz = 1;
                try {
                    const vd = pilot.getViewDirection();
                    if (vd) { lx = vd.x; ly = vd.y; lz = vd.z; }
                } catch {}
                const targetPos = { x: gLoc.x + lx * 14.0, y: gLoc.y + ly * 10.0, z: gLoc.z + lz * 14.0 };
                this.lastActionLabel = "ghast_coop_ride";
                this.stepKinematicGhastFlight(dim, ghast, targetPos, 1.15, 1.55, true, null);
                return;
            }

            const pLoc = p.location;
            const dP = dist3(gLoc, pLoc);
            if (dP > 115) {
                this.teleportToPlayer(p);
                return;
            }
            let pvx = 0, pvy = 0, pvz = 0;
            try {
                const pv = p.getVelocity();
                if (pv) {
                    pvx = Number.isFinite(pv.x) ? pv.x : 0;
                    pvy = Number.isFinite(pv.y) ? pv.y : 0;
                    pvz = Number.isFinite(pv.z) ? pv.z : 0;
                }
            } catch {}
            const pSpd = Math.hypot(pvx, pvy, pvz);
            const pAgl = this.getHeightAboveGround(dim, pLoc);
            const playerOnGroundIdle = !p.isGliding && (p.isOnGround || (pAgl <= 2.5 && pSpd < 0.14));

            // STAY-HOVER 6 DETIK (120 tick): saat player berhenti gliding / mendarat sebentar, Ghast tetap melayang dekat di sampingnya selama 6 detik (tidak langsung hilang!)
            if (playerOnGroundIdle && phaseTicks >= 16) {
                this.ghastPlayerGroundTicks = (this.ghastPlayerGroundTicks || 0) + 1;
                if (this.ghastPlayerGroundTicks >= 120) {
                    this.ghastTravelPhase = "landing";
                    this.ghastTravelPhaseStartTick = Main.currentTick;
                    this.ghastLandingWaitTicks = 0;
                    this.ghastLandingAnnounced = false;
                    return;
                }
                let hx = pLoc.x + 4.5, hz = pLoc.z + 4.5;
                try {
                    const vd = p.getViewDirection();
                    if (vd) {
                        hx = pLoc.x - vd.x * 5.0 + (-vd.z) * 3.0;
                        hz = pLoc.z - vd.z * 5.0 + (vd.x) * 3.0;
                    }
                } catch {}
                const gBase = this.getGroundYAt(dim, hx, hz, pLoc.y);
                const hy = Math.min(305, Math.max(gBase + 2.2, pLoc.y + 1.5));
                this.lastActionLabel = "ghast_hover(" + Math.ceil((120 - this.ghastPlayerGroundTicks) / 20) + "s)";
                this.stepKinematicGhastFlight(dim, ghast, { x: hx, y: hy, z: hz }, Math.min(0.85, Math.max(0.28, dP * 0.12)), 1.0, true, null);
                return;
            }
            this.ghastPlayerGroundTicks = 0;

            // Formasi wingman lega (7.5m belakang-samping + 3.2m di atas agar hitbox 4x4 Happy Ghast tidak menghalangi kamera player!)
            let tx = pLoc.x + pvx * 4.5;
            let tz = pLoc.z + pvz * 4.5;
            try {
                const vd = p.getViewDirection();
                if (vd) {
                    const rightX = -vd.z;
                    const rightZ = vd.x;
                    tx += -vd.x * 7.5 + rightX * 3.5;
                    tz += -vd.z * 7.5 + rightZ * 3.5;
                }
            } catch {}
            const ty = Math.max(this.getGroundYAt(dim, tx, tz, pLoc.y) + 4.5, pLoc.y + pvy * 2.5 + 3.2);
            this.lastActionLabel = "ghast_wingman(" + Math.round(dP) + "m)";

            const wantSpd = Math.min(2.25, Math.max(0.65, pSpd * 1.10 + Math.max(0, dP - 9.0) * 0.085));
            const gSpd = this.stepKinematicGhastFlight(dim, ghast, { x: tx, y: ty, z: tz }, wantSpd, 2.25, true, { x: pvx, y: pvy, z: pvz });

            if (Main.currentTick - (this.lastGhastDiagTick || 0) >= 40) {
                this.lastGhastDiagTick = Main.currentTick;
                console.warn(
                    "[GhastWingman] seated=" + botSeated
                    + " dist=" + dP.toFixed(1)
                    + "m gSpd=" + gSpd.toFixed(2)
                    + " pSpd=" + pSpd.toFixed(2)
                    + " pos=" + Math.floor(gLoc.x) + "," + Math.floor(gLoc.y) + "," + Math.floor(gLoc.z)
                );
            }
            return;
        }

        // FASE 3B: TRAVEL CRUISE & PULANG BERSAMA & NON-STOP FIND_STRUCTURE SCOUTING (go_home / goto / haul / find_structure / guard_base / recover_loot)
        const travelModes = new Set(["go_home", "goto", "haul_return", "haul_goback", "milestone_return", "find_structure", "guard_base", "recover_loot"]);
        const dest = this.ghastTravelDest;
        if (!dest || !travelModes.has(this.mode)) {
            this.ghastTravelPhase = "landing";
            this.ghastTravelPhaseStartTick = Main.currentTick;
            this.ghastLandingWaitTicks = 0;
            this.ghastLandingAnnounced = false;
            return;
        }

        // Saat find_structure scouting udara -> pindai struktur dari atas Happy Ghast tiap 30 tick!
        if (this.mode === "find_structure" && !this.foundStructureLoc && Main.currentTick - (this.lastStructureScanTick || 0) >= 30) {
            this.lastStructureScanTick = Main.currentTick;
            const spec = this.getActiveStructureSpec ? this.getActiveStructureSpec() : null;
            if (spec) {
                const hit = this.scanForStructure(dim, gLoc, spec);
                if (hit) {
                    this.foundStructureLoc = hit;
                    this.ghastTravelDest = { x: hit.x, y: hit.y, z: hit.z, label: spec.label };
                    this.ghastCruiseLastDist = Math.hypot(hit.x - gLoc.x, hit.z - gLoc.z);
                    this.ghastCruiseLastProgTick = Main.currentTick;
                    this.notify("§a[Struktur Ditemukan!] §5" + this.getBotName() + " §fmenemukan §e" + spec.label + " §f(ciri: " + hit.via + ") di §bX:" + hit.x + " Y:" + hit.y + " Z:" + hit.z + "§f!");
                }
            }
        }

        const curDest = this.ghastTravelDest;
        const horiz = Math.hypot(curDest.x - gLoc.x, curDest.z - gLoc.z);
        this.lastActionLabel = "ghast_cruise:" + curDest.label + "(" + Math.round(horiz) + "m)";

        // NON-STOP SKY SCOUTING (spiral kotak sejati TANPA CAP: 320 -> 320 -> 560 -> 560 -> 800 -> 800 -> 1040..., 0% looping di kotak yang sama!)
        if (this.mode === "find_structure" && !this.foundStructureLoc && horiz <= 36) {
            if (!this.scoutAnchor) this.scoutAnchor = { x: gLoc.x, z: gLoc.z };
            const legTraveled = Math.hypot(gLoc.x - this.scoutAnchor.x, gLoc.z - this.scoutAnchor.z);
            const legTarget = Math.max(320, this.scoutLegDist || 320);
            if (legTraveled >= legTarget) {
                this.scoutAnchor = { x: gLoc.x, z: gLoc.z };
                this.scoutHeading = ((this.scoutHeading || 0) + Math.PI / 2) % (Math.PI * 2);
                this.scoutTurnCount = (this.scoutTurnCount || 0) + 1;
                if (this.scoutTurnCount % 2 === 0) {
                    this.scoutLegDist = legTarget + 240;
                }
                const specNow = this.getActiveStructureSpec ? this.getActiveStructureSpec() : { label: "Struktur" };
                this.notify("§7[Struktur Udara] Ahmad belok ke arah §e" + this.getCompassLabel(this.scoutHeading) + " §7(sisi " + (this.scoutLegDist || legTarget) + "m) mencari " + specNow.label + " (X:" + Math.floor(gLoc.x) + " Z:" + Math.floor(gLoc.z) + ")");
            }
            const nextX = gLoc.x + Math.cos(this.scoutHeading || 0) * 240;
            const nextZ = gLoc.z + Math.sin(this.scoutHeading || 0) * 240;
            this.ghastTravelDest = { x: nextX, y: gLoc.y, z: nextZ, label: curDest.label };
            this.ghastCruiseLastDist = 240;
            this.ghastCruiseLastProgTick = Main.currentTick;
            return;
        }

        const arriveDist = (this.mode === "goto" || this.mode === "haul_return") ? 11 : 18;
        if (horiz <= arriveDist) {
            this.ghastTravelPhase = "landing";
            this.ghastTravelPhaseStartTick = Main.currentTick;
            this.ghastLandingWaitTicks = 0;
            this.ghastLandingAnnounced = false;
            return;
        }
        if (Main.currentTick - (this.ghastCruiseLastProgTick || 0) >= 80) {
            this.ghastCruiseLastProgTick = Main.currentTick;
            if (typeof this.ghastCruiseLastDist === "number" && (this.ghastCruiseLastDist - horiz) < 4.0) {
                this.ghastTravelPhase = "landing";
                this.ghastTravelPhaseStartTick = Main.currentTick;
                this.ghastLandingWaitTicks = 0;
                this.ghastLandingAnnounced = false;
                return;
            }
            this.ghastCruiseLastDist = horiz;
        }

        const gHere = this.getGroundYAt(dim, gLoc.x, gLoc.z, gLoc.y - 6);
        const cruiseTarget = { x: curDest.x, y: Math.min(225, Math.max(gHere + 19, (curDest.y || 64) + 18)), z: curDest.z };
        const cruiseSpd = horiz > 70 ? 1.42 : Math.max(0.75, horiz * 0.020);
        this.stepKinematicGhastFlight(dim, ghast, cruiseTarget, cruiseSpd, 1.55, false, null);
    },

    // Legacy Elytra engine removed — Sky-Rider Happy Ghast handles all normal aerial combat!
    tickElytraCombat1Tick() {
        this.elytraActive = false;
        if (this.skyRiderGhastActive || this.skyRiderMaceDiveActive) {
            this.tickSkyRiderCombat1Tick();
        }
    }
};
