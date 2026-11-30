import { world } from "@minecraft/server";
import { NEUTRAL_UNPROVOKED, dist3 } from "LLM/bot/BotConstants";
import WarManager from "LLM/WarManager";

const ALLY_DRONE_TAG = "ahmad_ally_drone";
const DRONE_IDLE_TIMEOUT_TICKS = 180; // 9 detik tanpa target -> otomatis balik & lenyap!
const DRONE_WAVE_COOLDOWN_TICKS = 440; // 22 detik cooldown antar gelombang Mothership

export const AllyDroneManager = {
    initAllyDroneSystem() {
        this.allyDrones = [];
        this.allyDroneCooldownUntilTick = 0;
        this.allyDroneWaveActive = false;
        this.allyDroneSeq = 0;
        try {
            const saved = world.getDynamicProperty("ahmad_ally_drones_enabled");
            this.allyDronesEnabled = typeof saved === "boolean" ? saved : true;
        } catch {
            this.allyDronesEnabled = true;
        }
        this.cleanupOrphanAllyDrones();
    },

    setAllyDronesEnabled(enabled, player = null) {
        this.allyDronesEnabled = !!enabled;
        try { world.setDynamicProperty("ahmad_ally_drones_enabled", this.allyDronesEnabled); } catch {}
        if (!this.allyDronesEnabled) {
            this.cleanupAllAllyDrones(this.bot?.dimension || overworld, "disabled");
        }
        this.sendFeedback(
            "§5[Mothership Drones] §fSummon Ally Drone (Agresif & Nightmare): " + (this.allyDronesEnabled ? "§a[ON]" : "§c[OFF]"),
            player
        );
        return true;
    },

    cleanupOrphanAllyDrones() {
        const dimIds = ["overworld", "nether", "the_end"];
        for (const id of dimIds) {
            try {
                const d = world.getDimension(id);
                if (!d) continue;
                for (const ent of d.getEntities({ tags: [ALLY_DRONE_TAG] })) {
                    try { if (ent?.isValid) ent.remove(); } catch {}
                }
            } catch {}
        }
    },

    removeDroneSafely(ent, dim = null) {
        if (!ent?.isValid) return;
        const d = ent.dimension || dim || overworld;
        try {
            const tags = ent.getTags?.() || [];
            const uid = tags.find((t) => t.startsWith("ahmad_d_"));
            if (uid) {
                try { d.runCommand("replaceitem entity @e[tag=" + uid + ",c=1] slot.weapon.mainhand 0 air 1"); } catch {}
            }
        } catch {}
        try { d.spawnParticle("minecraft:campfire_tall_smoke_particle", ent.location); } catch {}
        try { ent.remove(); } catch {}
    },

    cleanupAllAllyDrones(dim = null, reason = "clear") {
        const list = Array.isArray(this.allyDrones) ? this.allyDrones : [];
        for (const d of list) {
            try {
                if (d?.entity?.isValid) {
                    this.removeDroneSafely(d.entity, dim);
                }
            } catch {}
        }
        this.allyDrones = [];
        if (this.allyDroneWaveActive) {
            this.allyDroneWaveActive = false;
            if (reason !== "disabled") {
                this.allyDroneCooldownUntilTick = Math.max(this.allyDroneCooldownUntilTick || 0, Main.currentTick + DRONE_WAVE_COOLDOWN_TICKS);
            }
        }
        if (dim) {
            const myDroneTag = this.getEntityTag("ally_drone");
            try {
                for (const ent of dim.getEntities({ tags: [myDroneTag] })) {
                    this.removeDroneSafely(ent, dim);
                }
            } catch {}
        }
    },

    notifyDronesWindLift(liftedEntities) {
        if (!Array.isArray(this.allyDrones) || this.allyDrones.length === 0) return;
        if (!Array.isArray(liftedEntities) || liftedEntities.length === 0) return;
        const until = Main.currentTick + 55;
        for (let i = 0; i < this.allyDrones.length; i++) {
            const d = this.allyDrones[i];
            const tgt = liftedEntities[i % liftedEntities.length];
            if (d && tgt?.isValid) {
                d.focusTarget = tgt;
                d.focusUntilTick = until;
            }
        }
    },

    trySummonAllyDrones(dim, bLoc, primaryTarget = null, tierOverride = null) {
        if (!this.isOnline() || !this.allyDronesEnabled) return false;
        if (this.isLowPowerMode?.()) return false;

        const isNightmare = tierOverride === "nightmare" || this.combatStance === "nightmare" || this.destructiveModeEnabled;
        const isAgresif = !isNightmare && (tierOverride === "agresif" || this.combatStance === "agresif");
        if (!isNightmare && !isAgresif) return false;

        const now = Main.currentTick;
        if (now < (this.allyDroneCooldownUntilTick || 0)) return false;
        if (!Array.isArray(this.allyDrones)) this.allyDrones = [];
        // Bersihkan entri drone mati/hilang sebelum hitung
        this.allyDrones = this.allyDrones.filter((d) => d?.entity?.isValid);
        if (this.allyDrones.length > 0) return false;

        // Jangan summon kalau tidak ada musuh nyata di sekitar
        if (!primaryTarget?.isValid) return false;
        const anchor = (this.destrGhast?.isValid && this.destrGhastActive)
            ? this.destrGhast.location
            : ((this.skyRiderGhast?.isValid && this.skyRiderGhastActive) ? this.skyRiderGhast.location : bLoc);
        if (!anchor) return false;

        const roles = isNightmare
            ? ["striker", "striker", "striker", "kamikaze", "kamikaze"]
            : ["wisp", "wisp", "wisp"];
        const maxLife = isNightmare ? 760 : 640; // 38s Nightmare, 32s Agresif
        let spawned = 0;

        for (let i = 0; i < roles.length; i++) {
            const role = roles[i];
            const ang = (i / roles.length) * Math.PI * 2;
            const spawnPos = {
                x: anchor.x + Math.cos(ang) * 2.6,
                y: Math.min(305, Math.max(-54, anchor.y + 1.8 + (i % 2) * 0.7)),
                z: anchor.z + Math.sin(ang) * 2.6
            };
            try {
                const drone = dim.spawnEntity("minecraft:allay", spawnPos);
                if (!drone?.isValid) continue;
                this.allyDroneSeq = (this.allyDroneSeq || 0) + 1;
                const uidTag = "ahmad_d_" + (this.botId || "bot_1") + "_" + this.allyDroneSeq;
                drone.addTag(ALLY_DRONE_TAG);
                drone.addTag(this.getEntityTag("ally_drone"));
                drone.addTag(this.getOwnerTag());
                drone.addTag(uidTag);
                drone.addTag("ahmad_drone_" + role);

                // Item visual non-drop-player agar Allay 0% menyedot pedang jatuh milik player!
                if (role === "kamikaze") {
                    drone.nameTag = "§4Kamikaze Seeker";
                    try { dim.runCommand("replaceitem entity @e[tag=" + uidTag + ",c=1] slot.weapon.mainhand 0 fire_charge 1"); } catch {}
                } else if (role === "striker") {
                    drone.nameTag = "§cNightmare Striker";
                    try { dim.runCommand("replaceitem entity @e[tag=" + uidTag + ",c=1] slot.weapon.mainhand 0 blaze_rod 1"); } catch {}
                } else {
                    drone.nameTag = "§5Shadow Wisp";
                    try { dim.runCommand("replaceitem entity @e[tag=" + uidTag + ",c=1] slot.weapon.mainhand 0 echo_shard 1"); } catch {}
                }

                try { drone.addEffect("resistance", maxLife + 40, { amplifier: 2, showParticles: false }); } catch {}
                try { drone.addEffect("fire_resistance", maxLife + 40, { amplifier: 0, showParticles: false }); } catch {}
                try {
                    const pName = role === "wisp" ? "minecraft:mob_portal" : "minecraft:basic_flame_particle";
                    dim.spawnParticle(pName, spawnPos);
                } catch {}

                this.allyDrones.push({
                    entity: drone,
                    role,
                    dimId: dim.id || "minecraft:overworld",
                    orbitOffset: ang,
                    spawnedTick: now,
                    lastTargetTick: now,
                    maxLifeTick: now + maxLife,
                    lastAttackTick: 0,
                    focusTarget: primaryTarget,
                    focusUntilTick: now + 60
                });
                spawned++;
            } catch {}
        }

        if (spawned > 0) {
            this.allyDroneWaveActive = true;
            try { dim.playSound("mob.evocation_illager.cast_spell", anchor); } catch {}
            const label = isNightmare
                ? ("§4☠ [Mothership Fleet] §5" + this.getBotName() + " §fmelepas §c3 Striker + 2 Kamikaze Drone§f!")
                : ("§5✦ [Mothership Swarm] §5" + this.getBotName() + " §fmemanggil §d" + spawned + " Shadow Wisp Interceptor§f!");
            this.notify(label);
            return true;
        }
        return false;
    },

    findDroneHostileTarget(dim, refPos) {
        // Jika ada target duel/terminator aktif, izinkan drone membantu mengunci target duel itu
        if (this.terminatorTargetPlayerName) {
            const tp = this.findOnlineHumanPlayer(this.terminatorTargetPlayerName);
            if (tp?.isValid && tp.dimension?.id === dim.id && !this.isPlayerCreativeOrSpectator(tp) && dist3(refPos, tp.location) <= 38) {
                return tp;
            }
        }
        let best = null;
        let bestScore = Infinity;
        try {
            for (const m of dim.getEntities({ location: refPos, maxDistance: 34 })) {
                if (!m?.isValid || m.id === this.bot.id) continue;
                if (this.isFriendlyEntity?.(m)) continue;
                const isRival = !!this.isEnemyEntity?.(m);
                if (m.typeId === "minecraft:player") {
                    if (!isRival || this.isPlayerCreativeOrSpectator(m)) continue;
                } else if (m.typeId === "gm1_sky:aip") {
                    continue;
                }
                if (!isRival && (m.hasTag?.(ALLY_DRONE_TAG) || m.hasTag?.("ahmad_skyrider_ghast") || m.hasTag?.("ahmad_destr_ghast") || m.hasTag?.("ahmad_travel_ghast"))) continue;
                if (!isRival && !this.isDynamicHostileEntity(m, true)) continue;
                if (!isRival && NEUTRAL_UNPROVOKED.has(m.typeId) && this.assistTarget?.id !== m.id) continue;
                const hp = m.getComponent("minecraft:health")?.currentValue ?? 1;
                if (hp <= 0) continue;
                const d = dist3(refPos, m.location);
                let sc = d;
                if (isRival) sc -= 18;
                else if (this.isDynamicBossEntity(m)) sc -= 12;
                else if (this.isDynamicFlyingEntity(dim, m)) sc -= 6;
                if (sc < bestScore) { bestScore = sc; best = m; }
            }
        } catch {}
        return best;
    },

    triggerKamikazeDroneBlast(dim, pos, primaryTarget) {
        if (!dim || !pos) return;
        const inSafe = this.isPosInSafeZoneOnly(pos, dim.id) || this.noBreakMode;
        const nearHuman = this.isAnyHumanPlayerNear(dim, pos, 7.0);
        try {
            try { dim.playSound("random.explode", pos); } catch {}
            try { dim.spawnParticle("minecraft:huge_explosion_emitter", pos); } catch {}
            for (const m of dim.getEntities({ location: pos, maxDistance: 3.8 })) {
                if (!m?.isValid || m.id === this.bot.id) continue;
                if (this.isFriendlyEntity?.(m)) continue;
                const isRival = !!this.isEnemyEntity?.(m);
                if (!isRival && (m.hasTag?.(ALLY_DRONE_TAG) || m.hasTag?.("ahmad_destr_ghast") || m.hasTag?.("ahmad_skyrider_ghast"))) continue;
                if (m.typeId === "minecraft:player") {
                    if (!isRival && (!this.terminatorTargetPlayerName || m.name !== this.terminatorTargetPlayerName)) continue;
                }
                if (!isRival && m.typeId !== "minecraft:player" && !this.isDynamicHostileEntity(m, true)) continue;
                try {
                    m.applyDamage(8.5, { cause: "entityExplosion", damagingEntity: this.bot });
                    const dx = m.location.x - pos.x;
                    const dz = m.location.z - pos.z;
                    const dd = Math.hypot(dx, dz) || 1;
                    m.applyKnockback({ x: (dx / dd) * 1.15, z: (dz / dd) * 1.15 }, 0.45);
                } catch {}
            }
            // Ledakan blok mini HANYA jika Nightmare destructive ON, bukan War No-Break, di luar Zona Aman, dan jauh dari player teman
            if (this.destructiveModeEnabled && !WarManager.isWarNoBreakActive() && !inSafe && !nearHuman && !this.safePlayerMode) {
                try {
                    dim.createExplosion(pos, 1.4, { breaksBlocks: true, causesFire: false, source: this.bot });
                } catch {}
            }
        } catch {}
    },

    // LOOP 5Hz (TIAP 4 TICK): Gerakan Interceptor Drone + Idle Timeout 9 Detik + Auto-Despawn!
    tickAllyDrones4Tick() {
        if (!Array.isArray(this.allyDrones) || this.allyDrones.length === 0) return;
        if (!this.isOnline() || this.combatStance === "peace" || !this.allyDronesEnabled) {
            this.cleanupAllAllyDrones(this.bot?.dimension || overworld, "inactive");
            return;
        }

        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        const mothershipPos = (this.destrGhast?.isValid && this.destrGhastActive)
            ? this.destrGhast.location
            : ((this.skyRiderGhast?.isValid && this.skyRiderGhastActive) ? this.skyRiderGhast.location : bLoc);
        const now = Main.currentTick;
        const survivors = [];
        let idleDespawnedAny = false;

        for (const d of this.allyDrones) {
            const ent = d?.entity;
            if (!ent?.isValid) continue;
            if (ent.dimension?.id !== dim.id) {
                try { ent.remove(); } catch {}
                continue;
            }
            if (now >= d.maxLifeTick) {
                this.removeDroneSafely(ent, dim);
                continue;
            }

            // Pilih target: prioritas Focus-Dash (Wind-Lift) -> hostile terdekat
            let target = null;
            if (d.focusTarget?.isValid && now < (d.focusUntilTick || 0) && d.focusTarget.dimension?.id === dim.id) {
                const hpF = d.focusTarget.getComponent("minecraft:health")?.currentValue ?? 1;
                if (hpF > 0) target = d.focusTarget;
            }
            if (!target) {
                target = this.findDroneHostileTarget(dim, ent.location);
            }

            const eLoc = ent.location;

            if (target?.isValid) {
                d.lastTargetTick = now;
                const tLoc = target.location;
                const aimPos = { x: tLoc.x, y: tLoc.y + 1.0, z: tLoc.z };
                const dx = aimPos.x - eLoc.x;
                const dy = aimPos.y - eLoc.y;
                const dz = aimPos.z - eLoc.z;
                const dist = Math.hypot(dx, dy, dz) || 1;
                const step = d.role === "kamikaze" ? 1.55 : (d.role === "striker" ? 1.35 : 1.20);
                const moveFrac = Math.min(1, step / dist);
                const nextPos = {
                    x: eLoc.x + dx * moveFrac,
                    y: Math.min(308, Math.max(-56, eLoc.y + dy * moveFrac)),
                    z: eLoc.z + dz * moveFrac
                };
                const yaw = Math.atan2(-dx, dz) * (180 / Math.PI);
                try {
                    ent.teleport(nextPos, { dimension: dim, rotation: { x: 0, y: yaw }, keepVelocity: false, checkForBlocks: false });
                } catch {}

                // Jejak partikel ringan (setiap 8 tick agar tetap ramah TPS)
                if (now % 8 === 0 && !this.isLowPowerMode?.()) {
                    try {
                        const pt = d.role === "kamikaze"
                            ? "minecraft:lava_particle"
                            : (d.role === "striker" ? "minecraft:basic_flame_particle" : "minecraft:obsidian_glow_dust_particle");
                        dim.spawnParticle(pt, nextPos);
                    } catch {}
                }

                // Serangan saat masuk jangkauan <= 2.4m!
                if (dist <= 2.45) {
                    if (d.role === "kamikaze") {
                        this.triggerKamikazeDroneBlast(dim, aimPos, target);
                        this.removeDroneSafely(ent, dim);
                        continue; // Kamikaze selesai tugas!
                    }
                    if (now - (d.lastAttackTick || 0) >= 24) {
                        d.lastAttackTick = now;
                        try {
                            const dmg = d.role === "striker" ? 6.5 : 4.8;
                            target.applyDamage(dmg, { cause: "magic", damagingEntity: this.bot });
                            if (d.role === "striker") {
                                try { target.setOnFire(3, true); } catch {}
                            }
                            const kh = Math.hypot(dx, dz) || 1;
                            try { target.applyKnockback({ x: (dx / kh) * 0.45, z: (dz / kh) * 0.45 }, 0.22); } catch {}
                            try { dim.playSound("mob.vex.charge", aimPos); } catch {}
                            try { dim.spawnParticle("minecraft:critical_hit_emitter", aimPos); } catch {}
                        } catch {}
                    }
                }
                survivors.push(d);
            } else {
                // TIDAK ADA TARGET: orbit di sekitar Mothership/Ahmad -> jika idle >= 9 detik (180t), otomatis lenyap!
                const idleAge = now - (d.lastTargetTick || d.spawnedTick);
                if (idleAge >= DRONE_IDLE_TIMEOUT_TICKS) {
                    this.removeDroneSafely(ent, dim);
                    idleDespawnedAny = true;
                    continue;
                }
                const ang = (d.orbitOffset || 0) + (now * 0.08);
                const homePt = {
                    x: mothershipPos.x + Math.cos(ang) * 3.2,
                    y: Math.min(308, Math.max(-56, mothershipPos.y + 2.3)),
                    z: mothershipPos.z + Math.sin(ang) * 3.2
                };
                const dx = homePt.x - eLoc.x;
                const dy = homePt.y - eLoc.y;
                const dz = homePt.z - eLoc.z;
                const dist = Math.hypot(dx, dy, dz) || 1;
                const moveFrac = Math.min(1, 0.9 / dist);
                const yaw = Math.atan2(-dx, dz) * (180 / Math.PI);
                try {
                    ent.teleport(
                        { x: eLoc.x + dx * moveFrac, y: eLoc.y + dy * moveFrac, z: eLoc.z + dz * moveFrac },
                        { dimension: dim, rotation: { x: 0, y: yaw }, keepVelocity: false, checkForBlocks: false }
                    );
                } catch {}
                survivors.push(d);
            }
        }

        this.allyDrones = survivors;
        if (this.allyDrones.length === 0 && this.allyDroneWaveActive) {
            this.allyDroneWaveActive = false;
            this.allyDroneCooldownUntilTick = now + DRONE_WAVE_COOLDOWN_TICKS;
            if (idleDespawnedAny) {
                this.notify("§7[Mothership] Drone kembali ke kegelapan (tidak ada target). Cooldown 22 detik.");
            }
        }
    }
};
