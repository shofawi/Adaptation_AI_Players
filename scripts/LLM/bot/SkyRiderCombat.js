import { NEUTRAL_UNPROVOKED, dist3 } from "LLM/bot/BotConstants";

const SKYRIDER_GHAST_TAG = "ahmad_skyrider_ghast";
const SKYRIDER_HARNESS_ID = "minecraft:blue_harness";

export const SkyRiderCombat = {
    cleanupStraySkyRiderGhasts(dim = null) {
        const dims = dim ? [dim] : [overworld];
        const myTag = this.getEntityTag("skyrider_ghast");
        for (const d of dims) {
            if (!d) continue;
            try {
                for (const g of d.getEntities({ tags: [myTag] })) {
                    if (g?.isValid && (!this.skyRiderGhast || g.id !== this.skyRiderGhast.id)) {
                        try { g.remove(); } catch {}
                    }
                }
            } catch {}
        }
    },

    shouldStartSkyRiderCombat(dim, bLoc, target, d, hostileCount) {
        if (!this.isOnline() || !target?.isValid) return false;
        if (this.combatStance === "peace") return false;
        if (this.skyRiderGhastActive || this.destrGhastActive || this.destrFreefallMaceActive
            || this.ghastTravelActive || this.cavalryActive || this.travelHorseActive
            || this.rageMaceDiveActive || this.skyRiderMaceDiveActive) return false;
        if (this.isSubsystemTripped?.("air")) return false;
        if (this.bot.isInWater || this.isDeepUnderwater(dim, bLoc) || this.eatingFoodId) return false;
        if (Main.currentTick < (this.skyRiderCooldownUntilTick || 0)) return false;
        if (Main.currentTick < (this.indoorFlightBlockedUntilTick || 0)) return false;

        const isRival = !!this.isEnemyEntity?.(target);
        const isBoss = this.isDynamicBossEntity(target);
        const isFlying = this.isDynamicFlyingEntity(dim, target);
        if (!this.elytraCombatEnabled && !((isBoss || isRival) && this.wardenEmergencyFlight)) return false;

        // Wajib langit terbuka / ruang udara cukup (0% paksa terbang di gua/dalam rumah!)
        const arena = this.classifyCombatArena3D(dim, bLoc);
        if (!arena.canFly) return false;

        const dy = (target.location?.y ?? bLoc.y) - bLoc.y;
        const isAggr = this.combatStance === "agresif" || this.combatStance === "nightmare";
        const crowdThreshold = isAggr ? 4 : 5;

        if (isRival && d >= 9.0 && d <= 48) return true;
        if (isBoss) return true;
        if (isFlying && d <= 46) return true;
        if (hostileCount >= crowdThreshold && d <= 30) return true;
        if (dy >= 3.2 && d <= 28) return true;
        return false;
    },

    startSkyRiderCombat(dim, bLoc, target, isBossMode = false) {
        if (!this.isOnline() || !target?.isValid) return false;
        if (this.isSubsystemTripped?.("air")) return false;
        if (this.bot.isInWater || this.isDeepUnderwater(dim, bLoc)) return false;
        if (this.ghastTravelActive) this.stopGhastTravel(0, "skyrider_override");
        if (this.travelHorseActive) this.stopTravelHorse(20, "skyrider_override");
        if (this.cavalryActive) this.abortCavalryImmediate(20, "skyrider_override");

        const arena = this.classifyCombatArena3D(dim, bLoc);
        if (!arena.canFly) {
            this.skyRiderCooldownUntilTick = Main.currentTick + 80;
            return false;
        }

        this.cleanupStraySkyRiderGhasts(dim);
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        try { this.bot.removeEffect("slow_falling"); } catch {}
        try { this.bot.addEffect("resistance", 50, { amplifier: 2, showParticles: false }); } catch {}

        const tLoc = target.location;
        this.skyRiderGhastActive = true;
        this.skyRiderGhast = null;
        this.skyRiderTarget = target;
        this.skyRiderBossMode = !!(isBossMode || this.isDynamicBossEntity(target));
        this.skyRiderPhase = "skyrider_launch";
        this.skyRiderPhaseStartTick = Main.currentTick;
        this.skyRiderOrbitAngle = Math.atan2(bLoc.z - tLoc.z, bLoc.x - tLoc.x);
        this.skyRiderOrbitDir = Math.random() < 0.5 ? 1 : -1;
        this.skyRiderVolleyCount = 0;
        this.skyRiderLastShotTick = 0;
        this.skyRiderLastWindTick = 0;
        this.skyRiderLastSplashTick = 0;
        this.skyRiderLastStormTick = 0;
        this.skyRiderLastPeelTick = 0;
        this.skyRiderPendingAirVolleyTick = 0;
        this.skyRiderPendingAirTargetLoc = null;
        this.skyRiderMaceDiveActive = false;
        this.skyRiderMaceDiveStartTick = 0;
        this.skyRiderMaceDiveTarget = null;
        this.skyRiderPeelHoverUntilTick = 0;
        this.ghastKinVel = null;
        this.ghastLastYaw = this.normalizeYawDeg(Math.atan2(-(tLoc.x - bLoc.x), tLoc.z - bLoc.z) * (180 / Math.PI));
        this.touchSubsystemHeartbeat?.("skyRiderGhastActive", 2400);

        // Lepas landas sinematik: Lompat + Wind Charge Burst -> Summon Sky-Rider Happy Ghast (Blue Harness)!
        this.lastActionLabel = "skyrider_launch";
        try {
            this.bot.jump();
            this.bot.applyKnockback({ x: 0, z: 0 }, 0.76);
            try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
                try { dim.playSound("wind_charge.burst", bLoc); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.2, z: bLoc.z }); } catch {}
        } catch {}

        const tName = target.typeId.replace("minecraft:", "");
        this.notify("§b☁ [Sky-Rider Ghast] §5" + this.getBotName() + " §fnaik Happy Ghast tempur melawan §e" + tName + "§f!");
        return true;
    },

    beginSkyRiderLanding(reason = "done") {
        if (!this.skyRiderGhastActive) return;
        this.skyRiderPhase = "skyrider_landing";
        this.skyRiderPhaseStartTick = Main.currentTick;
        this.skyRiderMaceDiveActive = false;
        this.lastActionLabel = "skyrider_land:" + reason;
    },

    stopSkyRiderGhast(cooldownTicks = 60, reason = "done") {
        const g = this.skyRiderGhast;
        this.skyRiderGhastActive = false;
        this.skyRiderGhast = null;
        this.skyRiderTarget = null;
        this.skyRiderPhase = null;
        this.skyRiderMaceDiveActive = false;
        this.skyRiderMaceDiveTarget = null;
        this.skyRiderPendingAirVolleyTick = 0;
        this.ghastKinVel = null;
        this.skyRiderCooldownUntilTick = Main.currentTick + Math.max(20, Number(cooldownTicks) || 60);
        this.clearSubsystemHeartbeat?.("skyRiderGhastActive");
        this.clearSubsystemHeartbeat?.("skyRiderMaceDiveActive");
        this.cancelAerialCrossbow();
        this.cleanupTempFireworkCrossbow();
        this.cleanupTempHarness();

        try {
            if (this.isOnline()) {
                const dim = this.bot.dimension || overworld;
                const bLoc = this.bot.location;
                if (this.getHeightAboveGround(dim, bLoc) >= 3.0) {
                    this.bot.addEffect("slow_falling", 80, { amplifier: 0, showParticles: false });
                    this.bot.addEffect("resistance", 40, { amplifier: 3, showParticles: false });
                }
                if (g?.isValid) {
                    try { dim.runCommand("ride \"" + this.getBotName() + "\" stop_riding"); } catch {}
                }
            }
        } catch {}

        if (g?.isValid) {
            try {
                const gLoc = g.location;
                const gDim = g.dimension || overworld;
                try { gDim.spawnParticle("minecraft:campfire_tall_smoke_particle", { x: gLoc.x, y: gLoc.y + 1.5, z: gLoc.z }); } catch {}
                g.remove();
            } catch {}
        }
        try { this.cleanupStraySkyRiderGhasts(this.bot?.dimension || overworld); } catch {}
    },

    // COMBO 5: TACTICAL BAILOUT (jika Sky-Rider Ghast sekarat / ditembak jatuh -> loncat Slow Falling + Counter Mace Drop tanpa merusak blok!)
    triggerSkyRiderBailout(dim, crashLoc) {
        if (!this.skyRiderGhastActive && !this.skyRiderGhast) return;
        const target = this.skyRiderTarget;
        this.stopSkyRiderGhast(140, "bailout");
        if (!this.isOnline()) return;

        try {
            this.bot.addEffect("slow_falling", 90, { amplifier: 0, showParticles: false });
            this.bot.addEffect("resistance", 50, { amplifier: 3, showParticles: false });
            try { dim.playSound("breeze_wind_charge.burst", crashLoc || this.bot.location); } catch {}
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", crashLoc || this.bot.location); } catch {}
        } catch {}

        if (target?.isValid && dist3(this.bot.location, target.location) <= 22 && this.getHeightAboveGround(dim, this.bot.location) >= 3.5) {
            this.skyRiderMaceDiveActive = true;
            this.skyRiderMaceDiveStartTick = Main.currentTick;
            this.skyRiderMaceDiveTarget = target;
            this.skyRiderBailoutOnly = true;
            this.touchSubsystemHeartbeat?.("skyRiderMaceDiveActive", 160);
            this.notify("§b⚡ [Tactical Bailout] §5" + this.getBotName() + " §floncat dari Ghast → Counter Mace Drop!");
        } else {
            this.notify("§b☁ [Tactical Bailout] §5" + this.getBotName() + " §fmendarat darurat & lanjut tempur darat!");
        }
    },

    pickNextSkyRiderTarget(dim, bLoc) {
        if (this.terminatorTargetPlayerName) {
            const tp = this.findOnlineHumanPlayer(this.terminatorTargetPlayerName);
            if (tp?.isValid && tp.dimension?.id === dim.id && !this.isPlayerCreativeOrSpectator(tp) && dist3(bLoc, tp.location) <= 56) {
                return tp;
            }
        }
        let best = null;
        let bestScore = Infinity;
        try {
            for (const e of dim.getEntities({ location: bLoc, maxDistance: 48 })) {
                if (!e?.isValid || e.id === this.bot.id) continue;
                if (this.isFriendlyEntity?.(e)) continue;
                const isRival = !!this.isEnemyEntity?.(e);
                if (e.typeId === "minecraft:player") {
                    if (!isRival || this.isPlayerCreativeOrSpectator(e)) continue;
                } else if (e.typeId === "gm1_sky:aip") {
                    continue;
                }
                if (!isRival && (e.hasTag?.(SKYRIDER_GHAST_TAG) || e.hasTag?.("ahmad_ally_drone"))) continue;
                if (this.isEntityBlacklisted(e.id)) continue;
                if (!isRival && !this.isDynamicHostileEntity(e, true)) continue;
                if (!isRival && NEUTRAL_UNPROVOKED.has(e.typeId) && this.assistTarget?.id !== e.id) continue;
                const hp = e.getComponent("minecraft:health")?.currentValue ?? 1;
                if (hp <= 0) continue;
                const d = dist3(bLoc, e.location);
                let sc = d;
                if (isRival) sc -= 22;
                else if (this.isDynamicBossEntity(e)) sc -= 18;
                else if (this.isDynamicFlyingEntity(dim, e)) sc -= 10;
                if (sc < bestScore) { bestScore = sc; best = e; }
            }
        } catch {}
        return best;
    },

    scanSkyRiderCrowd(dim, centerLoc, radius = 6.0) {
        const list = [];
        let undeadCount = 0;
        if (!dim || !centerLoc) return { count: 0, undeadCount: 0, list };
        try {
            for (const m of dim.getEntities({ location: centerLoc, maxDistance: radius })) {
                if (!m?.isValid || m.id === this.bot.id) continue;
                if (m.typeId === "minecraft:player" || m.typeId === "gm1_sky:aip") continue;
                if (m.hasTag?.(SKYRIDER_GHAST_TAG) || m.hasTag?.("ahmad_ally_drone")) continue;
                if (!this.isDynamicHostileEntity(m, true)) continue;
                if (NEUTRAL_UNPROVOKED.has(m.typeId) && this.assistTarget?.id !== m.id) continue;
                const hp = m.getComponent("minecraft:health")?.currentValue ?? 1;
                if (hp <= 0) continue;
                list.push(m);
                if (this.isDynamicUndeadEntity(m)) undeadCount++;
            }
        } catch {}
        return { count: list.length, undeadCount, list };
    },

    // COMBO 1 (EXECUTION): SKY-DROP MACE SMASH (loncat turun dari Ghast -> Mace Smash -> Wind Vault balik ke Ghast!)
    tickSkyRiderMaceDive1Tick(dim, bLoc) {
        if (!this.skyRiderMaceDiveActive) return;
        this.touchSubsystemHeartbeat?.("skyRiderMaceDiveActive", 160);
        const elapsed = Main.currentTick - (this.skyRiderMaceDiveStartTick || Main.currentTick);
        const target = this.skyRiderMaceDiveTarget;
        const agl = this.getHeightAboveGround(dim, bLoc);

        if (!target?.isValid || elapsed > 100 || this.bot.isInWater) {
            this.skyRiderMaceDiveActive = false;
            this.skyRiderMaceDiveTarget = null;
            this.clearSubsystemHeartbeat?.("skyRiderMaceDiveActive");
            try { this.bot.addEffect("slow_falling", 50, { amplifier: 0, showParticles: false }); } catch {}
            return;
        }

        // Pilih Mace jika punya, kalau tidak pedang/kapak terbaik
        this.selectBestItem(["mace", "netherite_sword", "diamond_sword", "iron_sword", "netherite_axe", "diamond_axe"]);
        const tLoc = target.location;
        const dx = tLoc.x - bLoc.x;
        const dy = (tLoc.y + 0.5) - bLoc.y;
        const dz = tLoc.z - bLoc.z;
        const horiz = Math.hypot(dx, dz) || 1;
        const d3 = Math.hypot(dx, dy, dz);

        try { this.bot.lookAtEntity(target); } catch {}
        if (horiz > 1.2 && !this.bot.isOnGround) {
            const pull = Math.min(0.65, horiz * 0.14);
            try { this.bot.applyKnockback({ x: (dx / horiz) * pull, z: (dz / horiz) * pull }, -0.35); } catch {}
        }

        if (d3 <= 4.3 || this.bot.isOnGround || agl <= 1.2) {
            this.skyRiderMaceDiveActive = false;
            this.skyRiderMaceDiveTarget = null;
            this.clearSubsystemHeartbeat?.("skyRiderMaceDiveActive");

            try { this.bot.addEffect("resistance", 24, { amplifier: 4, showParticles: false }); } catch {}
            if (d3 <= 5.2 && target?.isValid) {
                try {
                    const hasMace = this.bot.getComponent("minecraft:inventory")?.container?.getItem(this.bot.selectedSlotIndex)?.typeId === "minecraft:mace";
                    const bonusDmg = hasMace ? 14 : 9;
                    target.applyDamage(bonusDmg, { cause: "entityAttack", damagingEntity: this.bot });
                    this.bot.attackEntity(target);
                    this.triggerDiveSweepingShockwave(dim, tLoc, target, this.isDynamicBossEntity(target));
                    try { dim.playSound("mace.heavy_smash_ground", tLoc); } catch {
                        try { dim.playSound("mace.smash_ground", tLoc); } catch {}
                    }
                    try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: tLoc.x, y: tLoc.y + 0.3, z: tLoc.z }); } catch {}
                } catch {}
            }

            // Jika bukan bailout dan Sky-Rider Ghast masih hidup & ada musuh lain -> Wind-Charge Vault balik naik ke punggung Ghast!
            const ghast = this.skyRiderGhast;
            const moreEnemies = this.pickNextSkyRiderTarget(dim, bLoc);
            if (!this.skyRiderBailoutOnly && this.skyRiderGhastActive && ghast?.isValid && moreEnemies) {
                try {
                    this.bot.jump();
                    this.bot.applyKnockback({ x: 0, z: 0 }, 0.85);
                    try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {}
                    try { dim.spawnParticle("minecraft:wind_explosion_emitter", bLoc); } catch {}
                } catch {}
                this.skyRiderPhase = "skyrider_mounting";
                this.skyRiderPhaseStartTick = Main.currentTick;
                this.skyRiderTarget = moreEnemies;
            } else if (this.skyRiderGhastActive) {
                this.stopSkyRiderGhast(70, "mace_finisher_done");
            }
            this.skyRiderBailoutOnly = false;
        }
    },

    // COMBO 2: WIND-LIFT + MID-AIR MULTISHOT VOLLEY (0% rusak blok!)
    fireSkyRiderWindLift(dim, bLoc, target) {
        if (!target?.isValid) return false;
        const tLoc = target.location;
        const lifted = [];
        try {
            try { dim.playSound("breeze_wind_charge.burst", tLoc); } catch {
                try { dim.playSound("wind_charge.burst", tLoc); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: tLoc.x, y: tLoc.y + 0.4, z: tLoc.z }); } catch {}
            for (const m of dim.getEntities({ location: tLoc, maxDistance: 5.0 })) {
                if (!m?.isValid || m.id === this.bot.id) continue;
                if (m.typeId === "minecraft:player" || m.typeId === "gm1_sky:aip") continue;
                if (m.hasTag?.(SKYRIDER_GHAST_TAG) || m.hasTag?.("ahmad_ally_drone")) continue;
                if (!this.isDynamicHostileEntity(m, true)) continue;
                try {
                    m.applyKnockback({ x: 0, z: 0 }, 0.62);
                    m.applyDamage(2, { cause: "projectile", damagingEntity: this.bot });
                    lifted.push(m);
                } catch {}
            }
        } catch {}
        if (lifted.length > 0) {
            this.skyRiderPendingAirVolleyTick = Main.currentTick + 8;
            this.skyRiderPendingAirTargetLoc = { x: tLoc.x, y: tLoc.y + 2.2, z: tLoc.z };
            // Sinergi Mothership: perintahkan Shadow Wisp Drone langsung Focus-Dash ke mob yang terangkat!
            try { this.notifyDronesWindLift?.(lifted); } catch {}
            return true;
        }
        return false;
    },

    // COMBO 3: STORM VALKYRIE (Trident Channeling Petir saat Hujan/Badai dari punggung Ghast!)
    fireSkyRiderStormTrident(dim, bLoc, target) {
        if (!target?.isValid) return false;
        const tLoc = target.location;
        const inSafe = this.isPosInSafeZoneOnly(tLoc, dim?.id) || this.noBreakMode;
        const nearHuman = this.isAnyHumanPlayerNear(dim, tLoc, 7.0);
        try {
            this.selectBestItem(["trident"]);
            this.bot.lookAtEntity(target);
            if (!inSafe && !nearHuman) {
                dim.spawnEntity("minecraft:lightning_bolt", { x: tLoc.x, y: tLoc.y + 0.2, z: tLoc.z });
                try { dim.playSound("item.trident.thunder", tLoc); } catch {}
            } else {
                // Mode ramah bangunan/player: damage petir murni tanpa api/ledakan
                target.applyDamage(9, { cause: "lightning", damagingEntity: this.bot });
                try { dim.playSound("item.trident.hit", tLoc); } catch {}
                try { dim.spawnParticle("minecraft:electric_spark_particle", { x: tLoc.x, y: tLoc.y + 1.0, z: tLoc.z }); } catch {}
            }
            return true;
        } catch {
            return false;
        }
    },

    // MULTISHOT 3-ARROW FAN VOLLEY DARI PUNGGUNG GHAST
    fireSkyRiderMultishotFan(dim, bLoc, target) {
        if (!target?.isValid) return false;
        const tLoc = target.location;
        const eye = { x: bLoc.x, y: bLoc.y + 1.5, z: bLoc.z };
        const dx = tLoc.x - eye.x;
        const dy = (tLoc.y + 0.9) - eye.y;
        const dz = tLoc.z - eye.z;
        const baseYaw = Math.atan2(dz, dx);
        const horiz = Math.hypot(dx, dz) || 1;
        const basePitch = Math.atan2(dy + Math.min(2.8, horiz * 0.06), horiz);
        const speed = 2.65;
        let fired = 0;

        for (const yawOff of [-0.14, 0, 0.14]) {
            try {
                const aYaw = baseYaw + yawOff;
                const vx = Math.cos(aYaw) * Math.cos(basePitch) * speed;
                const vy = Math.sin(basePitch) * speed;
                const vz = Math.sin(aYaw) * Math.cos(basePitch) * speed;
                const spawnPos = { x: eye.x + vx * 0.35, y: eye.y + vy * 0.35, z: eye.z + vz * 0.35 };
                const arr = dim.spawnEntity("minecraft:arrow", spawnPos);
                if (arr?.isValid) {
                    arr.addTag("ahmad_magic_proj");
                    const proj = arr.getComponent("minecraft:projectile");
                    if (proj) {
                        proj.owner = this.bot;
                        proj.shoot({ x: vx, y: vy, z: vz });
                    } else {
                        arr.applyImpulse({ x: vx, y: vy, z: vz });
                    }
                    fired++;
                }
            } catch {}
        }
        if (fired > 0) {
            try { dim.playSound("crossbow.shoot", bLoc); } catch {}
            return true;
        }
        return false;
    },

    // SPLASH POTION OF HEALING II DARI UDARA (Sakit ke Undead + Heal Player Teman di bawah!)
    dropSkyRiderSplashHealing(dim, centerLoc, healOwner = null) {
        if (!centerLoc) return false;
        try {
            try { dim.playSound("random.glass", centerLoc); } catch {}
            try { dim.spawnParticle("minecraft:heart_particle", { x: centerLoc.x, y: centerLoc.y + 1.0, z: centerLoc.z }); } catch {}
            for (const m of dim.getEntities({ location: centerLoc, maxDistance: 5.5 })) {
                if (!m?.isValid || m.id === this.bot.id) continue;
                if (m.typeId === "minecraft:player") {
                    if (!this.terminatorTargetPlayerName || m.name !== this.terminatorTargetPlayerName) {
                        try { m.addEffect("instant_health", 1, { amplifier: 1, showParticles: true }); } catch {}
                    }
                    continue;
                }
                if (this.isDynamicUndeadEntity(m)) {
                    try { m.applyDamage(12, { cause: "magic", damagingEntity: this.bot }); } catch {}
                }
            }
            if (healOwner?.isValid && dist3(healOwner.location, centerLoc) <= 6.5) {
                try { healOwner.addEffect("instant_health", 1, { amplifier: 1, showParticles: true }); } catch {}
            }
            return true;
        } catch {
            return false;
        }
    },

    // LOOP PRESISI 20Hz TACTICAL SKY-RIDER HAPPY GHAST (STEADY & AGRESIF)
    tickSkyRiderCombat1Tick() {
        if (!this.isOnline()) {
            this.stopSkyRiderGhast(40, "offline");
            return;
        }
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;

        if (this.skyRiderMaceDiveActive) {
            this.tickSkyRiderMaceDive1Tick(dim, bLoc);
            if (!this.skyRiderGhastActive) return;
        }
        if (!this.skyRiderGhastActive) return;
        this.touchSubsystemHeartbeat?.("skyRiderGhastActive", 2400);

        const phaseTicks = Main.currentTick - (this.skyRiderPhaseStartTick || Main.currentTick);

        // Pengaman air / stance Peace
        if (this.bot.isInWater || this.combatStance === "peace") {
            this.stopSkyRiderGhast(60, this.bot.isInWater ? "water" : "peace");
            return;
        }

        // FASE 1A: WIND LAUNCH -> SUMMON BLUE-HARNESS HAPPY GHAST
        if (this.skyRiderPhase === "skyrider_launch") {
            this.lastActionLabel = "skyrider_launch";
            const agl = this.getHeightAboveGround(dim, bLoc);
            if (agl >= 2.1 || phaseTicks >= 8) {
                const gSpawn = { x: bLoc.x, y: Math.min(305, Math.max(-50, bLoc.y - 1.2)), z: bLoc.z };
                const mySkyTag = this.getEntityTag("skyrider_ghast");
                const ghast = this.spawnHarnessedHappyGhast(dim, gSpawn, {
                    tag: mySkyTag,
                    baseTag: SKYRIDER_GHAST_TAG,
                    harnessId: SKYRIDER_HARNESS_ID,
                    nameTag: "§bSky-Rider " + this.getBotName(),
                    combatVulnerable: true
                });
                if (!ghast) {
                    this.recordSubsystemFailure?.("air", "skyrider_spawn_fail");
                    this.stopSkyRiderGhast(120, "spawn_fail");
                    return;
                }
                this.skyRiderGhast = ghast;
                this.skyRiderPhase = "skyrider_mounting";
                this.skyRiderPhaseStartTick = Main.currentTick;
                this.recordSubsystemSuccess?.("air");
            }
            return;
        }

        const ghast = this.skyRiderGhast;
        if (!ghast?.isValid) {
            this.triggerSkyRiderBailout(dim, bLoc);
            return;
        }

        // Cek HP Ghast -> Tactical Bailout jika sekarat <= 25% HP!
        try {
            const gh = ghast.getComponent("minecraft:health");
            if (gh && gh.effectiveMax > 0 && gh.currentValue <= gh.effectiveMax * 0.25) {
                this.triggerSkyRiderBailout(dim, ghast.location);
                return;
            }
        } catch {}

        // FASE 1B: MOUNTING BLUE HARNESS (sama persis pola teruji Dreadnought/Travel Ghast)
        if (this.skyRiderPhase === "skyrider_mounting") {
            this.lastActionLabel = "skyrider_mounting";
            try {
                ghast.teleport({ x: bLoc.x, y: Math.min(305, Math.max(-50, bLoc.y - 1.3)), z: bLoc.z }, {
                    dimension: dim,
                    rotation: { x: 0, y: this.ghastLastYaw || 0 },
                    keepVelocity: true,
                    checkForBlocks: false
                });
            } catch {}
            let mounted = false;
            try {
                const r = this.bot.getComponent("minecraft:riding");
                if (r?.entityRidingOn?.id === ghast.id) mounted = true;
            } catch {}
            if (mounted) {
                this.cleanupTempHarness();
                this.skyRiderPhase = "skyrider_combat";
                this.skyRiderPhaseStartTick = Main.currentTick;
                return;
            }
            if (phaseTicks <= 12 && (phaseTicks === 1 || phaseTicks === 3 || phaseTicks === 5 || phaseTicks === 8)) {
                const hSlot = this.ensureTempHarnessSlot(SKYRIDER_HARNESS_ID);
                if (hSlot >= 0) {
                    try { this.bot.selectedSlotIndex = hSlot; } catch {}
                    try { this.bot.interactWithEntity(ghast); } catch {}
                }
                if (phaseTicks >= 3) {
                    const mySkyTag = this.getEntityTag("skyrider_ghast");
                    try { dim.runCommand("replaceitem entity @e[tag=" + mySkyTag + ",c=1] slot.armor.body 0 blue_harness 1"); } catch {}
                    try { ghast.triggerEvent("minecraft:on_harnessed"); } catch {}
                    try { dim.runCommand("ride \"" + this.getBotName() + "\" start_riding @e[tag=" + mySkyTag + ",c=1] teleport_rider"); } catch {}
                }
            }
            if (phaseTicks > 18) {
                this.recordSubsystemFailure?.("air", "skyrider_mount_fail");
                this.stopSkyRiderGhast(100, "mount_fail");
            }
            return;
        }

        // FASE 3: LANDING HALUS KE DARAT
        if (this.skyRiderPhase === "skyrider_landing") {
            this.lastActionLabel = "skyrider_landing";
            const gLoc = ghast.location;
            const groundY = this.getGroundYAt(dim, gLoc.x, gLoc.z, gLoc.y);
            const agl = gLoc.y - groundY;
            if (agl <= 2.3 || phaseTicks > 90) {
                this.stopSkyRiderGhast(60, "landed");
                return;
            }
            const targetLand = { x: gLoc.x, y: groundY + 1.0, z: gLoc.z };
            this.stepKinematicGhastFlight(dim, ghast, targetLand, 0.34, 0.42, false, null);
            return;
        }

        // FASE 2: TACTICAL SKY-RIDER COMBAT + 5 COMBO!
        let target = this.skyRiderTarget;
        if (!target?.isValid || (target.getComponent("minecraft:health")?.currentValue ?? 1) <= 0 || target.dimension?.id !== dim.id) {
            target = this.pickNextSkyRiderTarget(dim, bLoc);
            this.skyRiderTarget = target;
            if (!target) {
                this.beginSkyRiderLanding("area_clear");
                return;
            }
        }

        // Pastikan tetap duduk di punggung Ghast (kalau terpental turun, mount lagi atau bailout)
        let ridingOk = false;
        try {
            const r = this.bot.getComponent("minecraft:riding");
            if (r?.entityRidingOn?.id === ghast.id) ridingOk = true;
        } catch {}
        if (!ridingOk && phaseTicks > 15) {
            this.beginSkyRiderLanding("dismounted");
            return;
        }

        const isAggr = this.combatStance === "agresif" || this.combatStance === "nightmare";
        const isWarden = target.typeId === "minecraft:warden";
        const isDragon = target.typeId === "minecraft:ender_dragon";
        const isBoss = this.isDynamicBossEntity(target);
        const tLoc = target.location;
        const gLoc = ghast.location;

        // COMBO 4: BODYGUARD GUNSHIP PEEL (jika player dikepung di darat -> terbang di atas player, Wind Charge Peel + Splash Healing II + tawarkan kursi!)
        const owner = (this.mode === "bodyguard" || this.mode === "follow") ? this.getProtectedGuardOwner(dim) : null;
        if (owner?.isValid && owner.dimension?.id === dim.id && Main.currentTick - (this.skyRiderLastPeelTick || 0) >= 130) {
            const ownerCrowd = this.scanSkyRiderCrowd(dim, owner.location, 6.0);
            if (ownerCrowd.count >= 2) {
                this.skyRiderLastPeelTick = Main.currentTick;
                this.skyRiderPeelHoverUntilTick = Main.currentTick + 55;
                try {
                    for (const m of ownerCrowd.list) {
                        const dx = m.location.x - owner.location.x;
                        const dz = m.location.z - owner.location.z;
                        const dd = Math.hypot(dx, dz) || 1;
                        m.applyKnockback({ x: (dx / dd) * 1.45, z: (dz / dd) * 1.45 }, 0.52);
                    }
                    try { dim.playSound("breeze_wind_charge.burst", owner.location); } catch {}
                    try { dim.spawnParticle("minecraft:wind_explosion_emitter", owner.location); } catch {}
                } catch {}
                this.dropSkyRiderSplashHealing(dim, owner.location, owner);
                this.notify("§b🛡 [Gunship Peel] §5" + this.getBotName() + " §fmementalkan " + ownerCrowd.count + " mob & heal §a" + owner.name + "§f! (Bisa klik naik Ghast!)");
            }
        }

        // Hitung posisi orbit 3D
        this.skyRiderOrbitAngle += (isAggr ? 0.048 : 0.036) * (this.skyRiderOrbitDir || 1);
        const orbitR = isWarden ? 18.5 : (isDragon ? 15.0 : (isAggr ? 8.5 : 11.5));
        const orbitH = isWarden ? 10.5 : (isAggr ? 7.5 : 10.0);
        let destX = tLoc.x + Math.cos(this.skyRiderOrbitAngle) * orbitR;
        let destZ = tLoc.z + Math.sin(this.skyRiderOrbitAngle) * orbitR;
        let destY = Math.min(300, Math.max(tLoc.y + orbitH, this.getGroundYAt(dim, destX, destZ, tLoc.y) + 5.0));

        // Jika baru saja melakukan Bodyguard Gunship Peel -> melayang rendah di dekat player agar bisa ikut naik 4 kursi!
        if (owner?.isValid && Main.currentTick < (this.skyRiderPeelHoverUntilTick || 0)) {
            destX = owner.location.x + 2.5;
            destZ = owner.location.z + 2.5;
            destY = owner.location.y + 3.2;
        }

        // Clamp pulau The End agar tidak ke void
        if (dim.id === "minecraft:the_end") {
            const rEnd = Math.hypot(destX, destZ);
            if (rEnd > 52) {
                destX = (destX / rEnd) * 50;
                destZ = (destZ / rEnd) * 50;
            }
        }

        const desiredSpd = isAggr ? 0.44 : 0.36;
        this.stepKinematicGhastFlight(dim, ghast, { x: destX, y: destY, z: destZ }, desiredSpd, 0.56, false, null);
        const aimYaw = this.normalizeYawDeg(Math.atan2(-(tLoc.x - gLoc.x), tLoc.z - gLoc.z) * (180 / Math.PI));
        this.syncMountedGhastHead(aimYaw, false);
        try { this.bot.lookAtEntity(target); } catch {}
        this.lastActionLabel = "skyrider:" + target.typeId.replace("minecraft:", "");

        // MOTHERSHIP ALLY DRONE SUMMON (khusus Mode AGRESIF saat naik Sky-Rider Ghast!)
        if (this.combatStance === "agresif" && Main.currentTick % 20 === 0 && typeof this.trySummonAllyDrones === "function") {
            this.trySummonAllyDrones(dim, bLoc, target, "agresif");
        }

        // Eksekusi Mid-Air Multishot lanjutan dari Combo 2 Wind-Lift!
        if (this.skyRiderPendingAirVolleyTick > 0 && Main.currentTick >= this.skyRiderPendingAirVolleyTick) {
            this.skyRiderPendingAirVolleyTick = 0;
            this.fireSkyRiderMultishotFan(dim, bLoc, target);
            this.skyRiderVolleyCount++;
            this.skyRiderLastShotTick = Main.currentTick;
            return;
        }

        // COMBO 1: SKY-DROP MACE SMASH TRIGGER (setelah >= 2 volley & target darat <= 48% HP di Agresif / <= 35% di Steady)
        const th = target.getComponent("minecraft:health");
        const hpPct = (th && th.effectiveMax > 0) ? (th.currentValue / th.effectiveMax) : 1.0;
        const canMaceDrop = !isWarden && !isDragon && !this.isDynamicFlyingEntity(dim, target)
            && this.skyRiderVolleyCount >= (isAggr ? 2 : 3)
            && hpPct <= (isAggr ? 0.50 : 0.35)
            && Math.hypot(tLoc.x - bLoc.x, tLoc.z - bLoc.z) <= 13.5
            && (bLoc.y - tLoc.y) >= 4.0 && (bLoc.y - tLoc.y) <= 16.0;
        if (canMaceDrop) {
            this.skyRiderVolleyCount = 0;
            this.skyRiderMaceDiveActive = true;
            this.skyRiderMaceDiveStartTick = Main.currentTick;
            this.skyRiderMaceDiveTarget = target;
            this.skyRiderBailoutOnly = false;
            this.touchSubsystemHeartbeat?.("skyRiderMaceDiveActive", 160);
            try { dim.runCommand("ride \"" + this.getBotName() + "\" stop_riding"); } catch {}
            try { this.bot.addEffect("resistance", 40, { amplifier: 3, showParticles: false }); } catch {}
            this.notify("§b☄ [Sky-Drop Mace] §5" + this.getBotName() + " §fmelompat dari Ghast → Mace Smash ke §e" + target.typeId.replace("minecraft:", "") + "§f!");
            return;
        }

        // ARSENAL SERANGAN UDARA (tiap 18-24 tick)
        const fireInterval = isAggr ? 18 : 24;
        if (Main.currentTick - (this.skyRiderLastShotTick || 0) >= fireInterval) {
            this.skyRiderLastShotTick = Main.currentTick;
            const cluster = this.scanSkyRiderCrowd(dim, tLoc, 5.8);
            const undeadCount = cluster.undeadCount;

            // 1. COMBO 3: STORM VALKYRIE saat hujan/badai (tiap 5 detik)
            if (this.isRainingOnBot(dim, bLoc) && Main.currentTick - (this.skyRiderLastStormTick || 0) >= 100) {
                this.skyRiderLastStormTick = Main.currentTick;
                if (this.fireSkyRiderStormTrident(dim, bLoc, target)) {
                    this.skyRiderVolleyCount++;
                    return;
                }
            }

            // 2. SPLASH HEALING II ke kerumunan Undead (tiap 7 detik)
            if (undeadCount >= 2 && Main.currentTick - (this.skyRiderLastSplashTick || 0) >= 140) {
                this.skyRiderLastSplashTick = Main.currentTick;
                if (this.dropSkyRiderSplashHealing(dim, tLoc, owner)) {
                    this.skyRiderVolleyCount++;
                    return;
                }
            }

            // 3. COMBO 2: WIND-LIFT + MID-AIR MULTISHOT untuk kerumunan darat (tiap 5.5 detik di Agresif)
            if (isAggr && cluster.count >= 2 && !this.isDynamicFlyingEntity(dim, target) && Main.currentTick - (this.skyRiderLastWindTick || 0) >= 110) {
                this.skyRiderLastWindTick = Main.currentTick;
                if (this.fireSkyRiderWindLift(dim, bLoc, target)) {
                    return;
                }
            }

            // 4. FIREWORK 7-STAR / MULTISHOT FAN untuk kerumunan, atau MAGIC/PRECISION ARROW untuk Boss & target tunggal
            if (cluster.count >= 3 && !this.isPosInSafeZoneOnly(tLoc, dim?.id) && !this.isAnyHumanPlayerNear(dim, tLoc, 7.0)) {
                this.fireSkyRiderMultishotFan(dim, bLoc, target);
                try { this.triggerFireworkAoE(dim, tLoc, isBoss); } catch {}
            } else if (cluster.count >= 2) {
                this.fireSkyRiderMultishotFan(dim, bLoc, target);
            } else if (isWarden || isBoss) {
                this.fireMagicWardenArrow(dim, bLoc, target);
            } else {
                this.fireAerialFallbackArrow(dim, bLoc, target);
            }
            this.skyRiderVolleyCount++;
        }
    }
};
