import { EquipmentSlot, ItemStack, system, TicksPerSecond, world } from "@minecraft/server";

const SUBSYSTEM_BREAKER_CONFIG = {
    mount: { threshold: 3, windowTicks: 600, cooldownTicks: 1200 },       // 60s
    air: { threshold: 3, windowTicks: 600, cooldownTicks: 1200 },         // 60s
    mining: { threshold: 3, windowTicks: 800, cooldownTicks: 900 },       // 45s
    water: { threshold: 3, windowTicks: 600, cooldownTicks: 700 },        // 35s
    llm: { threshold: 3, windowTicks: 1200, cooldownTicks: 3600 },        // 180s
    dynamic_find: { threshold: 3, windowTicks: 800, cooldownTicks: 900 }  // 45s
};

export const FailsafeManager = {
    initFailsafeSystem() {
        if (this.failsafeInitialized) return;
        this.failsafeInitialized = true;
        this.tpsLastWallMs = Date.now();
        this.tpsLastTick = Main.currentTick;
        this.estimatedTps = 20.0;
        this.lastTickCostMs = 0;
        this.lowPowerUntilTick = 0;
        this.watchdogPreventCount = 0;
        this.subsystemHeartbeats = new Map();
        this.circuitBreakers = new Map();
        this.lastSafeSpotByDim = {};
        this.recentDamageHits = [];
        this.lastBurstRescueTick = 0;
        this.lastVoidRescueTick = 0;

        // 1. WATCHDOG HANG PROTECTOR: pasang global hook 1x saja (aman untuk multi-bot!)
        if (!globalThis.__aaipWatchdogHooked) {
            globalThis.__aaipWatchdogHooked = true;
            try {
                if (system.beforeEvents?.watchdogTerminate) {
                    system.beforeEvents.watchdogTerminate.subscribe((ev) => {
                        try {
                            ev.cancel = true;
                            this.watchdogPreventCount = (this.watchdogPreventCount || 0) + 1;
                            this.lowPowerUntilTick = Math.max(this.lowPowerUntilTick || 0, Main.currentTick + 140);
                            console.warn(
                                "[FailsafeManager] Watchdog termination PREVENTED (#" + this.watchdogPreventCount
                                + ", reason=" + String(ev.terminateReason || "hang")
                                + ") -> Low-Power Mode aktif 7 detik."
                            );
                        } catch {}
                    });
                }
            } catch (err) {
                console.warn("[FailsafeManager] watchdogTerminate hook unavailable:", err?.message || err);
            }
        }

        // 2. TPS SAMPLER RINGAN (1x global untuk bot utama, sisanya baca nilai bersama!)
        if (this.botId === "bot_1" || !this.botId) {
            system.runInterval(() => {
                try {
                    this.sampleTpsAndBudget();
                } catch {}
            }, 20);
        }
    },

    sampleTpsAndBudget() {
        const nowMs = Date.now();
        const nowTick = Main.currentTick;
        const dtMs = nowMs - (this.tpsLastWallMs || nowMs);
        const dtTick = nowTick - (this.tpsLastTick || nowTick);
        this.tpsLastWallMs = nowMs;
        this.tpsLastTick = nowTick;
        if (dtMs > 150 && dtTick > 0) {
            const instant = Math.max(1, Math.min(20, (dtTick * 1000) / dtMs));
            const prev = typeof this.estimatedTps === "number" ? this.estimatedTps : 20.0;
            this.estimatedTps = Number((prev * 0.65 + instant * 0.35).toFixed(1));
            if (this.estimatedTps < 15.0) {
                this.lowPowerUntilTick = Math.max(this.lowPowerUntilTick || 0, nowTick + 60);
            }
        }
    },

    isLowPowerMode() {
        if (!this.failsafeInitialized) return false;
        if (Main.currentTick < (this.lowPowerUntilTick || 0)) return true;
        if ((this.estimatedTps || 20) < 15.5) return true;
        if ((this.lastTickCostMs || 0) > 18) return true;
        return false;
    },

    // HEARTBEAT LEASE TRACKER UNTUK FLAG 20Hz & MODE KRITIS
    touchSubsystemHeartbeat(key, maxDurationTicks = 2400) {
        if (!this.subsystemHeartbeats) this.subsystemHeartbeats = new Map();
        const prev = this.subsystemHeartbeats.get(key);
        const startedTick = prev ? prev.startedTick : Main.currentTick;
        this.subsystemHeartbeats.set(key, {
            lastTick: Main.currentTick,
            startedTick,
            maxDurationTicks
        });
    },

    clearSubsystemHeartbeat(key) {
        if (this.subsystemHeartbeats) this.subsystemHeartbeats.delete(key);
    },

    checkActiveFlagLeases(dim, bLoc) {
        if (!this.subsystemHeartbeats) this.subsystemHeartbeats = new Map();
        const now = Main.currentTick;

        const verifyLease = (flagName, isActive, staleLimitTicks, maxDurTicks, recoverFn, breakerName = "") => {
            if (!isActive) {
                this.subsystemHeartbeats.delete(flagName);
                return false;
            }
            let rec = this.subsystemHeartbeats.get(flagName);
            if (!rec) {
                // Pertama kali terlihat aktif tanpa heartbeat -> beri masa tenggang awal
                rec = { lastTick: now, startedTick: now, maxDurationTicks: maxDurTicks };
                this.subsystemHeartbeats.set(flagName, rec);
                return false;
            }
            const staleAge = now - rec.lastTick;
            const totalAge = now - rec.startedTick;
            if (staleAge > staleLimitTicks || totalAge > (rec.maxDurationTicks || maxDurTicks)) {
                console.warn(
                    "[FailsafeManager] Lease Watchdog force-reset flag=" + flagName
                    + " (stale=" + staleAge + "t, total=" + totalAge + "t)"
                );
                this.subsystemHeartbeats.delete(flagName);
                try { recoverFn(); } catch {}
                if (breakerName) this.recordSubsystemFailure(breakerName, "lease_timeout:" + flagName);
                return true;
            }
            return false;
        };

        verifyLease("elytraActive", !!this.elytraActive, 80, 2400, () => {
            try { this.abortElytraImmediate(80); } catch {}
            this.elytraActive = false;
            this.elytraTravelMode = false;
        }, "air");

        verifyLease("skyRiderGhastActive", !!this.skyRiderGhastActive, 80, 2400, () => {
            try { this.stopSkyRiderGhast(80, "failsafe_lease"); } catch {}
            this.skyRiderGhastActive = false;
        }, "air");

        verifyLease("skyRiderMaceDiveActive", !!this.skyRiderMaceDiveActive, 120, 180, () => {
            this.skyRiderMaceDiveActive = false;
            try {
                this.bot.addEffect("slow_falling", 50, { amplifier: 0, showParticles: false });
                this.bot.addEffect("resistance", 40, { amplifier: 3, showParticles: false });
            } catch {}
        }, "air");

        verifyLease("ghastTravelActive", !!this.ghastTravelActive, 80, 2400, () => {
            try { this.stopGhastTravel(80, "failsafe_lease"); } catch {}
            this.ghastTravelActive = false;
        }, "air");

        verifyLease("destrGhastActive", !!this.destrGhastActive, 80, 3200, () => {
            try { this.stopDestructiveGhast(80, "failsafe_lease"); } catch {}
            this.destrGhastActive = false;
        }, "air");

        verifyLease("destrFreefallMaceActive", !!this.destrFreefallMaceActive, 100, 220, () => {
            this.destrFreefallMaceActive = false;
            try {
                this.bot.addEffect("slow_falling", 60, { amplifier: 0, showParticles: false });
                this.bot.addEffect("resistance", 40, { amplifier: 3, showParticles: false });
            } catch {}
        }, "air");

        verifyLease("cavalryActive", !!this.cavalryActive, 80, 2400, () => {
            try { this.abortCavalryImmediate(100, "failsafe_lease"); } catch {}
            this.cavalryActive = false;
        }, "mount");

        verifyLease("travelHorseActive", !!this.travelHorseActive, 80, 2400, () => {
            try { this.stopTravelHorse(80, "failsafe_lease"); } catch {}
            this.travelHorseActive = false;
        }, "mount");

        verifyLease("steadyBlinkStrikeActive", !!this.steadyBlinkStrikeActive, 60, 80, () => {
            this.steadyBlinkStrikeActive = false;
        });

        verifyLease("rageMaceDiveActive", !!this.rageMaceDiveActive, 140, 180, () => {
            this.rageMaceDiveActive = false;
            try { this.bot.addEffect("slow_falling", 40, { amplifier: 0, showParticles: false }); } catch {}
        });

        verifyLease("resyncInProgress", !!this.resyncInProgress, 160, 200, () => {
            this.resyncInProgress = false;
        });
    },

    // PER-SUBSYSTEM CIRCUIT BREAKER
    recordSubsystemFailure(name, reason = "") {
        if (!name) return false;
        if (!this.circuitBreakers) this.circuitBreakers = new Map();
        const cfg = SUBSYSTEM_BREAKER_CONFIG[name] || { threshold: 3, windowTicks: 600, cooldownTicks: 900 };
        const now = Main.currentTick;
        const st = this.circuitBreakers.get(name) || { fails: [], openUntil: 0, trips: 0, lastReason: "" };
        st.fails = st.fails.filter((t) => now - t <= cfg.windowTicks);
        st.fails.push(now);
        st.lastReason = String(reason || "error");
        let trippedNow = false;
        if (st.fails.length >= cfg.threshold) {
            st.openUntil = now + cfg.cooldownTicks;
            st.fails = [];
            st.trips = (st.trips || 0) + 1;
            trippedNow = true;
            console.warn(
                "[FailsafeManager] Circuit Breaker OPEN for [" + name + "] for "
                + Math.round(cfg.cooldownTicks / TicksPerSecond) + "s (reason=" + st.lastReason + ")"
            );
        }
        this.circuitBreakers.set(name, st);
        return trippedNow;
    },

    recordSubsystemSuccess(name) {
        if (!name || !this.circuitBreakers) return;
        const st = this.circuitBreakers.get(name);
        if (st) {
            st.fails = [];
            if (Main.currentTick >= st.openUntil) st.openUntil = 0;
        }
    },

    isSubsystemTripped(name) {
        if (!name || !this.circuitBreakers) return false;
        const st = this.circuitBreakers.get(name);
        if (!st) return false;
        return Main.currentTick < (st.openUntil || 0);
    },

    // CENTRALIZED SAFE TELEPORT GATEWAY
    safeTeleport(dim, targetPos, opts = {}) {
        if (!this.isOnline() || !targetPos) return false;
        const targetDim = dim || this.bot.dimension || overworld;
        const dimId = targetDim?.id || "minecraft:overworld";
        let tx = Number(targetPos.x);
        let ty = Number(targetPos.y);
        let tz = Number(targetPos.z);
        if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz)) return false;

        // Clamp batas Y aman per dimensi
        if (dimId === "minecraft:nether") {
            ty = Math.max(2, Math.min(123, ty));
        } else if (dimId === "minecraft:the_end") {
            ty = Math.max(10, Math.min(240, ty));
            if (opts.keepOnEndIsland) {
                const r = Math.hypot(tx, tz);
                if (r > 52) {
                    tx = (tx / r) * 50;
                    tz = (tz / r) * 50;
                }
            }
        } else {
            ty = Math.max(-58, Math.min(312, ty));
        }

        let finalPos = { x: tx, y: ty, z: tz };
        const loaded = this.isLocationLoaded(targetDim, finalPos);
        if (!loaded && !opts.allowUnloaded) {
            return false;
        }

        // Validasi ruang kepala 2 blok + bebas lava/suffocate (kecuali allowMidAir=true)
        let needsCushion = !!opts.airborneCushion;
        if (loaded && !opts.allowMidAir) {
            try {
                const ix = Math.floor(finalPos.x), iy = Math.floor(finalPos.y), iz = Math.floor(finalPos.z);
                const bFeet = targetDim.getBlock({ x: ix, y: iy, z: iz });
                const bHead = targetDim.getBlock({ x: ix, y: iy + 1, z: iz });
                const bBelow = targetDim.getBlock({ x: ix, y: iy - 1, z: iz });
                const isBad = (b) => {
                    if (!b) return true;
                    const id = (b.typeId || "").toLowerCase();
                    if (id.includes("lava") || id.includes("fire") || id.includes("cactus") || id.includes("sweet_berry")) return true;
                    return !this.isPassableBlock(b) && !this.isWaterBlock(b);
                };
                const belowId = (bBelow?.typeId || "").toLowerCase();
                const unsafeSpot = isBad(bFeet) || isBad(bHead) || belowId.includes("lava") || belowId.includes("magma");
                if (unsafeSpot) {
                    const alt = this.findSafeStandingSpotNear(targetDim, finalPos.x, finalPos.y, finalPos.z, opts.searchRadius || 5, false, false);
                    if (alt) {
                        finalPos = alt;
                    } else if (opts.abortIfUnsafe) {
                        return false;
                    } else {
                        needsCushion = true;
                    }
                } else if (!bBelow || bBelow.isAir || this.isPassableBlock(bBelow)) {
                    // Cek apakah di atas lubang > 3 blok -> beri slow_falling cushion
                    let solidDepth = 0;
                    for (let dy = 1; dy <= 4; dy++) {
                        const bd = targetDim.getBlock({ x: ix, y: iy - dy, z: iz });
                        if (bd && !bd.isAir && !this.isPassableBlock(bd)) {
                            solidDepth = dy;
                            break;
                        }
                    }
                    if (solidDepth === 0 || solidDepth >= 4) needsCushion = true;
                }
            } catch {}
        }

        if (needsCushion) {
            try {
                this.bot.addEffect("slow_falling", 60, { amplifier: 0, showParticles: false });
                this.bot.addEffect("resistance", 40, { amplifier: 3, showParticles: false });
            } catch {}
        }

        try {
            const tpOpt = { dimension: targetDim };
            if (opts.rotation) tpOpt.rotation = opts.rotation;
            if (typeof opts.keepVelocity === "boolean") tpOpt.keepVelocity = opts.keepVelocity;
            if (typeof opts.checkForBlocks === "boolean") tpOpt.checkForBlocks = opts.checkForBlocks;
            this.bot.teleport(finalPos, tpOpt);
            return true;
        } catch (err) {
            console.warn("[FailsafeManager] safeTeleport warn:", err?.message || err);
            return false;
        }
    },

    // ALL-DIMENSION VOID & NETHER ROOF RESCUE
    tickAllDimensionVoidGuard(dim, bLoc) {
        if (!this.isOnline() || !dim || !bLoc) return false;
        if (!this.lastSafeSpotByDim) this.lastSafeSpotByDim = {};
        const dimId = dim.id || "minecraft:overworld";

        // Rekam pijakan darat aman per dimensi
        const safeYMin = dimId === "minecraft:the_end" ? 16 : (dimId === "minecraft:nether" ? 6 : -56);
        const safeYMax = dimId === "minecraft:nether" ? 120 : 308;
        if (this.bot.isOnGround && bLoc.y >= safeYMin && bLoc.y <= safeYMax && !this.bot.isInWater) {
            try {
                const bBelow = dim.getBlock({ x: Math.floor(bLoc.x), y: Math.floor(bLoc.y) - 1, z: Math.floor(bLoc.z) });
                const belowId = (bBelow?.typeId || "").toLowerCase();
                if (bBelow && !bBelow.isAir && !belowId.includes("lava") && !belowId.includes("magma")) {
                    this.lastSafeSpotByDim[dimId] = { x: bLoc.x, y: bLoc.y + 0.15, z: bLoc.z };
                    if (dimId === "minecraft:the_end") {
                        this.lastSafeEndSpot = this.lastSafeSpotByDim[dimId];
                    }
                }
            } catch {}
        }

        if (Main.currentTick - (this.lastVoidRescueTick || 0) < 30) return false;

        // 1. The End Void (< Y:6)
        if (dimId === "minecraft:the_end" && bLoc.y < 6) {
            this.lastVoidRescueTick = Main.currentTick;
            const safeEnd = this.lastSafeSpotByDim[dimId] || this.lastSafeEndSpot || { x: 0, y: 66, z: 0 };
            this.safeTeleport(dim, safeEnd, { airborneCushion: true, allowUnloaded: true, keepOnEndIsland: true });
            this.notify("§d🟣 [End Void Rescue] §5" + this.getBotName() + " §fdiselamatkan kembali ke pulau End aman!");
            return true;
        }

        // 2. Overworld Void (< Y:-62, lubang bedrock / bug addon)
        if (dimId === "minecraft:overworld" && bLoc.y < -62) {
            this.lastVoidRescueTick = Main.currentTick;
            const fallback = this.lastSafeSpotByDim[dimId]
                || (this.homeLocation ? { x: this.homeLocation.x, y: this.homeLocation.y + 0.5, z: this.homeLocation.z } : null)
                || { x: bLoc.x, y: 80, z: bLoc.z };
            this.safeTeleport(dim, fallback, { airborneCushion: true, allowUnloaded: true });
            this.notify("§b🛡 [Overworld Void Rescue] §5" + this.getBotName() + " §fdiselamatkan dari lubang void!");
            return true;
        }

        // 3. Nether Void (< Y:0) atau Tembus Nether Roof (>= Y:127)
        if (dimId === "minecraft:nether" && (bLoc.y < 0 || bLoc.y >= 127)) {
            this.lastVoidRescueTick = Main.currentTick;
            const reason = bLoc.y >= 127 ? "Nether Roof" : "Nether Void";
            const fallback = this.lastSafeSpotByDim[dimId] || { x: bLoc.x, y: 64, z: bLoc.z };
            this.safeTeleport(dim, fallback, { airborneCushion: true, allowUnloaded: true });
            this.notify("§c🛡 [" + reason + " Rescue] §5" + this.getBotName() + " §fdiselamatkan ke lantai Nether aman!");
            return true;
        }
        return false;
    },

    // BURST-DAMAGE (DPS) PRE-EMPTIVE RESCUE: Totem Swap + Instant Gapple + Danger Memory!
    onBotDamageBurstCheck(dim, bLoc, dmg, curHp, cause = "", attacker = null) {
        if (!this.isOnline() || curHp <= 0) return false;
        const now = Main.currentTick;
        if (!Array.isArray(this.recentDamageHits)) this.recentDamageHits = [];
        this.recentDamageHits = this.recentDamageHits.filter((h) => now - h.t <= 30);
        this.recentDamageHits.push({ t: now, dmg: Number(dmg) || 0 });
        const burstDmg = this.recentDamageHits.reduce((acc, h) => acc + h.dmg, 0);

        const highBurst = burstDmg >= 7.5 || (curHp <= 9 && dmg >= 3.5) || curHp <= 6;
        if (!highBurst) return false;

        // Rekam zona bahaya ke Spatial Memory jika tersedia
        try {
            if (typeof this.recordSpatialMemory === "function" && bLoc) {
                const who = attacker?.typeId ? attacker.typeId.replace("minecraft:", "") : (cause || "burst");
                this.recordSpatialMemory("danger", who, dim?.id || "minecraft:overworld", bLoc, "burst=" + Math.round(burstDmg) + "HP");
            }
        } catch {}

        if (now - (this.lastBurstRescueTick || 0) < 55) return false;
        this.lastBurstRescueTick = now;

        let actions = [];

        // 1. Pre-emptive swap Totem of Undying ke Offhand!
        try {
            const eq = this.bot.getComponent("minecraft:equippable");
            const curOff = eq?.getEquipment(EquipmentSlot.Offhand);
            if (eq && curOff?.typeId !== "minecraft:totem_of_undying") {
                const c = this.bot.getComponent("minecraft:inventory")?.container;
                if (c) {
                    for (let i = 0; i < c.size; i++) {
                        const it = c.getItem(i);
                        if (it && it.typeId === "minecraft:totem_of_undying") {
                            eq.setEquipment(EquipmentSlot.Offhand, new ItemStack("minecraft:totem_of_undying", 1));
                            if (curOff) {
                                c.setItem(i, curOff);
                            } else {
                                c.setItem(i, undefined);
                            }
                            actions.push("Totem→Offhand");
                            break;
                        }
                    }
                }
            }
        } catch {}

        // 2. Instant Golden Apple / Enchanted Golden Apple jika HP kritis (<= 11)
        if (curHp <= 11) {
            try {
                const c = this.bot.getComponent("minecraft:inventory")?.container;
                if (c) {
                    let eSlot = -1;
                    let gSlot = -1;
                    for (let i = 0; i < c.size; i++) {
                        const it = c.getItem(i);
                        if (!it) continue;
                        if (it.typeId === "minecraft:enchanted_golden_apple" && eSlot < 0) eSlot = i;
                        else if (it.typeId === "minecraft:golden_apple" && gSlot < 0) gSlot = i;
                    }
                    const chosen = eSlot >= 0 ? eSlot : gSlot;
                    if (chosen >= 0) {
                        const it = c.getItem(chosen);
                        const isEnch = it.typeId === "minecraft:enchanted_golden_apple";
                        if (it.amount <= 1) c.setItem(chosen, undefined);
                        else { it.amount -= 1; c.setItem(chosen, it); }
                        if (isEnch) {
                            this.bot.addEffect("regeneration", 600, { amplifier: 1, showParticles: true });
                            this.bot.addEffect("absorption", 2400, { amplifier: 3, showParticles: true });
                            this.bot.addEffect("resistance", 6000, { amplifier: 0, showParticles: true });
                            this.bot.addEffect("fire_resistance", 6000, { amplifier: 0, showParticles: true });
                            actions.push("EGapple");
                        } else {
                            this.bot.addEffect("regeneration", 100, { amplifier: 1, showParticles: true });
                            this.bot.addEffect("absorption", 2400, { amplifier: 0, showParticles: true });
                            actions.push("Gapple");
                        }
                    }
                }
            } catch {}
        }

        // 3. Emergency micro-shield + knockback disengage jika sekarat <= 6 HP
        if (curHp <= 6) {
            try {
                this.bot.addEffect("resistance", 30, { amplifier: 2, showParticles: false });
                if (attacker?.isValid && bLoc) {
                    const dx = bLoc.x - attacker.location.x;
                    const dz = bLoc.z - attacker.location.z;
                    const d = Math.hypot(dx, dz) || 1;
                    this.bot.applyKnockback({ x: (dx / d) * 1.1, z: (dz / d) * 1.1 }, 0.36);
                    actions.push("Evade");
                }
            } catch {}
        }

        if (actions.length > 0) {
            console.warn(
                "[FailsafeManager] Burst-DPS Rescue (" + Math.round(burstDmg) + " dmg/1.5s, HP=" + Math.round(curHp)
                + "): " + actions.join(" + ")
            );
            this.notify("§6⚡ [Burst Rescue] §5" + this.getBotName() + " §faktif: §e" + actions.join(" + "));
            return true;
        }
        return false;
    },

    getFailsafeStatusSummary() {
        const tps = typeof this.estimatedTps === "number" ? this.estimatedTps.toFixed(1) : "20.0";
        const low = this.isLowPowerMode() ? "§eLOW-POWER" : "§aNORMAL";
        const wd = this.watchdogPreventCount || 0;
        const cost = this.lastTickCostMs || 0;
        const openBreakers = [];
        if (this.circuitBreakers) {
            for (const [k, st] of this.circuitBreakers.entries()) {
                if (Main.currentTick < (st.openUntil || 0)) {
                    const rem = Math.ceil((st.openUntil - Main.currentTick) / TicksPerSecond);
                    openBreakers.push(k + "(" + rem + "s)");
                }
            }
        }
        const bk1 = !!world.getDynamicProperty(this.getInvSaveKey(false));
        const bk2 = !!world.getDynamicProperty(this.getInvSaveKey(true));
        return "TPS=" + tps + " (" + low + "§r, tick=" + cost + "ms) | WatchdogSaved=" + wd
            + " | Breakers=" + (openBreakers.length > 0 ? openBreakers.join(",") : "ALL-OK")
            + " | InvBackup=" + (bk1 ? "Primary" : "-") + "/" + (bk2 ? "Secondary" : "-");
    }
};
