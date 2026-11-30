// RangedCombat: ballistic bow and crossbow aiming, strafing, and 20Hz auto-redraw.
import { EnchantmentTypes, EquipmentSlot, system } from "@minecraft/server";
import { NEUTRAL_UNPROVOKED, dist3 } from "LLM/bot/BotConstants";

const FLYING_RANGED_TARGETS = new Set([
    "minecraft:phantom", "minecraft:ghast", "minecraft:blaze", "minecraft:vex", "minecraft:breeze"
]);

const HIGH_PRIO_RANGED_TARGETS = new Set([
    "minecraft:creeper", "minecraft:skeleton", "minecraft:stray", "minecraft:bogged",
    "minecraft:wither_skeleton", "minecraft:pillager", "minecraft:witch", "minecraft:evocation_illager",
    "minecraft:ravager", "minecraft:vindicator", "minecraft:piglin_brute", "minecraft:hoglin",
    "minecraft:warden", "minecraft:phantom", "minecraft:ghast", "minecraft:blaze", "minecraft:breeze"
]);

export const RangedCombat = {
    // Cek apakah Ahmad punya Bow / Crossbow + Arrow (atau Firework Rocket di offhand untuk Crossbow)
    getRangedWeaponInfo() {
        if (!this.isOnline()) return null;
        const container = this.bot.getComponent("minecraft:inventory")?.container;
        const equippable = this.bot.getComponent("minecraft:equippable");
        if (!container) return null;

        let bowSlot = -1;
        let crossbowSlot = -1;
        let tacticalCbSlot = -1;
        let crossbowEnch = { quickCharge: 0, multishot: 0, piercing: 0 };
        let tacticalEnch = { quickCharge: 0, multishot: 0, piercing: 0 };
        let arrowCount = 0;
        let offhandRocket = false;

        const readCbEnchants = (item) => {
            const out = { quickCharge: 0, multishot: 0, piercing: 0 };
            try {
                const ench = item.getComponent("minecraft:enchantable");
                if (!ench) return out;
                const getLvl = (id) => {
                    try {
                        const t = EnchantmentTypes.get(id);
                        const e = (t ? ench.getEnchantment(t) : null) || ench.getEnchantment(id);
                        return e && Number.isFinite(e.level) ? e.level : 0;
                    } catch {
                        return 0;
                    }
                };
                out.quickCharge = getLvl("quick_charge");
                out.multishot = getLvl("multishot");
                out.piercing = getLvl("piercing");
            } catch {}
            return out;
        };

        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            const id = it.typeId.toLowerCase();
            if (id === "minecraft:arrow") {
                arrowCount += it.amount;
            } else if (id === "minecraft:bow" && bowSlot < 0) {
                bowSlot = i;
            } else if (id === "minecraft:crossbow") {
                if (it.nameTag === "§bCrossbow Taktis Ahmad") {
                    tacticalCbSlot = i;
                    tacticalEnch = readCbEnchants(it);
                } else if (crossbowSlot < 0) {
                    crossbowSlot = i;
                    crossbowEnch = readCbEnchants(it);
                }
            }
        }
        try {
            const off = equippable?.getEquipment(EquipmentSlot.Offhand);
            if (off?.typeId === "minecraft:arrow") arrowCount += off.amount;
            else if (off?.typeId === "minecraft:firework_rocket") offhandRocket = true;
        } catch {}

        if (tacticalCbSlot >= 0 && arrowCount > 0) {
            return { slot: tacticalCbSlot, isCrossbow: true, arrowCount, ...tacticalEnch };
        }
        if (crossbowSlot >= 0 && (arrowCount > 0 || offhandRocket) && (bowSlot < 0 || crossbowSlot < bowSlot)) {
            return { slot: crossbowSlot, isCrossbow: true, arrowCount: arrowCount + (offhandRocket ? 1 : 0), ...crossbowEnch };
        }
        if (bowSlot >= 0 && arrowCount > 0) {
            return { slot: bowSlot, isCrossbow: false, arrowCount, quickCharge: 0, multishot: 0, piercing: 0 };
        }
        if (crossbowSlot >= 0 && (arrowCount > 0 || offhandRocket)) {
            return { slot: crossbowSlot, isCrossbow: true, arrowCount: arrowCount + (offhandRocket ? 1 : 0), ...crossbowEnch };
        }
        return null;
    },

    // Cek apakah jalur terbang panah BENAR-BENAR BERSIH dengan multi-raycast (kepala/dada/kaki + lebar panah + busur gravitasi)!
    hasClearArrowShot(dim, bLoc, target) {
        if (!dim || !bLoc || !target?.isValid) return false;
        // Cek apakah sudut berdiri ini baru saja ditandai 3x miss tanpa damage -> paksa reposisi dulu!
        if (this.badShotAngleMap) {
            const bad = this.badShotAngleMap.get(target.id);
            if (bad && Main.currentTick < bad.untilTick && dist3(bLoc, bad.fromPos) < 3.0) {
                return false;
            }
        }
        try {
            const eye = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
            const tLoc = target.location;
            const tid = target.typeId;
            const cy = tid === "minecraft:phantom" ? 0.25
                : (tid === "minecraft:spider" || tid === "minecraft:cave_spider" ? 0.45
                : (tid === "minecraft:creeper" ? 0.85
                : (tid === "minecraft:ender_dragon" ? 2.20
                : (tid === "minecraft:end_crystal" ? 0.90
                : (tid === "minecraft:warden" ? 1.50 : 1.05)))));

            const isArrowPassable = (blk) => {
                if (!blk || blk.isAir) return true;
                const hid = (blk.typeId || "").toLowerCase();
                return hid.includes("vine") || hid.includes("grass") || hid.includes("fern") || hid.includes("flower")
                    || hid.includes("torch") || hid.includes("sapling") || hid.includes("deadbush") || hid.includes("sugar_cane");
            };

            const rayClear = (from, to) => {
                const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
                const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (dist < 1.1) return true;
                const hit = dim.getBlockFromRay(from, { x: dx / dist, y: dy / dist, z: dz / dist }, {
                    maxDistance: Math.max(0.8, dist - 0.55),
                    includePassableBlocks: false,
                    includeLiquidBlocks: false
                });
                return !hit?.block || isArrowPassable(hit.block);
            };

            const distH = Math.hypot(tLoc.x - eye.x, tLoc.z - eye.z);
            if (distH < 1.2) return true;
            const sideX = -(tLoc.z - eye.z) / distH;
            const sideZ = (tLoc.x - eye.x) / distH;

            // 1. Cek 3 titik utama (dada, kepala, sisi samping lebar panah) — minimal 2 titik bersih!
            const chestPt = { x: tLoc.x, y: tLoc.y + cy, z: tLoc.z };
            const headPt = { x: tLoc.x, y: tLoc.y + cy + (tid === "minecraft:warden" ? 0.85 : 0.45), z: tLoc.z };
            const leftPt = { x: tLoc.x + sideX * 0.28, y: tLoc.y + cy, z: tLoc.z + sideZ * 0.28 };
            const rightPt = { x: tLoc.x - sideX * 0.28, y: tLoc.y + cy, z: tLoc.z - sideZ * 0.28 };

            let clearHits = 0;
            if (rayClear(eye, chestPt)) clearHits++;
            if (rayClear(eye, headPt)) clearHits++;
            if (rayClear(eye, leftPt) && rayClear(eye, rightPt)) clearHits++;
            if (clearHits < 2) return false;

            // 2. Cek puncak busur gravitasi di titik tengah lintasan (jarak > 8m) agar panah tidak menghantam bibir tebing/atap di depan target!
            if (distH >= 8.0) {
                const arcLift = Math.min(2.6, 0.012 * distH * distH);
                const midPt = {
                    x: (eye.x + chestPt.x) * 0.5,
                    y: (eye.y + chestPt.y) * 0.5 + arcLift * 0.65,
                    z: (eye.z + chestPt.z) * 0.5
                };
                if (!rayClear(eye, midPt) || !rayClear(midPt, chestPt)) {
                    return false;
                }
            }
            return true;
        } catch {
            return false;
        }
    },

    // Track consecutive zero-damage ranged shots against the same target from the same spot (3 misses -> mark angle bad for 10s!).
    recordRangedShotProgress(bLoc, target) {
        if (!target?.isValid || !bLoc) return;
        const hp = target.getComponent("minecraft:health")?.currentValue;
        if (typeof hp !== "number") return;
        const now = Main.currentTick;
        if (this.rangedMissTrackId === target.id && this.rangedMissTrackPos && dist3(bLoc, this.rangedMissTrackPos) < 3.0) {
            if (hp < (this.rangedMissTrackHp ?? hp) - 0.5) {
                this.rangedMissTrackHp = hp;
                this.rangedMissStreak = 0;
            } else {
                this.rangedMissStreak = (this.rangedMissStreak || 0) + 1;
                if (this.rangedMissStreak >= 3) {
                    if (!this.badShotAngleMap) this.badShotAngleMap = new Map();
                    this.badShotAngleMap.set(target.id, {
                        fromPos: { x: bLoc.x, y: bLoc.y, z: bLoc.z },
                        untilTick: now + 200
                    });
                    this.rangedMissStreak = 0;
                    this.cancelRangedDraw();
                }
            }
        } else {
            this.rangedMissTrackId = target.id;
            this.rangedMissTrackHp = hp;
            this.rangedMissTrackPos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
            this.rangedMissStreak = 0;
        }
    },

    // Kunci rotasi kepala INSTAN memakai posisi mata ASLI (getHeadLocation -> akurat saat berdiri, berkuda, tangga, gliding, maupun berenang!)
    aimBotAtPoint(bLoc, aimPt) {
        let eyePos = null;
        try {
            const hl = this.bot?.getHeadLocation?.();
            if (hl && Number.isFinite(hl.x) && Number.isFinite(hl.y) && Number.isFinite(hl.z)) {
                eyePos = hl;
            }
        } catch {}
        if (!eyePos) {
            const eyeOff = this.bot?.isSwimming ? 0.45 : (this.bot?.isGliding ? 0.65 : (this.bot?.getComponent("minecraft:riding") ? 2.15 : 1.62));
            eyePos = { x: bLoc.x, y: bLoc.y + eyeOff, z: bLoc.z };
        }
        const dx = aimPt.x - eyePos.x;
        const dy = aimPt.y - eyePos.y;
        const dz = aimPt.z - eyePos.z;
        const horiz = Math.hypot(dx, dz) || 0.0001;
        const yaw = Math.atan2(-dx, dz) * (180 / Math.PI);
        const pitch = Math.max(-89, Math.min(89, -Math.atan2(dy, horiz) * (180 / Math.PI)));
        try { this.bot.lookAtLocation(aimPt); } catch {}
        try { this.bot.setRotation({ x: pitch, y: yaw }); } catch {}
    },

    // Tentukan apakah musuh ini ideal ditembak dengan panah (Bow/Crossbow) vs tebas langsung dengan Pedang!
    shouldUseRangedCombat(target, dist) {
        if (!target?.isValid) return false;
        if (this.bot?.isInWater) return false; // panah lambat & tenggelam di dalam air
        const id = target.typeId;
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        // Saat Mode Rage:
        // - Override Anti-Kepung: jika ada mob apa pun (termasuk Vex!) masuk <= 5.5m -> BATAL busur & beralih ke Close Combat Rage!
        // - Vex / mob terbang rendah (<= 6.5m) -> langsung Close Combat Rage (Sweeping + Shield Bash + Leap Slam)!
        const isFlyingTarget = this.isDynamicFlyingEntity(dim, target);
        if (this.rageModeActive) {
            if (id !== "minecraft:warden") {
                const closeSwarm = this.countCloseCrowdHostiles(dim, bLoc, 5.5);
                if (closeSwarm.count >= 1) return false;
            }
            const isHighFlying = isFlyingTarget && id !== "minecraft:vex" && (dist > 6.5 || (target.location.y - bLoc.y) > 3.5);
            const isFarVex = id === "minecraft:vex" && dist > 6.5;
            const allowRageRanged = id === "minecraft:warden" || isHighFlying || isFarVex || dist > 9.5;
            if (!allowRageRanged) return false;
        }
        const info = this.getRangedWeaponInfo();
        if (!info) return false;
        // Wither <= 50.8% HP (atau sedang spawn/mau meledak mati): JANGAN pakai panah lagi (Wither Armor kebal proyektil!); jika heal > 51.5% otomatis tembak lagi!
        if (id === "minecraft:wither") {
            const ws = this.getWitherCombatState(target);
            if (ws.spawning || ws.dying || ws.phase2Armor) return false;
            return dist >= 6.0 && dist <= 26 && this.hasClearArrowShot(this.bot.dimension || overworld, this.bot.location, target);
        }
        let inRange = false;
        if (id === "minecraft:ender_dragon" || id === "minecraft:end_crystal" || id === "minecraft:ender_crystal") inRange = dist >= 4.0 && dist <= 58;
        else if (id === "minecraft:warden") inRange = dist >= 6.8 && dist <= 28;
        else if (isFlyingTarget) inRange = dist >= 2.8 && dist <= 26;
        else inRange = dist > 6.0 && dist <= 26; // Zona Jarak Jauh bersih (> 6.0m); 3.4-6.0m untuk Mid-Range Spear & 0-3.3m Pedang+Shield!

        if (!inRange) return false;
        // Wajib jalur tembak bersih dari daun/kaca/pagar/semak agar tidak nembak tembok/daun sia-sia!
        return this.hasClearArrowShot(dim, bLoc, target);
    },

    // Hitung titik bidik ballistik PRESISI sesuai fisika panah Bedrock asli:
    // - Kecepatan awal sesuai lama tarik busur ASLI (power = (p^2 + 2p)/3 * 3.0 -> 0% meleset jatuh pendek saat Rage/Rapid-Draw!)
    // - Memakai getHeadLocation() - 0.10 (titik spawn panah asli), abaikan vy palsu -0.0784 saat mob di tanah, & kompensasi drag 0.99 + gravitasi 0.05!
    computeBallisticAimPoint(bLoc, target, isCrossbow = false, chargeTicks = 18) {
        let eyePos = null;
        try {
            const hl = this.bot?.getHeadLocation?.();
            if (hl && Number.isFinite(hl.x) && Number.isFinite(hl.y) && Number.isFinite(hl.z)) eyePos = hl;
        } catch {}
        const eyeX = eyePos ? eyePos.x : bLoc.x;
        const eyeY = eyePos ? eyePos.y : (bLoc.y + 1.62);
        const eyeZ = eyePos ? eyePos.z : bLoc.z;
        const arrowSpawnY = eyeY - 0.10;

        const tLoc = target.location;
        const tid = target.typeId;
        const centerOffsetY = tid === "minecraft:phantom" ? 0.30
            : (tid === "minecraft:spider" || tid === "minecraft:cave_spider" ? 0.45
            : (tid === "minecraft:creeper" ? 0.90
            : (tid === "minecraft:warden" ? 1.55
            : (tid === "minecraft:wither_skeleton" ? 1.35
            : (tid === "minecraft:ravager" ? 1.25 : 1.05)))));

        // Kecepatan awal panah AKURAT sesuai kurva charge vanilla Bedrock!
        const pull = Math.max(0.45, Math.min(1.0, (chargeTicks || 18) / 20));
        const bowPower = (pull * pull + pull * 2) / 3;
        const v0 = isCrossbow ? 3.15 : Math.max(1.55, bowPower * 3.0);

        let vx = 0, vy = 0, vz = 0;
        try {
            const vel = target.getVelocity();
            if (vel) {
                vx = Number.isFinite(vel.x) ? vel.x : 0;
                vy = Number.isFinite(vel.y) ? vel.y : 0;
                vz = Number.isFinite(vel.z) ? vel.z : 0;
            }
        } catch {}
        // Kompensasi sisa gerak menyamping bot sendiri jika belum 100% berhenti
        let bvx = 0, bvz = 0;
        try {
            const bv = this.bot?.getVelocity?.();
            if (bv) {
                bvx = Number.isFinite(bv.x) ? bv.x : 0;
                bvz = Number.isFinite(bv.z) ? bv.z : 0;
            }
        } catch {}

        // 2 iterasi kalibrasi waktu terbang & kompensasi drag 0.99 + gravitasi 0.05
        let leadX = tLoc.x;
        let leadZ = tLoc.z;
        let leadY = tLoc.y + centerOffsetY;
        let leadT = Math.min(18, (Math.hypot(tLoc.x - eyeX, tLoc.z - eyeZ) || 1) / v0);

        for (let iter = 0; iter < 2; iter++) {
            const ldx = Math.max(-2.8, Math.min(2.8, (vx * 0.68 - bvx * 0.45) * leadT));
            const ldz = Math.max(-2.8, Math.min(2.8, (vz * 0.68 - bvz * 0.45) * leadT));
            // Abaikan vy palsu (-0.0784) saat mob berdiri/berjalan di atas tanah!
            const ldy = target.isOnGround ? 0 : Math.max(-2.0, Math.min(2.0, vy * leadT * 0.40));
            leadX = tLoc.x + ldx;
            leadZ = tLoc.z + ldz;
            leadY = tLoc.y + centerOffsetY + ldy;

            const hD = Math.hypot(leadX - eyeX, leadZ - eyeZ) || 1;
            const dY0 = leadY - arrowSpawnY;
            const d3 = Math.hypot(hD, dY0) || 1;
            const vh = Math.max(0.8, v0 * (hD / d3));
            const arg = Math.max(0.08, 1 - 0.01 * (hD / vh));
            leadT = Math.min(22, Math.log(arg) / Math.log(0.99));
        }

        const S = (1 - Math.pow(0.99, leadT)) / 0.01;
        const gravityDrop = 5.0 * (leadT - S) + 0.025 * leadT;
        // Kompensasi titik spawn panah 0.10 blok di bawah mata + drop gravitasi presisi
        return { x: leadX, y: leadY + gravityDrop + 0.10, z: leadZ };
    },

    cancelRangedDraw() {
        const hadVolley = !!this.rageWindVaultVolleyActive;
        if (!this.rangedDrawing && !this.rangedTarget && !this.rangedCrossbowFireTick && !this.rangedAutoRedrawUntilTick && !hadVolley) return;
        this.rangedDrawing = false;
        this.rangedTarget = null;
        this.rangedDrawStartTick = 0;
        this.rangedCrossbowFireTick = 0;
        this.rangedAutoRedrawUntilTick = 0;
        this.rageWindVaultVolleyActive = false;
        this.rageWindVaultWavesLeft = 0;
        this.rageWindVaultPrimary = null;
        try { this.bot?.stopUsingItem(); } catch {}
    },

    // Collect distinct visible hostile targets below/around Ahmad for the Rage Wind-Vault aerial multi-target volley.
    getWindVaultVolleyTargets(dim, bLoc, primaryTarget = null, maxTargets = 6) {
        const list = [];
        const seen = new Set();
        try {
            for (const e of dim.getEntities({ location: bLoc, maxDistance: 26 })) {
                if (!e?.isValid || e.id === this.bot?.id || e.id === this.cavalryHorse?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (!this.isDynamicHostileEntity(e, true)) continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id && e.id !== primaryTarget?.id) continue;
                if (e.typeId === "minecraft:wither") {
                    const ws = this.getWitherCombatState(e);
                    if (ws.spawning || ws.dying || ws.phase2Armor) continue;
                }
                const d = dist3(bLoc, e.location);
                if (d < 2.2 || d > 26.0) continue;
                if (!this.hasClearArrowShot(dim, bLoc, e)) continue;
                seen.add(e.id);
                const prioBonus = (primaryTarget?.isValid && e.id === primaryTarget.id ? -6 : 0)
                    + (HIGH_PRIO_RANGED_TARGETS.has(e.typeId) ? -3 : 0);
                list.push({ entity: e, score: d + prioBonus });
            }
        } catch {}
        list.sort((a, b) => a.score - b.score);
        return list.slice(0, maxTargets).map((x) => x.entity);
    },

    // Fire one real ballistic arrow from Ahmad's eye position toward a specific target (with optional fan spread).
    fireAerialVolleyArrow(dim, bLoc, target, spreadYawDeg = 0, snapHead = false) {
        if (!this.isOnline() || !dim || !target?.isValid) return false;
        let eyePos = null;
        try {
            const hl = this.bot?.getHeadLocation?.();
            if (hl && Number.isFinite(hl.x) && Number.isFinite(hl.y) && Number.isFinite(hl.z)) eyePos = hl;
        } catch {}
        const eye = eyePos || { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
        const aimPt = this.computeBallisticAimPoint(bLoc, target, true, 20);
        if (snapHead) this.aimBotAtPoint(bLoc, aimPt);

        let dx = aimPt.x - eye.x;
        const dy = aimPt.y - (eye.y - 0.10);
        let dz = aimPt.z - eye.z;
        if (spreadYawDeg) {
            const rad = spreadYawDeg * (Math.PI / 180);
            const c = Math.cos(rad), s = Math.sin(rad);
            const ndx = dx * c - dz * s;
            const ndz = dx * s + dz * c;
            dx = ndx;
            dz = ndz;
        }
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const ux = dx / len, uy = dy / len, uz = dz / len;
        const speed = 3.15;
        const spawnPos = { x: eye.x + ux * 1.15, y: (eye.y - 0.10) + uy * 1.15, z: eye.z + uz * 1.15 };

        try {
            const arrow = dim.spawnEntity("minecraft:arrow", spawnPos);
            const proj = arrow.getComponent("minecraft:projectile");
            if (proj) {
                proj.owner = this.bot;
                proj.shoot({ x: ux * speed, y: uy * speed, z: uz * speed });
                system.runTimeout(() => {
                    try { if (arrow?.isValid) arrow.remove(); } catch {}
                }, 60);
                return true;
            }
            try { arrow.remove(); } catch {}
        } catch {}
        return false;
    },

    // Multi-target aerial arrow volley during Rage Wind-Vault hang-time (4-5 waves x 3 arrows = 12-15 arrows across enemies).
    tickRageWindVaultVolley() {
        if (!this.rageWindVaultVolleyActive) return false;
        const now = Main.currentTick;
        const elapsed = now - (this.rageWindVaultStartTick || now);
        if (!this.isOnline() || !this.rageModeActive || this.eatingFoodId || this.bot.isInWater
            || elapsed >= 38 || (this.bot.isOnGround && elapsed >= 7)) {
            this.rageWindVaultVolleyActive = false;
            this.rageWindVaultWavesLeft = 0;
            this.rageWindVaultPrimary = null;
            try { this.bot?.removeEffect("slow_falling"); } catch {}
            this.rangedCooldownUntilTick = now + 3;
            this.rangedAutoRedrawUntilTick = now + 12;
            return false;
        }

        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        if (elapsed % 3 === 0) {
            try { dim.spawnParticle("minecraft:basic_flame_particle", { x: bLoc.x, y: bLoc.y + 0.9, z: bLoc.z }); } catch {}
        }

        const primary = this.rageWindVaultPrimary?.isValid ? this.rageWindVaultPrimary : this.rangedTarget;
        if (primary?.isValid && now < (this.rageWindVaultNextWaveTick || 0)) {
            const aimPt = this.computeBallisticAimPoint(bLoc, primary, true, 20);
            this.aimBotAtPoint(bLoc, aimPt);
            return true;
        }

        if ((this.rageWindVaultWavesLeft || 0) <= 0) {
            // Wait gently until touchdown, then clear slow_falling immediately on landing.
            if (primary?.isValid) {
                const aimPt = this.computeBallisticAimPoint(bLoc, primary, true, 20);
                this.aimBotAtPoint(bLoc, aimPt);
            }
            return true;
        }

        const targets = this.getWindVaultVolleyTargets(dim, bLoc, primary, 6);
        if (targets.length === 0) {
            this.rageWindVaultVolleyActive = false;
            this.rageWindVaultWavesLeft = 0;
            this.rageWindVaultPrimary = null;
            try { this.bot?.removeEffect("slow_falling"); } catch {}
            return false;
        }

        const waveIdx = this.rageWindVaultWaveIdx || 0;
        const shots = [];
        if (targets.length >= 3) {
            for (let k = 0; k < 3; k++) {
                shots.push({ target: targets[(waveIdx * 3 + k) % targets.length], spread: 0 });
            }
        } else if (targets.length === 2) {
            shots.push({ target: targets[0], spread: 0 });
            shots.push({ target: targets[1], spread: 0 });
            shots.push({ target: targets[waveIdx % 2], spread: waveIdx % 2 === 0 ? -2.2 : 2.2 });
        } else {
            shots.push({ target: targets[0], spread: -2.4 });
            shots.push({ target: targets[0], spread: 0 });
            shots.push({ target: targets[0], spread: 2.4 });
        }

        if (typeof this.rangedHotbarSlot === "number" && this.rangedHotbarSlot >= 0 && this.bot.selectedSlotIndex !== this.rangedHotbarSlot) {
            try { this.bot.selectedSlotIndex = this.rangedHotbarSlot; } catch {}
        }

        let fired = 0;
        for (let i = 0; i < shots.length; i++) {
            const s = shots[i];
            if (this.fireAerialVolleyArrow(dim, bLoc, s.target, s.spread, i === 0)) fired++;
        }
        if (fired > 0) {
            try { dim.playSound("random.bow", bLoc); } catch {}
            try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: bLoc.x, y: bLoc.y + 1.4, z: bLoc.z }); } catch {}
        }

        this.rageWindVaultWaveIdx = waveIdx + 1;
        this.rageWindVaultWavesLeft = (this.rageWindVaultWavesLeft || 1) - 1;
        this.rageWindVaultNextWaveTick = now + 4;
        this.lastActionLabel = "rage_wind_vault_volley(" + targets.length + "t)";

        // Final wave finisher: trigger Rage Storm Finisher on the primary target after arrow travel time.
        if (this.rageWindVaultWavesLeft <= 0 && shots[0]?.target?.isValid) {
            const finTarget = shots[0].target;
            const finDim = dim;
            const dFin = dist3(bLoc, finTarget.location);
            const hitDelay = Math.max(3, Math.min(11, Math.round(dFin / 3.0)));
            system.runTimeout(() => {
                try {
                    if (this.isOnline() && finTarget?.isValid) {
                        this.triggerRageStormFinisher(finDim, finTarget);
                    }
                } catch {}
            }, hitDelay);
        }
        return true;
    },

    // Gerakan strafe kiri-kanan + mundur memakai moveRelative() -> TIDAK PERNAH memutar kepala / merusak bidikan panah!
    applyRangedStrafe(dim, bLoc, target, d) {
        if (Main.currentTick - (this.rangedLastStrafeTick || 0) >= 36) {
            this.rangedLastStrafeTick = Main.currentTick;
            this.rangedStrafeDir = (this.rangedStrafeDir || 1) * -1;
        }
        const dx = target.location.x - bLoc.x;
        const dz = target.location.z - bLoc.z;
        const horiz = Math.hypot(dx, dz) || 1;
        const ux = dx / horiz;
        const uz = dz / horiz;

        const dir = this.rangedStrafeDir || 1;
        // Vektor kanan relatif terhadap arah hadap ke target (untuk cek lantai aman)
        const rx = -uz;
        const rz = ux;

        const tid = target.typeId;
        const wantBack = (tid === "minecraft:warden" && d < 19.0)
            || (tid === "minecraft:ravager" && d < 10.5)
            || (tid === "minecraft:creeper" && d < 5.5)
            || ((tid === "minecraft:vindicator" || tid === "minecraft:piglin_brute" || tid === "minecraft:wither_skeleton") && d < 8.5)
            || (d < 7.5 && !FLYING_RANGED_TARGETS.has(tid));
        const backFwd = wantBack ? -0.9 : (d > 19 ? 0.55 : 0.0);
        const leftRight = dir * 0.75;

        // Verifikasi titik langkah 2 blok ke arah strafe+mundur aman (berlantai solid, bukan jurang/lava/air)
        const worldMx = rx * leftRight + ux * backFwd;
        const worldMz = rz * leftRight + uz * backFwd;
        const mLen = Math.hypot(worldMx, worldMz) || 1;
        const checkX = Math.floor(bLoc.x + (worldMx / mLen) * 2.0);
        const checkZ = Math.floor(bLoc.z + (worldMz / mLen) * 2.0);
        const fy = Math.floor(bLoc.y);

        try {
            const gy = this.findGroundY(dim, checkX, checkZ, fy, false);
            if (gy !== null && Math.abs(gy - fy) <= 1 && !this.hasAdjacentLava(dim, { x: checkX, y: gy, z: checkZ })) {
                this.bot.moveRelative(leftRight, backFwd, 0.85);
            } else {
                // Jika mundur mentok tembok/sudut ruangan -> tetap geser menyamping (strafe murni) biar tidak diam di pojok!
                const sideX = Math.floor(bLoc.x + rx * dir * 2.0);
                const sideZ = Math.floor(bLoc.z + rz * dir * 2.0);
                const sideGy = this.findGroundY(dim, sideX, sideZ, fy, false);
                if (sideGy !== null && Math.abs(sideGy - fy) <= 1 && !this.hasAdjacentLava(dim, { x: sideX, y: sideGy, z: sideZ })) {
                    this.bot.moveRelative(leftRight, 0.0, 0.85);
                } else {
                    this.bot.stopMoving();
                    this.rangedStrafeDir = dir * -1;
                }
            }
        } catch {}
    },

    // Mulai atau lanjutkan tembakan panah (dipanggil dari tryAutoCombat di tick 10)
    startOrContinueRangedAttack(dim, bLoc, target, d) {
        if (this.rageWindVaultVolleyActive) {
            if (target?.isValid) this.rageWindVaultPrimary = target;
            return true;
        }
        const info = this.getRangedWeaponInfo();
        if (!info) {
            this.cancelRangedDraw();
            return false;
        }
        if (this.eatingFoodId) {
            this.cancelRangedDraw();
            return false;
        }
        // Pastikan Shield sneak mati saat menarik/menembak panah agar strafe tetap lincah!
        this.setShieldBlocking(false);

        // Pastikan bow/crossbow yang tepat (exact ID, bukan bowl!) ada di hotbar (slot 0..8) dan terpilih
        const container = this.bot.getComponent("minecraft:inventory")?.container;
        if (!container) {
            this.cancelRangedDraw();
            return false;
        }
        let hotSlot = info.slot;
        try {
            if (hotSlot >= 9) {
                const dst = this.pickFreshHotbarSlot(container, 0);
                const slotDst = container.getItem(dst);
                const wep = container.getItem(hotSlot);
                container.setItem(dst, wep);
                container.setItem(hotSlot, slotDst);
                hotSlot = dst;
                this.refreshHeldSlotVisual(dst, wep);
            } else if (this.bot.selectedSlotIndex !== hotSlot) {
                this.bot.selectedSlotIndex = hotSlot;
            }
        } catch {
            this.cancelRangedDraw();
            return false;
        }

        const cbReload = Math.max(14, 29 - (info.quickCharge || 0) * 5);
        const chargeTarget = info.isCrossbow ? cbReload : (this.rageModeActive ? 15 : 18);
        const aimPt = this.computeBallisticAimPoint(bLoc, target, info.isCrossbow, chargeTarget);
        // Kunci kepala DULU sebelum moveRelative agar arah strafe sesuai posisi musuh!
        this.aimBotAtPoint(bLoc, aimPt);
        const heldNow = this.rangedDrawing ? (Main.currentTick - (this.rangedDrawStartTick || Main.currentTick)) : 0;
        if (!this.rangedDrawing || heldNow < chargeTarget - 4) {
            this.applyRangedStrafe(dim, bLoc, target, d);
        } else {
            try { this.bot.stopMoving(); } catch {}
        }
        this.aimBotAtPoint(bLoc, aimPt);

        this.rangedTarget = target;
        this.rangedIsCrossbow = info.isCrossbow;
        this.rangedCrossbowQuickCharge = info.quickCharge || 0;
        this.rangedCrossbowMultishot = info.multishot || 0;
        this.rangedCrossbowPiercing = info.piercing || 0;
        this.rangedHotbarSlot = hotSlot;
        this.lastActionLabel = "snipe:" + target.typeId.replace("minecraft:", "") + "(" + Math.round(d) + "m)";

        if (!this.rangedDrawing && !this.rangedCrossbowFireTick && Main.currentTick >= (this.rangedCooldownUntilTick || 0)) {
            // Rage Wind-Vault Multi-Target Aerial Volley. Requires open ceiling, no nearby lava, and not in the End void.
            if (this.rageModeActive && this.bot.isOnGround && !this.bot.isInWater
                && dim?.id !== "minecraft:the_end" && !this.hasAdjacentLava(dim, bLoc)
                && Main.currentTick - (this.lastRageWindVaultTick || 0) >= 85) {
                const ceilClr = this.getCeilingClearanceAbove(dim, bLoc.x, bLoc.y + 1, bLoc.z, 6);
                if (ceilClr >= 5) {
                    this.lastRageWindVaultTick = Main.currentTick;
                    const volleyTargets = this.getWindVaultVolleyTargets(dim, bLoc, target, 6);
                    try {
                        try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
                            try { dim.playSound("wind_charge.burst", bLoc); } catch {}
                        }
                        try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.2, z: bLoc.z }); } catch {}
                        this.bot.addEffect("slow_falling", 44, { amplifier: 0, showParticles: false });
                        this.bot.jump();
                        this.bot.applyKnockback({ x: 0, z: 0 }, 0.90);
                        this.rageWindVaultVolleyActive = true;
                        this.rageWindVaultStartTick = Main.currentTick;
                        this.rageWindVaultNextWaveTick = Main.currentTick + 5;
                        this.rageWindVaultWavesLeft = volleyTargets.length >= 3 ? 5 : 4;
                        this.rageWindVaultWaveIdx = 0;
                        this.rageWindVaultPrimary = target;
                        this.lastActionLabel = "rage_wind_vault_volley(" + Math.max(1, volleyTargets.length) + "t)";
                        return true;
                    } catch {}
                }
            }
            this.rangedDrawing = true;
            this.rangedDrawStartTick = Main.currentTick;
            this.rangedCbArrowsBefore = info.arrowCount;
            try {
                this.bot.useItemInSlot(hotSlot);
            } catch {
                this.rangedDrawing = false;
            }
        }
        return true;
    },

    // Consume 1 arrow cleanly from inventory when SimulatedPlayer crossbow fallback fires.
    consumeOneArrowForFallback() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return;
        try {
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (!it || it.typeId !== "minecraft:arrow") continue;
                if (it.amount > 1) {
                    it.amount -= 1;
                    container.setItem(i, it);
                } else {
                    container.setItem(i, undefined);
                }
                return;
            }
        } catch {}
    },

    // Fallback firing if BDS SimulatedPlayer drops the vanilla crossbow charge state after a full reload cycle.
    fireCrossbowFallbackShot(dim, bLoc, target) {
        if (!this.isOnline() || !dim || !target?.isValid) return;
        const multishot = this.rangedCrossbowMultishot || 0;
        const piercing = this.rangedCrossbowPiercing || 0;
        let fired = false;
        if (multishot > 0) {
            const f1 = this.fireAerialVolleyArrow(dim, bLoc, target, -9.5, false);
            const f2 = this.fireAerialVolleyArrow(dim, bLoc, target, 0, true);
            const f3 = this.fireAerialVolleyArrow(dim, bLoc, target, 9.5, false);
            fired = f1 || f2 || f3;
        } else {
            fired = this.fireAerialVolleyArrow(dim, bLoc, target, 0, true);
            // Piercing line penetration: punch through up to piercing extra hostiles lined up behind the primary target.
            if (fired && piercing > 0) {
                try {
                    const tLoc = target.location;
                    const dx = tLoc.x - bLoc.x, dz = tLoc.z - bLoc.z;
                    const h = Math.hypot(dx, dz) || 1;
                    const ux = dx / h, uz = dz / h;
                    const lineHits = [];
                    for (const e of dim.getEntities({ location: tLoc, maxDistance: 10.0 })) {
                        if (!e?.isValid || e.id === target.id || e.id === this.bot?.id) continue;
                        if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                        if (!this.isDynamicHostileEntity(e, true)) continue;
                        if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                        const rx = e.location.x - bLoc.x, rz = e.location.z - bLoc.z;
                        const along = rx * ux + rz * uz;
                        if (along <= h - 0.5 || along > h + 9.5) continue;
                        const perp = Math.abs(-rx * uz + rz * ux);
                        if (perp <= 1.25 && Math.abs(e.location.y - tLoc.y) <= 2.2) {
                            lineHits.push({ e, along });
                        }
                    }
                    lineHits.sort((a, b) => a.along - b.along);
                    const hitDelay = Math.max(2, Math.min(10, Math.round(h / 3.0)));
                    const slice = lineHits.slice(0, Math.min(4, piercing));
                    if (slice.length > 0) {
                        system.runTimeout(() => {
                            for (const { e } of slice) {
                                try {
                                    if (!this.isOnline() || !e?.isValid) continue;
                                    e.applyDamage(9, { cause: "projectile", damagingEntity: this.bot });
                                    try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: e.location.x, y: e.location.y + 1.0, z: e.location.z }); } catch {}
                                } catch {}
                            }
                        }, hitDelay);
                    }
                } catch {}
            }
        }
        if (fired) {
            this.consumeOneArrowForFallback();
            try { dim.playSound("crossbow.shoot", bLoc); } catch {
                try { dim.playSound("random.bow", bLoc); } catch {}
            }
        }
    },

    // Loop presisi tinggi 20Hz: kunci bidikan ballistik kontinu, auto-redraw instan tanpa nunggu loop 10-tick, & lepas Bow tepat di charge optimal!
    tickRangedAim2Tick() {
        if (this.rageWindVaultVolleyActive) {
            this.tickRageWindVaultVolley();
            return;
        }
        const autoRedrawing = !this.rangedDrawing && !this.rangedCrossbowFireTick
            && this.rangedTarget?.isValid && Main.currentTick <= (this.rangedAutoRedrawUntilTick || 0);
        if ((!this.rangedDrawing && !this.rangedCrossbowFireTick && !autoRedrawing) || !this.isOnline()) return;
        if (this.eatingFoodId || !this.rangedTarget?.isValid) {
            this.cancelRangedDraw();
            return;
        }
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        const target = this.rangedTarget;
        const d = dist3(bLoc, target.location);

        // Jika target sudah terlalu dekat (mepet pedang) atau terhalang daun/tembok -> batal tarik busur biar langsung ganti Pedang/reposisi!
        if (!this.shouldUseRangedCombat(target, d)) {
            this.cancelRangedDraw();
            return;
        }

        const cbReload = Math.max(14, 29 - (this.rangedCrossbowQuickCharge || 0) * 5);
        const fullChargeTicks = this.rangedIsCrossbow ? cbReload : (this.rageModeActive ? 15 : 18);
        const aimPt = this.computeBallisticAimPoint(bLoc, target, this.rangedIsCrossbow, fullChargeTicks);

        // AUTO-REDRAW CEPAT 20Hz: begitu jeda 2-3 tick selesai, langsung tarik panah berikutnya tanpa jeda mati 10 tick!
        if (autoRedrawing) {
            this.aimBotAtPoint(bLoc, aimPt);
            if (Main.currentTick >= (this.rangedCooldownUntilTick || 0) && typeof this.rangedHotbarSlot === "number" && this.rangedHotbarSlot >= 0) {
                try {
                    if (this.bot.selectedSlotIndex !== this.rangedHotbarSlot) this.bot.selectedSlotIndex = this.rangedHotbarSlot;
                    const curInfo = this.getRangedWeaponInfo();
                    this.rangedCbArrowsBefore = curInfo ? curInfo.arrowCount : 0;
                    this.bot.useItemInSlot(this.rangedHotbarSlot);
                    this.rangedDrawing = true;
                    this.rangedDrawStartTick = Main.currentTick;
                    this.rangedAutoRedrawUntilTick = 0;
                } catch {
                    this.rangedAutoRedrawUntilTick = 0;
                }
            }
            return;
        }

        // Fase 2 khusus Crossbow: 2 tick setelah selesai reload, kunci ulang bidikan presisi & tembak bersih (plus fallback jika SimulatedPlayer gagal charge)!
        if (this.rangedCrossbowFireTick > 0) {
            try { this.bot.stopMoving(); } catch {}
            this.aimBotAtPoint(bLoc, aimPt);
            if (Main.currentTick >= this.rangedCrossbowFireTick) {
                const slotToFire = this.rangedHotbarSlot;
                const arrowsBefore = this.rangedCbArrowsBefore ?? 0;
                const fireTarget = target;
                const fireDim = dim;
                try {
                    if (typeof slotToFire === "number" && slotToFire >= 0) {
                        this.bot.selectedSlotIndex = slotToFire;
                        this.aimBotAtPoint(bLoc, aimPt);
                        this.bot.useItemInSlot(slotToFire);
                    }
                } catch {}
                this.rangedCrossbowFireTick = 0;
                this.rangedCooldownUntilTick = Main.currentTick + 5;
                this.rangedAutoRedrawUntilTick = Main.currentTick + 14;
                // Release 1 tick after fire click so SimulatedPlayer registers the shot; if vanilla charge didn't fire, launch equivalent ballistic shot!
                system.runTimeout(() => {
                    try {
                        if (!this.isOnline()) return;
                        try { this.bot.stopUsingItem(); } catch {}
                        const afterInfo = this.getRangedWeaponInfo();
                        const arrowsAfter = afterInfo ? afterInfo.arrowCount : 0;
                        if (arrowsAfter >= arrowsBefore && fireTarget?.isValid && !this.eatingFoodId) {
                            this.fireCrossbowFallbackShot(this.bot.dimension || fireDim, this.bot.location, fireTarget);
                        }
                    } catch {}
                }, 1);
            }
            return;
        }

        const heldTicks = Main.currentTick - (this.rangedDrawStartTick || Main.currentTick);
        // Begitu mendarat kembali setelah Wind-Vault -> langsung hapus slow_falling agar tidak mengambang pas pindah ke Close Combat!
        if (this.bot.isOnGround && this.lastRageWindVaultTick && Main.currentTick - this.lastRageWindVaultTick >= 8 && Main.currentTick - this.lastRageWindVaultTick <= 45) {
            try { this.bot.removeEffect("slow_falling"); } catch {}
        }

        if (this.rageModeActive && heldTicks % 4 === 0) {
            try { dim.spawnParticle("minecraft:basic_flame_particle", { x: bLoc.x, y: bLoc.y + 1.4, z: bLoc.z }); } catch {}
        }
        // Rem strafe 4 tick sebelum lepas panah agar sisa kecepatan menyamping bot = 0 (akurasi maksimal!)
        if (heldTicks >= fullChargeTicks - 4) {
            try { this.bot.stopMoving(); } catch {}
        }
        this.aimBotAtPoint(bLoc, aimPt);

        if (heldTicks >= fullChargeTicks) {
            try {
                this.bot.stopMoving();
                this.aimBotAtPoint(bLoc, aimPt);
                this.bot.stopUsingItem();
            } catch {}
            this.rangedDrawing = false;
            this.rangedDrawStartTick = 0;
            if (this.rangedIsCrossbow) {
                this.rangedCrossbowFireTick = Main.currentTick + 2;
            } else {
                this.recordRangedShotProgress(bLoc, target);
                this.rangedCooldownUntilTick = Main.currentTick + (this.rageModeActive ? 2 : 3);
                this.rangedAutoRedrawUntilTick = Main.currentTick + 12;
                if (this.rageModeActive) {
                    this.rageRangedShotCount = (this.rageRangedShotCount || 0) + 1;
                    try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: bLoc.x, y: bLoc.y + 1.5, z: bLoc.z }); } catch {}
                    // 3-HIT STORM FINISHER: setiap tembakan ke-3 di Mode Rage memicu gelombang kejut AoE + sambaran petir aman!
                    if (this.rageRangedShotCount % 3 === 0 && target?.isValid) {
                        const hitDelay = Math.max(3, Math.min(11, Math.round(d / 2.8)));
                        const finTarget = target;
                        const finDim = dim;
                        system.runTimeout(() => {
                            try {
                                if (this.isOnline() && finTarget?.isValid) {
                                    this.triggerRageStormFinisher(finDim, finTarget);
                                }
                            } catch {}
                        }, hitDelay);
                    } else if (target?.isValid && target.typeId === "minecraft:vex") {
                        // Percikan kejut udara khusus Vex (radius 2.5m) agar Vex kecil yang lincah tetap kena sambar di udara!
                        const hitDelay = Math.max(2, Math.min(9, Math.round(d / 2.9)));
                        const vexT = target;
                        const vexDim = dim;
                        system.runTimeout(() => {
                            try {
                                if (this.isOnline() && vexT?.isValid) {
                                    this.triggerRageVexAirSpark(vexDim, vexT);
                                }
                            } catch {}
                        }, hitDelay);
                    }
                }
            }
        }
    }
};
