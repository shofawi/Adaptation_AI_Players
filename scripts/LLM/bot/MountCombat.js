// MountCombat: Warhorse star-pattern cavalry, travel horse escort, Rage combos, and crowd Firework Crossbow.
import { EnchantmentTypes, EquipmentSlot, ItemStack, system, world } from "@minecraft/server";
import { HOSTILE_TYPES, NEUTRAL_UNPROVOKED, dist3 } from "LLM/bot/BotConstants";

const TEMP_SPEAR_NAME = "§bTombak Kavaleri Ahmad";
const TEMP_ADAPTIVE_BOW_NAME = "§bBusur Adaptif Ahmad";
const TEMP_CROWD_CROSSBOW_NAME = "§bCrossbow Taktis Ahmad";
const TEMP_ADAPTIVE_ARROW_NAME = "§bPanah Adaptif Ahmad";
const TEMP_RAGE_SWORD_NAME = "§4Pedang Rage Ahmad";
const TEMP_RAGE_MACE_NAME = "§4Gada Mace Rage Ahmad";
const TEMP_RAGE_SHIELD_NAME = "§4Perisai Rage Ahmad";
const TEMP_RAGE_ARMOR_NAME = "§4Armor Rage Ahmad";
const WARHORSE_TAG = "ahmad_warhorse";

const UNDEAD_CROWD_TYPES = new Set([
    "minecraft:zombie", "minecraft:zombie_villager", "minecraft:husk", "minecraft:drowned",
    "minecraft:skeleton", "minecraft:stray", "minecraft:bogged", "minecraft:wither_skeleton",
    "minecraft:phantom"
]);

const DANGER_PACK_MOBS = new Set([
    "minecraft:ravager", "minecraft:creeper", "minecraft:vindicator",
    "minecraft:piglin_brute", "minecraft:wither_skeleton", "minecraft:warden"
]);

export const MountCombat = {
    // 4 MODE SIKAP TEMPUR TERPADU: peace | steady | agresif | nightmare
    setCombatStance(stance, player = null) {
        const s = String(stance || "steady").toLowerCase().trim();
        const valid = (s === "peace" || s === "steady" || s === "agresif" || s === "nightmare") ? s : "steady";
        this.combatStance = valid;
        try { world.setDynamicProperty(this.getStanceKey(), valid); } catch {}

        if (valid === "peace") {
            if (this.destructiveModeEnabled) this.setDestructiveModeEnabled(false, player);
            if (this.cavalryActive) this.abortCavalryImmediate(40, "peace");
            if (this.rageModeActive) this.endRageMode("peace");
            if (this.isAirCombatActive()) this.beginElytraLanding("peace");
            if (typeof this.cleanupAllAllyDrones === "function") this.cleanupAllAllyDrones(this.bot?.dimension || overworld, "peace");
            this.cleanupTempAdaptiveBow();
            this.windChargeCount = 0;
            world.sendMessage("§a[MODE: PEACE] §f" + this.getBotName() + " §7beralih ke mode Damai / Realistis (tidak menyerang duluan).");
        } else if (valid === "steady") {
            if (this.destructiveModeEnabled) this.setDestructiveModeEnabled(false, player);
            world.sendMessage("§b[MODE: STEADY] §f" + this.getBotName() + " §7mode Seimbang & Taktis (default).");
        } else if (valid === "agresif") {
            if (this.destructiveModeEnabled) this.setDestructiveModeEnabled(false, player);
            world.sendMessage("§e[MODE: AGRESIF] §f" + this.getBotName() + " §7mode Pemburu / Raid (radar luas & cepat Mode Rage!).");
        } else if (valid === "nightmare") {
            if (player?.isValid) {
                this.destructiveCommanderName = player.name;
            } else if (this.bodyguardOwnerName) {
                this.destructiveCommanderName = this.bodyguardOwnerName;
            }
            this.setDestructiveModeEnabled(true, player);
        }
        return this.combatStance;
    },

    setAdaptiveCombatEnabled(enabled, player = null) {
        this.adaptiveCombatEnabled = !!enabled;
        try { world.setDynamicProperty("ahmad_adaptive_combat", this.adaptiveCombatEnabled); } catch {}
        if (!this.adaptiveCombatEnabled) {
            if (this.cavalryActive) this.abortCavalryImmediate(60, "off");
            if (this.rageModeActive) this.endRageMode("off");
            this.cleanupTempAdaptiveBow();
            this.windChargeCount = 0;
        }
        world.sendMessage(
            "§6[Mode Adaptif & Kavaleri] §5" + this.getBotName() + " §f(Hujan Petir + Kuda Bintang + Wind Charge + Rage): "
            + (this.adaptiveCombatEnabled ? "§aAKTIF (ON)" : "§cNONAKTIF (OFF — Klasik: Panah/Tombak/Pedang)")
        );
        return this.adaptiveCombatEnabled;
    },

    createTempSpear() {
        const candidates = ["minecraft:diamond_spear", "minecraft:netherite_spear", "minecraft:iron_spear", "minecraft:trident"];
        let stack = null;
        for (const id of candidates) {
            try {
                stack = new ItemStack(id, 1);
                break;
            } catch {}
        }
        if (!stack) return null;
        try { stack.nameTag = TEMP_SPEAR_NAME; } catch {}
        try {
            const ench = stack.getComponent("minecraft:enchantable");
            if (ench) {
                for (const [name, lvl] of [["lunge", 3], ["sharpness", 5], ["unbreaking", 3], ["fire_aspect", 2], ["impaling", 5]]) {
                    try {
                        const t = EnchantmentTypes.get(name);
                        if (t) ench.addEnchantment({ type: t, level: lvl });
                    } catch {}
                }
            }
        } catch {}
        return stack;
    },

    ensureTempSpearSlot() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return -1;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && it.nameTag === TEMP_SPEAR_NAME) {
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
        const spear = this.createTempSpear();
        if (!spear) return -1;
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
                this.savedItemBeforeSpear = oldAt;
            }
        }
        try {
            container.setItem(targetSlot, spear);
            this.refreshHeldSlotVisual(targetSlot, spear);
            return targetSlot;
        } catch {
            return -1;
        }
    },

    cleanupTempSpear() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return;
        try {
            let restored = false;
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && it.nameTag === TEMP_SPEAR_NAME) {
                    if (!restored && this.savedItemBeforeSpear) {
                        container.setItem(i, this.savedItemBeforeSpear);
                        this.savedItemBeforeSpear = null;
                        restored = true;
                    } else {
                        container.setItem(i, undefined);
                    }
                }
            }
            if (this.savedItemBeforeSpear) {
                container.addItem(this.savedItemBeforeSpear);
                this.savedItemBeforeSpear = null;
            }
        } catch {}
    },

    // =========================================================================
    // JURUS PEMECAH KEPUNGAN: WIND CHARGE BURST (2x) -> MODE RAGE FULL DIAMOND!
    // =========================================================================
    countCloseCrowdHostiles(dim, centerLoc, radius = 5.6) {
        let count = 0;
        let dangerCount = 0;
        const list = [];
        try {
            for (const e of dim.getEntities({ location: centerLoc, maxDistance: radius })) {
                if (!e?.isValid || e.id === this.bot?.id || e.id === this.cavalryHorse?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (!this.isDynamicHostileEntity(e, true)) continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                count++;
                if (DANGER_PACK_MOBS.has(e.typeId) || this.isDynamicBossEntity(e)) dangerCount++;
                list.push(e);
            }
        } catch {}
        return { count, dangerCount, list };
    },

    // Lontarkan Wind Charge Burst untuk mementalkan SEMUA Ravager/Creeper/mob menjauh saat dikepung!
    // Setelah 2x Wind Charge dikeluarkan tapi musuh masih tetap bergerombol -> langsung aktifkan MODE RAGE!
    tryWindChargeBurst(dim, bLoc) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || this.rageModeActive || this.combatStance === "peace") return false;
        if (this.isAirCombatActive() || this.bot.isInWater) return false;
        const now = Main.currentTick;
        if (now - (this.lastWindChargeTick || 0) < 34) return false; // jeda 1.7 detik antar Wind Charge

        const crowd = this.countCloseCrowdHostiles(dim, bLoc, 5.6);
        const isGangbanged = crowd.count >= 2 || (crowd.dangerCount >= 1 && crowd.count >= 1 && dist3(bLoc, crowd.list[0].location) <= 3.6);
        if (!isGangbanged) {
            if (now - (this.windChargeWindowStartTick || 0) > 320) this.windChargeCount = 0;
            return false;
        }

        if (now - (this.windChargeWindowStartTick || 0) > 360) {
            this.windChargeCount = 0;
            this.windChargeWindowStartTick = now;
        }

        // Mode AGRESIF / NIGHTMARE: cukup 1x Wind Charge langsung masuk Mode Rage; STEADY: 2x Wind Charge!
        const rageAfter = (this.combatStance === "agresif" || this.combatStance === "nightmare") ? 1 : 2;
        if ((this.windChargeCount || 0) >= rageAfter && (crowd.count >= 2 || crowd.dangerCount >= 1)) {
            this.windChargeCount = 0;
            return this.startRageMode(dim, bLoc);
        }

        // Keluarkan Wind Charge (visual proyektil Breeze Wind Charge + dorongan angin masif memecah gangbang, 0% rusak blok & 0% kena player!)
        this.lastWindChargeTick = now;
        if (!this.windChargeCount) this.windChargeWindowStartTick = now;
        this.windChargeCount = (this.windChargeCount || 0) + 1;

        try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
            try { dim.playSound("wind_charge.burst", bLoc); } catch {
                try { dim.playSound("mob.irongolem.throw", bLoc); } catch {}
            }
        }
        try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.6, z: bLoc.z }); } catch {}
        try { dim.spawnParticle("minecraft:knockback_roar_particle", { x: bLoc.x, y: bLoc.y + 0.8, z: bLoc.z }); } catch {}

        // Coba spawn proyektil visual wind_charge_projectile ke arah kerumunan
        try {
            const first = crowd.list[0];
            if (first?.isValid) {
                const dx = first.location.x - bLoc.x, dz = first.location.z - bLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                const wc = dim.spawnEntity("minecraft:wind_charge_projectile", { x: bLoc.x + (dx / h) * 1.1, y: bLoc.y + 1.0, z: bLoc.z + (dz / h) * 1.1 });
                const proj = wc.getComponent("minecraft:projectile");
                if (proj) {
                    proj.owner = this.bot;
                    proj.shoot({ x: (dx / h) * 1.5, y: -0.35, z: (dz / h) * 1.5 });
                }
                system.runTimeout(() => { try { if (wc?.isValid) wc.remove(); } catch {} }, 15);
            }
        } catch {}

        // Mementalkan SEMUA musuh dalam radius 6.4m menjauh & ke udara!
        const blastList = this.countCloseCrowdHostiles(dim, bLoc, 6.4).list;
        for (const e of blastList) {
            try {
                const dx = e.location.x - bLoc.x;
                const dz = e.location.z - bLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                const pushH = e.typeId === "minecraft:ravager" ? 1.15 : 1.45;
                e.applyKnockback({ x: (dx / h) * pushH, z: (dz / h) * pushH }, 0.52);
                e.applyDamage(3, { cause: "magic", damagingEntity: this.bot });
            } catch {}
        }
        this.lastActionLabel = "wind_charge(#" + this.windChargeCount + ")";
        this.notify("§b🌪 [WIND CHARGE #" + this.windChargeCount + "] §5" + this.getBotName() + " §fmementalkan §e" + blastList.length + " musuh §funtuk memecah kepungan!");
        return true;
    },

    // =========================================================================
    // MODE RAGE: Full Diamond Armor Enchant + Shield + Diamond Sword Full Enchant + Strength II + Resistance II!
    // =========================================================================
    createRageArmorPiece(typeId) {
        const stack = new ItemStack(typeId, 1);
        try { stack.nameTag = TEMP_RAGE_ARMOR_NAME; } catch {}
        try {
            const ench = stack.getComponent("minecraft:enchantable");
            if (ench) {
                const list = [["protection", 4], ["thorns", 3], ["unbreaking", 3]];
                if (typeId === "minecraft:diamond_boots") list.push(["depth_strider", 3]);
                for (const [name, lvl] of list) {
                    try {
                        const t = EnchantmentTypes.get(name);
                        if (t) ench.addEnchantment({ type: t, level: lvl });
                    } catch {}
                }
            }
        } catch {}
        return stack;
    },

    createRageSword() {
        const stack = new ItemStack("minecraft:diamond_sword", 1);
        try { stack.nameTag = TEMP_RAGE_SWORD_NAME; } catch {}
        try {
            const ench = stack.getComponent("minecraft:enchantable");
            if (ench) {
                for (const [name, lvl] of [["sharpness", 5], ["fire_aspect", 2], ["knockback", 2], ["unbreaking", 3]]) {
                    try {
                        const t = EnchantmentTypes.get(name);
                        if (t) ench.addEnchantment({ type: t, level: lvl });
                    } catch {}
                }
            }
        } catch {}
        return stack;
    },

    createRageShield() {
        const stack = new ItemStack("minecraft:shield", 1);
        try { stack.nameTag = TEMP_RAGE_SHIELD_NAME; } catch {}
        return stack;
    },

    isInLavaNow(dim, bLoc) {
        if (!dim || !bLoc) return false;
        const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
        try {
            for (const dy of [0, -1, 1]) {
                const b = dim.getBlock({ x: fx, y: fy + dy, z: fz });
                const id = (b?.typeId || "").toLowerCase();
                if (id.includes("lava")) return true;
            }
        } catch {}
        return false;
    },

    // TP Smart Ender Pearl keluar dari kolam lava ke daratan padat kering (aman di Nether/gua!)
    tryLavaEscapePearl(dim, bLoc) {
        if (!this.isOnline() || !dim || !bLoc) return false;
        const now = Main.currentTick;
        if (now - (this.lastLavaEscapePearlTick || 0) < 40) return false;
        const guardOwner = this.getProtectedGuardOwner(dim);
        let spot = guardOwner ? this.findVerifiedSafeSpotNearPlayer(dim, guardOwner.location, null, 2.0, 9.0) : null;
        if (!spot) {
            spot = this.findSafeEnderPearlSpot(dim, bLoc, null, false);
        }
        if (!spot) return false;
        this.lastLavaEscapePearlTick = now;
        try {
            this.bot.addEffect("fire_resistance", 600, { amplifier: 0, showParticles: false });
            this.bot.teleport(spot, { dimension: dim });
            try { dim.playSound("mob.endermen.portal", spot); } catch {}
            try { dim.spawnParticle("minecraft:portal_directional", { x: spot.x, y: spot.y + 1.0, z: spot.z }); } catch {}
            this.notify("§6🌋 [Lava Escape] §5" + this.getBotName() + " §fEnder Pearl keluar dari lava ke daratan aman!");
            system.runTimeout(() => {
                try { if (this.isOnline()) this.tryAntiSuffocate(this.bot.dimension || dim, this.bot.location); } catch {}
            }, 2);
            return true;
        } catch {
            return false;
        }
    },

    ensureRageOffhandShield(forceResync = false) {
        if (!this.isOnline() || !this.rageModeActive) return false;
        const eq = this.bot.getComponent("minecraft:equippable");
        if (!eq) return false;
        try {
            const curOff = eq.getEquipment(EquipmentSlot.Offhand);
            if (!forceResync && curOff && curOff.typeId === "minecraft:shield") return true;
            if (curOff && !this.savedOffhandBeforeRage && curOff.nameTag !== TEMP_RAGE_SHIELD_NAME && curOff.typeId !== "minecraft:shield") {
                this.savedOffhandBeforeRage = curOff;
            }
            if (forceResync) {
                // Cross-tick offhand sync: kosongkan tick ini lalu pasang Shield di tick +1 agar Bedrock WAJIB kirim paket visual Offhand!
                try { eq.setEquipment(EquipmentSlot.Offhand, undefined); } catch {}
                system.runTimeout(() => {
                    try {
                        if (!this.isOnline() || !this.rageModeActive) return;
                        const eq2 = this.bot.getComponent("minecraft:equippable");
                        if (eq2) eq2.setEquipment(EquipmentSlot.Offhand, this.createRageShield());
                        const chk = eq2?.getEquipment(EquipmentSlot.Offhand);
                        if (!chk || chk.typeId !== "minecraft:shield") {
                            try { this.bot.runCommand("replaceitem entity @s slot.weapon.offhand 0 shield"); } catch {}
                        }
                    } catch {}
                }, 1);
                return true;
            }
            eq.setEquipment(EquipmentSlot.Offhand, this.createRageShield());
            const afterOff = eq.getEquipment(EquipmentSlot.Offhand);
            if (!afterOff || afterOff.typeId !== "minecraft:shield") {
                try { this.bot.runCommand("replaceitem entity @s slot.weapon.offhand 0 shield"); } catch {}
            }
            return true;
        } catch {
            return false;
        }
    },

    ensureRageSwordSlot() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return -1;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && it.typeId === "minecraft:diamond_sword" && it.nameTag === TEMP_RAGE_SWORD_NAME) {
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
        const sword = this.createRageSword();
        const targetSlot = this.pickFreshHotbarSlot(container, 0);
        const oldAt = container.getItem(targetSlot);
        if (oldAt) {
            let freeBag = -1;
            for (let i = 9; i < container.size; i++) {
                if (!container.getItem(i)) { freeBag = i; break; }
            }
            if (freeBag >= 0) container.setItem(freeBag, oldAt);
            else this.savedItemBeforeRageSword = oldAt;
        }
        try {
            container.setItem(targetSlot, sword);
            this.refreshHeldSlotVisual(targetSlot, sword);
            return targetSlot;
        } catch {
            return -1;
        }
    },

    createRageMace() {
        let stack = null;
        try { stack = new ItemStack("minecraft:mace", 1); } catch { return null; }
        try { stack.nameTag = TEMP_RAGE_MACE_NAME; } catch {}
        try {
            const ench = stack.getComponent("minecraft:enchantable");
            if (ench) {
                for (const [name, lvl] of [["density", 5], ["breach", 4], ["wind_burst", 2], ["unbreaking", 3]]) {
                    try {
                        const t = EnchantmentTypes.get(name);
                        if (t) ench.addEnchantment({ type: t, level: lvl });
                    } catch {}
                }
            }
        } catch {}
        return stack;
    },

    ensureRageMaceSlot() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return -1;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (it && it.typeId === "minecraft:mace" && it.nameTag === TEMP_RAGE_MACE_NAME) {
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
        const mace = this.createRageMace();
        if (!mace) return -1;
        const targetSlot = this.pickFreshHotbarSlot(container, 1);
        const oldAt = container.getItem(targetSlot);
        if (oldAt) {
            let freeBag = -1;
            for (let i = 9; i < container.size; i++) {
                if (!container.getItem(i)) { freeBag = i; break; }
            }
            if (freeBag >= 0) container.setItem(freeBag, oldAt);
            else this.savedItemBeforeRageMace = oldAt;
        }
        try {
            container.setItem(targetSlot, mace);
            this.refreshHeldSlotVisual(targetSlot, mace);
            return targetSlot;
        } catch {
            return -1;
        }
    },

    cleanupRageMace() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return;
        try {
            let restored = false;
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (it && it.nameTag === TEMP_RAGE_MACE_NAME) {
                    if (!restored && this.savedItemBeforeRageMace) {
                        container.setItem(i, this.savedItemBeforeRageMace);
                        this.savedItemBeforeRageMace = null;
                        restored = true;
                    } else {
                        container.setItem(i, undefined);
                    }
                }
            }
            if (this.savedItemBeforeRageMace) {
                container.addItem(this.savedItemBeforeRageMace);
                this.savedItemBeforeRageMace = null;
            }
        } catch {}
    },

    startRageMode(dim, bLoc, reasonLabel = "") {
        if (!this.isOnline() || this.rageModeActive) return false;
        const inWater = this.isWaterAtOrBelow(dim, bLoc);
        const inLava = this.isInLavaNow(dim, bLoc);
        // MOUNTED RAGE KNIGHT: jika sedang berkuda di langit terbuka (tidak di air/lava) -> TETAP di atas kuda sambil Full Diamond + Shield + Tombak!
        const keepMountedRage = !!(this.cavalryActive && this.cavalryHorse?.isValid && !inWater && !inLava);
        if (this.cavalryActive && !keepMountedRage) this.abortCavalryImmediate(180, "rage");
        if (!keepMountedRage) this.cleanupTempSpear();
        this.cancelRangedDraw();

        const eq = this.bot.getComponent("minecraft:equippable");
        if (eq) {
            this.savedArmorBeforeRage = {
                head: eq.getEquipment(EquipmentSlot.Head) || null,
                chest: eq.getEquipment(EquipmentSlot.Chest) || null,
                legs: eq.getEquipment(EquipmentSlot.Legs) || null,
                feet: eq.getEquipment(EquipmentSlot.Feet) || null
            };
            this.savedOffhandBeforeRage = eq.getEquipment(EquipmentSlot.Offhand) || null;
            try { eq.setEquipment(EquipmentSlot.Head, this.createRageArmorPiece("minecraft:diamond_helmet")); } catch {}
            try { eq.setEquipment(EquipmentSlot.Chest, this.createRageArmorPiece("minecraft:diamond_chestplate")); } catch {}
            try { eq.setEquipment(EquipmentSlot.Legs, this.createRageArmorPiece("minecraft:diamond_leggings")); } catch {}
            try { eq.setEquipment(EquipmentSlot.Feet, this.createRageArmorPiece("minecraft:diamond_boots")); } catch {}
            try { eq.setEquipment(EquipmentSlot.Offhand, this.createRageShield()); } catch {}
        }

        if (keepMountedRage) {
            this.ensureTempSpearSlot();
            try { this.cavalryHorse.addEffect("speed", 400, { amplifier: 2, showParticles: false }); } catch {}
            try { this.cavalryHorse.addEffect("resistance", 400, { amplifier: 1, showParticles: false }); } catch {}
            try { this.cavalryHorse.addEffect("regeneration", 400, { amplifier: 1, showParticles: false }); } catch {}
            try { this.cavalryHorse.addEffect("absorption", 400, { amplifier: 1, showParticles: false }); } catch {}
        } else if (!inWater) {
            this.ensureRageSwordSlot();
        }

        this.rageModeActive = true;
        this.rageModeStartTick = Main.currentTick;
        this.rageModeUntilTick = Main.currentTick + 320;
        this.ensureRageOffhandShield(true);
        system.runTimeout(() => {
            try {
                if (this.isOnline() && this.rageModeActive) {
                    this.ensureRageOffhandShield(false);
                    if (this.cavalryActive) this.ensureTempSpearSlot();
                    else if (!this.bot.isInWater) this.ensureRageSwordSlot();
                }
            } catch {}
        }, 4);
        try { this.bot.addEffect("strength", 340, { amplifier: 1, showParticles: true }); } catch {}
        try { this.bot.addEffect("resistance", 340, { amplifier: 1, showParticles: false }); } catch {}
        try { this.bot.addEffect("absorption", 340, { amplifier: 1, showParticles: false }); } catch {}
        try { this.bot.addEffect("speed", 340, { amplifier: 0, showParticles: false }); } catch {}
        try { this.bot.addEffect("fire_resistance", inLava ? 600 : 340, { amplifier: 0, showParticles: false }); } catch {}
        if (inWater) {
            try { this.bot.addEffect("water_breathing", 360, { amplifier: 0, showParticles: false }); } catch {}
            try { this.bot.addEffect("conduit_power", 360, { amplifier: 0, showParticles: false }); } catch {}
        }
        if (inLava) {
            this.tryLavaEscapePearl(dim, bLoc);
        }
        try { dim.playSound("mob.ravager.roar", bLoc); } catch {}
        try { dim.playSound("ambient.weather.thunder", bLoc); } catch {}
        try { dim.spawnParticle("minecraft:totem_particle", { x: bLoc.x, y: bLoc.y + 1.0, z: bLoc.z }); } catch {}
        try { dim.spawnParticle("minecraft:huge_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.8, z: bLoc.z }); } catch {}
        const modeDesc = keepMountedRage ? "Kavaleri Rage" : (inWater ? "Aquatic Rage" : (inLava ? "Lava Escape Rage" : "Mode Rage"));
        const tag = reasonLabel ? (" - " + reasonLabel) : "";
        this.notify("§4🔥 [" + modeDesc.toUpperCase() + tag + "] §5" + this.getBotName() + " §cmengamuk! Full Diamond Enchant + Shield aktif!");
        return true;
    },

    endRageMode(reason = "done") {
        if (!this.rageModeActive && !this.savedArmorBeforeRage && !this.savedOffhandBeforeRage && !this.savedItemBeforeRageSword && !this.savedItemBeforeRageMace) return;
        this.rageModeActive = false;
        this.rageModeUntilTick = 0;
        this.rageMaceDiveActive = false;
        this.cleanupRageMace();

        const eq = this.bot?.getComponent("minecraft:equippable");
        if (eq) {
            const slots = [
                ["head", EquipmentSlot.Head],
                ["chest", EquipmentSlot.Chest],
                ["legs", EquipmentSlot.Legs],
                ["feet", EquipmentSlot.Feet]
            ];
            for (const [key, slot] of slots) {
                try {
                    const cur = eq.getEquipment(slot);
                    if (cur && cur.nameTag === TEMP_RAGE_ARMOR_NAME) {
                        const prev = this.savedArmorBeforeRage?.[key] || undefined;
                        eq.setEquipment(slot, prev);
                    }
                } catch {}
            }
            try {
                const curOff = eq.getEquipment(EquipmentSlot.Offhand);
                if (curOff && (curOff.nameTag === TEMP_RAGE_SHIELD_NAME
                    || (curOff.typeId === "minecraft:shield" && this.savedOffhandBeforeRage?.typeId !== "minecraft:shield"))) {
                    eq.setEquipment(EquipmentSlot.Offhand, this.savedOffhandBeforeRage || undefined);
                }
            } catch {}
        }
        this.savedArmorBeforeRage = null;
        this.savedOffhandBeforeRage = null;

        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (container) {
            try {
                let restored = false;
                for (let i = 0; i < container.size; i++) {
                    const it = container.getItem(i);
                    if (!it) continue;
                    if (it.nameTag === TEMP_RAGE_SWORD_NAME) {
                        if (!restored && this.savedItemBeforeRageSword) {
                            container.setItem(i, this.savedItemBeforeRageSword);
                            this.savedItemBeforeRageSword = null;
                            restored = true;
                        } else {
                            container.setItem(i, undefined);
                        }
                    } else if (it.nameTag === TEMP_RAGE_ARMOR_NAME || it.nameTag === TEMP_RAGE_SHIELD_NAME) {
                        container.setItem(i, undefined);
                    }
                }
                if (this.savedItemBeforeRageSword) {
                    container.addItem(this.savedItemBeforeRageSword);
                    this.savedItemBeforeRageSword = null;
                }
            } catch {}
        }
        if (reason === "done" || reason === "clear") {
            this.notify("§e[Mode Rage] §5" + this.getBotName() + " §fmereda — perlengkapan asli dikembalikan.");
        }
    },

    tickRageModeSafety() {
        if (!this.rageModeActive) return;
        if (!this.isOnline()) {
            this.endRageMode("offline");
            return;
        }
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;

        // LAVA ESCAPE RAGE: jika menginjak/tercebur lava saat Mode Rage -> pastikan kebal api + langsung Ender Pearl keluar ke daratan aman!
        if (this.isInLavaNow(dim, bLoc)) {
            try { this.bot.addEffect("fire_resistance", 600, { amplifier: 0, showParticles: false }); } catch {}
            this.tryLavaEscapePearl(dim, bLoc);
        }
        // AQUATIC RAGE: jika di dalam air saat Mode Rage -> pertahankan napas & kecepatan renang!
        if (this.bot.isInWater || this.isWaterAtOrBelow(dim, bLoc)) {
            try { this.bot.addEffect("water_breathing", 120, { amplifier: 0, showParticles: false }); } catch {}
            try { this.bot.addEffect("conduit_power", 120, { amplifier: 0, showParticles: false }); } catch {}
        }

        const stillDanger = this.countCloseCrowdHostiles(dim, bLoc, 10.5);
        if (Main.currentTick >= (this.rageModeUntilTick || 0)) {
            const elapsed = Main.currentTick - (this.rageModeStartTick || Main.currentTick);
            // JANGAN lepas Diamond Armor di tengah kepungan Vindicator/Warden! Perpanjang +8 detik sampai aman (maks 45 detik)!
            if (stillDanger.count >= 1 && elapsed < 900) {
                this.rageModeUntilTick = Main.currentTick + 160;
                try { this.bot.addEffect("strength", 180, { amplifier: 1, showParticles: true }); } catch {}
                try { this.bot.addEffect("resistance", 180, { amplifier: 1, showParticles: false }); } catch {}
                try { this.bot.addEffect("speed", 180, { amplifier: 0, showParticles: false }); } catch {}
                if (this.cavalryActive && this.cavalryHorse?.isValid) {
                    try { this.cavalryHorse.addEffect("resistance", 200, { amplifier: 1, showParticles: false }); } catch {}
                    try { this.cavalryHorse.addEffect("regeneration", 200, { amplifier: 1, showParticles: false }); } catch {}
                }
            } else {
                this.endRageMode("done");
                return;
            }
        }
        // Pastikan Shield Rage selalu terpasang selama Mode Rage!
        this.ensureRageOffhandShield(false);
        // Minimal aktif 4 detik (80 tick) sebelum boleh otomatis selesai karena musuh jauh/bersih (radius 20m)!
        const rageElapsed = Main.currentTick - (this.rageModeStartTick || 0);
        const crowd = this.countCloseCrowdHostiles(dim, bLoc, 20.0);
        if (rageElapsed >= 80 && crowd.count === 0 && (Main.currentTick - (this.lastCombatTick || 0)) >= 60) {
            this.endRageMode("clear");
        }
    },

    // =========================================================================
    // JURUS SINEMATIK MODE RAGE (RANGED STORM FINISHER + CLOSE COMBAT COMBOS!)
    // =========================================================================
    // 1) RANGED 3-HIT STORM FINISHER: gelombang kejut AoE 3.8m + petir aman (non-api di Zona Aman, 0% rusak blok, 0% kena player!)
    triggerRageStormFinisher(dim, target) {
        if (!this.isOnline() || !dim || !target?.isValid) return;
        const pos = target.location;
        const inSafe = this.isPosProtected(pos, dim?.id);
        const openSky = this.hasOpenSkyAbove(dim, Math.floor(pos.x), Math.floor(pos.y) + 1, Math.floor(pos.z), 18);
        try {
            if (openSky && !inSafe && !this.isAnyHumanPlayerNear(dim, pos, 5.5)) {
                try { dim.spawnEntity("minecraft:lightning_bolt", pos); } catch {}
            } else {
                try { dim.playSound("ambient.weather.thunder", pos); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: pos.x, y: pos.y + 0.8, z: pos.z }); } catch {}
            try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: pos.x, y: pos.y + 1.2, z: pos.z }); } catch {}
            for (const e of dim.getEntities({ location: pos, maxDistance: 3.8 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (!HOSTILE_TYPES.has(e.typeId) && e.typeId !== "minecraft:warden") continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                try { e.applyDamage(8, { cause: "magic", damagingEntity: this.bot }); } catch {}
                const dx = e.location.x - pos.x, dz = e.location.z - pos.z;
                const h = Math.hypot(dx, dz) || 1;
                try { e.applyKnockback({ x: (dx / h) * 0.65, z: (dz / h) * 0.65 }, 0.32); } catch {}
            }
        } catch {}
    },

    // 1b) ANTI-VEX AIR SPARK (Mode Rage Ranged): percikan kejut kecil 2.5m di sekitar Vex agar Vex kecil yang lincah tetap kena sambar!
    triggerRageVexAirSpark(dim, target) {
        if (!this.isOnline() || !dim || !target?.isValid) return;
        const pos = target.location;
        try {
            try { dim.playSound("breeze_wind_charge.burst", pos); } catch {}
            try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: pos.x, y: pos.y + 0.5, z: pos.z }); } catch {}
            for (const e of dim.getEntities({ location: pos, maxDistance: 2.5 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (!HOSTILE_TYPES.has(e.typeId)) continue;
                try { e.applyDamage(6, { cause: "magic", damagingEntity: this.bot }); } catch {}
            }
        } catch {}
    },

    // 1c) TEMPEST DRAW BURST (Transisi Rage Ranged -> Close Combat saat dikeroyok Vex / mob <= 5.5m!):
    // Cabut Pedang Diamond Rage + Shield disertai ledakan angin/api 3D (4.5m) -> langsung mementalkan & menyabet keroyokan!
    triggerTempestDrawBurst(dim, bLoc) {
        if (!this.isOnline() || !dim || !bLoc) return false;
        const now = Main.currentTick;
        this.cancelRangedDraw();
        try { this.bot.removeEffect("slow_falling"); } catch {}
        this.ensureRageOffhandShield(false);
        this.ensureRageSwordSlot();
        if (now - (this.lastTempestDrawTick || 0) < 55) return false;
        this.lastTempestDrawTick = now;
        this.lastActionLabel = "rage_tempest_draw";
        try {
            try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
                try { dim.playSound("wind_charge.burst", bLoc); } catch {}
            }
            try { dim.playSound("item.trident.riptide_2", bLoc); } catch {}
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 1.0, z: bLoc.z }); } catch {}
            try { dim.spawnParticle("minecraft:basic_flame_particle", { x: bLoc.x, y: bLoc.y + 1.1, z: bLoc.z }); } catch {}
            for (const e of dim.getEntities({ location: { x: bLoc.x, y: bLoc.y + 0.9, z: bLoc.z }, maxDistance: 4.5 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                if (!HOSTILE_TYPES.has(e.typeId) && e.typeId !== "minecraft:warden") continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                try { e.applyDamage(6, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                const dx = e.location.x - bLoc.x, dz = e.location.z - bLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                try { e.applyKnockback({ x: (dx / h) * 0.95, z: (dz / h) * 0.95 }, 0.34); } catch {}
            }
            return true;
        } catch {
            return false;
        }
    },

    // 2) CLOSE COMBAT RAGE — CRIMSON DASH SLASH (4.5-9.2m): melesat dash kilat menutup jarak ke musuh!
    tryRageCrimsonDashSlash(dim, bLoc, target, d) {
        if (!this.isOnline() || !this.rageModeActive || this.cavalryActive || this.isAirCombatActive() || this.bot.isInWater) return false;
        if (!target?.isValid || d < 4.5 || d > 9.2) return false;
        const now = Main.currentTick;
        if (now - (this.lastRageDashTick || 0) < 48) return false; // cooldown 2.4 detik
        if (Math.abs(target.location.y - bLoc.y) > 2.5) return false;

        const dx = target.location.x - bLoc.x;
        const dz = target.location.z - bLoc.z;
        const h = Math.hypot(dx, dz) || 1;
        const ux = dx / h, uz = dz / h;
        // Cek agar tidak dash masuk jurang/lava!
        const dropCheck = this.getDropDepthAt(dim, bLoc.x + ux * 2.4, bLoc.z + uz * 2.4, bLoc.y, 4);
        if (dropCheck.depth >= 3 || dropCheck.hitLava) return false;

        this.lastRageDashTick = now;
        this.lastActionLabel = "rage_dash_slash";
        try {
            this.bot.lookAtEntity(target);
            this.bot.applyKnockback({ x: ux * 0.92, z: uz * 0.92 }, 0.24);
            try { dim.playSound("item.trident.riptide_2", bLoc); } catch {
                try { dim.playSound("mob.enderdragon.flap", bLoc); } catch {}
            }
            try { dim.spawnParticle("minecraft:basic_flame_particle", { x: bLoc.x, y: bLoc.y + 1.0, z: bLoc.z }); } catch {}
            try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: bLoc.x + ux * 1.2, y: bLoc.y + 1.0, z: bLoc.z + uz * 1.2 }); } catch {}
        } catch {}
        return true;
    },

    // 3) CLOSE COMBAT RAGE — SHIELD BASH COUNTER (<= 3.8m): hantam perisai -> pental & Slowness musuh depan!
    tryRageShieldBashCounter(dim, bLoc, target, d) {
        if (!this.isOnline() || !this.rageModeActive || this.cavalryActive || this.isAirCombatActive() || this.bot.isInWater) return false;
        if (!target?.isValid || d > 3.8) return false;
        const now = Main.currentTick;
        if (now - (this.lastRageShieldBashTick || 0) < 70) return false; // cooldown 3.5 detik

        const frontCrowd = this.countCloseCrowdHostiles(dim, bLoc, 4.0);
        if (frontCrowd.count < 1) return false;
        if (!this.shieldBlockingActive && frontCrowd.count < 2 && target.typeId !== "minecraft:ravager" && target.typeId !== "minecraft:vindicator") {
            return false;
        }

        this.lastRageShieldBashTick = now;
        this.lastActionLabel = "rage_shield_bash";
        try {
            this.bot.lookAtEntity(target);
            try { dim.playSound("item.shield.block", bLoc); } catch {}
            try { dim.playSound("random.anvil_land", bLoc); } catch {}
            try { dim.spawnParticle("minecraft:knockback_roar_particle", { x: bLoc.x, y: bLoc.y + 1.0, z: bLoc.z }); } catch {}
            for (const e of frontCrowd.list) {
                const dx = e.location.x - bLoc.x, dz = e.location.z - bLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                try { e.applyKnockback({ x: (dx / h) * 1.05, z: (dz / h) * 1.05 }, 0.34); } catch {}
                try { e.addEffect("slowness", 35, { amplifier: 1, showParticles: true }); } catch {}
                try { e.applyDamage(5, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
            }
        } catch {}
        return true;
    },

    // Hit-4 Rage Mace smash. Checks ceiling, lava, water, deep drop, and End void before launching upward.
    triggerRageLeapSlam(dim, bLoc, target) {
        if (!this.isOnline() || !dim || !target?.isValid) return;
        if (this.rageMaceDiveActive || this.eatingFoodId) return;
        try { this.bot.removeEffect("slow_falling"); } catch {}

        const tLoc = target.location;
        const dropCheck = this.getDropDepthAt(dim, tLoc.x, tLoc.z, bLoc.y, 6);
        const hazardTarget = this.hasAdjacentLava(dim, tLoc) || this.isWaterAtOrBelow(dim, tLoc)
            || dropCheck.hitLava || dropCheck.depth >= 5
            || (dim.id === "minecraft:the_end" && tLoc.y < 14);
        const ceilClr = this.getCeilingClearanceAbove(dim, bLoc.x, bLoc.y + 1, bLoc.z, 8);
        const canHighMace = !hazardTarget && ceilClr >= 6 && this.bot.isOnGround && !this.bot.isInWater;
        const startY = bLoc.y;
        const initTargetPos = { x: target.location.x, y: target.location.y, z: target.location.z };
        this.rageMaceDiveActive = true;
        this.ensureRageMaceSlot();
        this.lastActionLabel = canHighMace ? "rage_mace_smash" : "rage_mace_mini_slam";

        const runImpact = (apexY, isHigh) => {
            try {
                if (!this.isOnline()) {
                    this.rageMaceDiveActive = false;
                    return;
                }
                const curDim = this.bot.dimension || dim;
                const curLoc = this.bot.location;
                const center = target?.isValid ? target.location : curLoc;
                const fallH = isHigh ? Math.max(3.8, (apexY || (startY + 5.5)) - curLoc.y) : 2.2;
                // Lindungi Ahmad dari fall damage saat tumbukan Mace (sesuai mekanik Mace vanilla!)
                try { this.bot.addEffect("resistance", 16, { amplifier: 4, showParticles: false }); } catch {}
                try { this.bot.removeEffect("slow_falling"); } catch {}

                // Suara Heavy Smash resmi Bedrock 1.21+ (fallback anvil + wind burst)
                try { curDim.playSound(isHigh ? "mace.heavy_smash_ground" : "mace.smash_ground", center); } catch {
                    try { curDim.playSound("random.anvil_land", center); } catch {}
                }
                try { curDim.playSound("wind_charge.burst", center); } catch {}
                try { curDim.spawnParticle("minecraft:wind_explosion_emitter", { x: center.x, y: center.y + 0.5, z: center.z }); } catch {}
                try { curDim.spawnParticle("minecraft:basic_flame_particle", { x: center.x, y: center.y + 0.7, z: center.z }); } catch {}
                try { curDim.spawnParticle("minecraft:knockback_roar_particle", { x: center.x, y: center.y + 0.6, z: center.z }); } catch {}

                // Serangan utama Mace (scaling tinggi jatuh nyata, ~26-34 dmg pada jatuh 5-6 blok!)
                if (target?.isValid && dist3(curLoc, target.location) <= 5.2) {
                    const smashDmg = isHigh ? Math.min(34, Math.round(14 + fallH * 3.0)) : 16;
                    try { this.bot.lookAtEntity(target); } catch {}
                    try { this.bot.attackEntity(target); } catch {}
                    try { target.applyDamage(smashDmg, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                }

                // Gelombang kejut Wind-Burst AoE radius 4.5m (0% friendly-fire player!)
                for (const e of curDim.getEntities({ location: center, maxDistance: 4.5 })) {
                    if (!e?.isValid || e.id === this.bot?.id) continue;
                    if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                    if (!HOSTILE_TYPES.has(e.typeId) && e.typeId !== "minecraft:warden") continue;
                    if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                    if (!target?.isValid || e.id !== target.id) {
                        try { e.applyDamage(isHigh ? 10 : 8, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                    }
                    if (e.typeId !== "minecraft:warden" && e.typeId !== "minecraft:wither") {
                        const dx = e.location.x - center.x, dz = e.location.z - center.z;
                        const h = Math.hypot(dx, dz) || 1;
                        try { e.applyKnockback({ x: (dx / h) * (isHigh ? 0.95 : 0.75), z: (dz / h) * (isHigh ? 0.95 : 0.75) }, isHigh ? 0.50 : 0.38); } catch {}
                    }
                }
            } catch {}

            // Tahan visual Mace 3 tick sesudah hantaman agar terlihat jelas, lalu kembali ke Pedang Diamond Rage!
            system.runTimeout(() => {
                this.rageMaceDiveActive = false;
                this.cleanupRageMace();
                try {
                    if (this.isOnline() && this.rageModeActive && !this.cavalryActive && !this.bot.isInWater) {
                        this.ensureRageSwordSlot();
                    }
                } catch {}
            }, 3);
        };

        if (canHighMace) {
            // FASE 1 (Tick 0): Lontaran Wind-Burst naik ~5.5 blok!
            try {
                try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {
                    try { dim.playSound("wind_charge.burst", bLoc); } catch {}
                }
                try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.3, z: bLoc.z }); } catch {}
                const dx0 = initTargetPos.x - bLoc.x, dz0 = initTargetPos.z - bLoc.z;
                const h0 = Math.hypot(dx0, dz0) || 1;
                this.bot.applyKnockback({ x: (dx0 / h0) * 0.24, z: (dz0 / h0) * 0.24 }, 0.92);
            } catch {}

            let recordedApexY = startY + 5.5;
            // FASE 2 (Tick +7): Di puncak lompatan -> LOCK ulang posisi target & MELUNCUR TAJAM ke bawah (Homing Mace Dive)!
            system.runTimeout(() => {
                try {
                    if (!this.isOnline() || this.isAirCombatActive()) return;
                    const curLoc = this.bot.location;
                    const curDim = this.bot.dimension || dim;
                    recordedApexY = Math.max(curLoc.y, startY + 4.5);
                    try { this.bot.removeEffect("slow_falling"); } catch {}
                    this.ensureRageMaceSlot();
                    const tNow = target?.isValid ? target.location : initTargetPos;
                    const dx = tNow.x - curLoc.x;
                    const dz = tNow.z - curLoc.z;
                    const h = Math.hypot(dx, dz) || 1;
                    const diveH = Math.min(0.88, Math.max(0.22, h * 0.14));
                    if (target?.isValid) try { this.bot.lookAtEntity(target); } catch {}
                    this.bot.applyKnockback({ x: (dx / h) * diveH, z: (dz / h) * diveH }, -0.78);
                    try { curDim.spawnParticle("minecraft:basic_flame_particle", { x: curLoc.x, y: curLoc.y + 0.6, z: curLoc.z }); } catch {}
                } catch {}
            }, 7);

            // FASE 3 (Tick +11): Tumbukan Heavy Mace Smash!
            system.runTimeout(() => runImpact(recordedApexY, true), 11);
        } else {
            // FALLBACK ATAP SEMPIT (< 6 blok): Mini Mace Slam 2.2 blok tanpa kejedot atap!
            if (ceilClr >= 3 && this.bot.isOnGround && !this.bot.isInWater) {
                try {
                    const dx = initTargetPos.x - bLoc.x, dz = initTargetPos.z - bLoc.z;
                    const h = Math.hypot(dx, dz) || 1;
                    this.bot.applyKnockback({ x: (dx / h) * 0.30, z: (dz / h) * 0.30 }, 0.45);
                } catch {}
                system.runTimeout(() => {
                    try {
                        if (this.isOnline() && !this.bot.isOnGround && !this.isAirCombatActive()) {
                            try { this.bot.removeEffect("slow_falling"); } catch {}
                            this.bot.applyKnockback({ x: 0, z: 0 }, -0.58);
                        }
                    } catch {}
                }, 4);
            }
            system.runTimeout(() => runImpact(startY + 2.2, false), 6);
        }
    },

    // HIGH-GROUND MACE AMBUSH DROP ("Sky Ambush Smash"):
    // Saat Ahmad di atas pohon / atap / tebing (>= 3.5 blok di atas musuh, <= 8.0m mendatar) -> bypass Cliff Brake, cabut Mace, terjun & Homing Smash ke bawah!
    tryHighGroundMaceAmbush(dim, bLoc, target) {
        if (!this.isOnline() || !dim || !target?.isValid) return false;
        if (this.combatStance === "peace" || this.rageMaceDiveActive || this.isAirCombatActive() || this.cavalryActive || this.bot.isInWater) return false;
        const now = Main.currentTick;
        if (now - (this.lastHighGroundMaceTick || 0) < 55) return false;
        const tid = target.typeId;
        const allowWardenAggr = this.combatStance === "agresif" || this.combatStance === "nightmare";
        if ((tid === "minecraft:warden" && !allowWardenAggr) || tid === "minecraft:wither" || tid === "minecraft:phantom" || tid === "minecraft:ghast" || tid === "minecraft:blaze" || tid === "minecraft:vex") return false;

        const tLoc = target.location;
        const dyAbove = bLoc.y - tLoc.y;
        const horizD = Math.hypot(tLoc.x - bLoc.x, tLoc.z - bLoc.z);
        if (dyAbove < 3.5 || dyAbove > 18.0 || horizD > 8.0) return false;
        // Jangan terjun ke lava atau air dalam!
        if (this.hasAdjacentLava(dim, tLoc) || this.isWaterAtOrBelow(dim, tLoc)) return false;

        this.lastHighGroundMaceTick = now;
        this.rageMaceDiveActive = true;
        this.lastActionLabel = "high_ground_mace_drop";
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        try { this.bot.removeEffect("slow_falling"); } catch {}
        this.ensureRageMaceSlot();

        const startY = bLoc.y;
        const initTargetPos = { x: tLoc.x, y: tLoc.y, z: tLoc.z };
        const dx0 = initTargetPos.x - bLoc.x, dz0 = initTargetPos.z - bLoc.z;
        const h0 = Math.hypot(dx0, dz0) || 1;
        const hopH = Math.min(0.68, Math.max(0.28, h0 * 0.14));

        // Fase 1 (Tick 0): Loncat melewati tepi daun/tebing mengarah ke musuh!
        try {
            this.bot.lookAtEntity(target);
            this.bot.applyKnockback({ x: (dx0 / h0) * hopH, z: (dz0 / h0) * hopH }, 0.30);
            try { dim.playSound("wind_charge.burst", bLoc); } catch {}
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.3, z: bLoc.z }); } catch {}
        } catch {}

        // Fase 2 (Tick +4): Homing Dive tajam ke posisi terbaru target di bawah!
        system.runTimeout(() => {
            try {
                if (!this.isOnline() || this.isAirCombatActive()) return;
                const curLoc = this.bot.location;
                const curDim = this.bot.dimension || dim;
                try { this.bot.removeEffect("slow_falling"); } catch {}
                this.ensureRageMaceSlot();
                const tNow = target?.isValid ? target.location : initTargetPos;
                const dx = tNow.x - curLoc.x, dz = tNow.z - curLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                const diveH = Math.min(0.85, Math.max(0.20, h * 0.16));
                if (target?.isValid) try { this.bot.lookAtEntity(target); } catch {}
                this.bot.applyKnockback({ x: (dx / h) * diveH, z: (dz / h) * diveH }, -0.82);
                try { curDim.spawnParticle("minecraft:basic_flame_particle", { x: curLoc.x, y: curLoc.y + 0.5, z: curLoc.z }); } catch {}
            } catch {}
        }, 4);

        // Fase 3 (Tick +8..10 sesuai tinggi jatuh): Heavy Mace Smash Impact!
        const impactDelay = Math.max(8, Math.min(13, Math.round(6 + dyAbove * 0.45)));
        system.runTimeout(() => {
            try {
                if (!this.isOnline()) {
                    this.rageMaceDiveActive = false;
                    return;
                }
                const curDim = this.bot.dimension || dim;
                const curLoc = this.bot.location;
                const center = target?.isValid ? target.location : curLoc;
                const fallH = Math.max(3.5, startY - curLoc.y);
                try { this.bot.addEffect("resistance", 18, { amplifier: 4, showParticles: false }); } catch {}
                try { this.bot.removeEffect("slow_falling"); } catch {}
                try { curDim.playSound("mace.heavy_smash_ground", center); } catch {
                    try { curDim.playSound("random.anvil_land", center); } catch {}
                }
                try { curDim.spawnParticle("minecraft:wind_explosion_emitter", { x: center.x, y: center.y + 0.5, z: center.z }); } catch {}
                try { curDim.spawnParticle("minecraft:basic_flame_particle", { x: center.x, y: center.y + 0.7, z: center.z }); } catch {}
                try { curDim.spawnParticle("minecraft:knockback_roar_particle", { x: center.x, y: center.y + 0.6, z: center.z }); } catch {}

                if (target?.isValid && dist3(curLoc, target.location) <= 5.4) {
                    const smashDmg = Math.min(34, Math.round(12 + fallH * 2.8));
                    try { this.bot.lookAtEntity(target); } catch {}
                    try { this.bot.attackEntity(target); } catch {}
                    try { target.applyDamage(smashDmg, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                }
                for (const e of curDim.getEntities({ location: center, maxDistance: 4.5 })) {
                    if (!e?.isValid || e.id === this.bot?.id) continue;
                    if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                    if (!HOSTILE_TYPES.has(e.typeId)) continue;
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
                try {
                    if (this.isOnline() && this.rageModeActive && !this.cavalryActive && !this.bot.isInWater) {
                        this.ensureRageSwordSlot();
                    }
                } catch {}
            }, 3);
        }, impactDelay);

        return true;
    },

    // =========================================================================
    // DUKUNGAN BODYGUARD TAKTIS: ANCHOR PLAYER + SPLASH REGEN + PEARL RECALL
    // =========================================================================
    getProtectedGuardOwner(dim) {
        if (this.mode !== "bodyguard") return null;
        let owner = this.targetPlayer?.isValid ? this.targetPlayer : null;
        if (!owner && this.bodyguardOwnerName) {
            try {
                for (const p of world.getAllPlayers()) {
                    if (p?.isValid && p.name === this.bodyguardOwnerName) { owner = p; break; }
                }
            } catch {}
            if (owner) this.targetPlayer = owner;
        }
        if (!owner?.isValid) return null;
        if (dim && owner.dimension?.id && owner.dimension.id !== dim.id) return null;
        return owner;
    },

    findVerifiedSafeSpotNearPlayer(dim, ownerLoc, threatLoc = null, minR = 2.0, maxR = 7.5) {
        if (!dim || !ownerLoc) return null;
        const fy = Math.floor(ownerLoc.y);
        const radii = [3.2, 5.0, 6.8, 2.2].filter((r) => r >= minR && r <= maxR);
        let bestSpot = null;
        let bestScore = -Infinity;

        for (const r of radii) {
            for (let i = 0; i < 8; i++) {
                const ang = (i * Math.PI) / 4;
                const tx = Math.floor(ownerLoc.x + Math.cos(ang) * r);
                const tz = Math.floor(ownerLoc.z + Math.sin(ang) * r);
                const gy = this.findGroundY(dim, tx, tz, fy, false);
                if (gy === null || Math.abs(gy - fy) > 3) continue;
                if (!this.isSafePearlLandingSpot(dim, tx, gy, tz)) continue;
                const cand = { x: tx + 0.5, y: gy, z: tz + 0.5 };
                const dThreat = threatLoc ? dist3(cand, threatLoc) : 10;
                const dOwner = dist3(cand, ownerLoc);
                const score = Math.min(14, dThreat) * 1.15 - Math.abs(dOwner - 3.5) * 0.8 - Math.abs(gy - fy) * 1.2;
                if (score > bestScore) {
                    bestScore = score;
                    bestSpot = cand;
                }
            }
        }
        return bestSpot;
    },

    // TP Ender Pearl cerdas ke dekat player yang dilindungi (HANYA darurat / kejauhan -> tidak spam TP saat jarak dekat!)
    tryBodyguardPearlRecall(dim, bLoc, owner, threat = null, forceNow = false) {
        if (!this.isOnline() || !owner?.isValid) return false;
        const now = Main.currentTick;
        const cd = forceNow ? 70 : 120; // 3.5 detik darurat / 6 detik normal agar gerakan jalan & lari tetap alami!
        if (now - (this.lastGuardRecallPearlTick || 0) < cd) return false;

        // Cek validitas threat agar tidak pernah melempar InvalidEntityError saat mob sudah mati!
        const safeThreatLoc = threat?.isValid ? threat.location : null;
        const spot = this.findVerifiedSafeSpotNearPlayer(dim, owner.location, safeThreatLoc, 2.0, 8.0);
        if (!spot) return false;

        this.lastGuardRecallPearlTick = now;
        this.lastEnderPearlTick = now;
        this.lastActionLabel = "guard_pearl_recall";
        this.cancelRangedDraw();
        try { dim.playSound("random.bow", bLoc); } catch {}
        try { dim.spawnParticle("minecraft:portal_directional", { x: bLoc.x, y: bLoc.y + 1.0, z: bLoc.z }); } catch {}

        system.runTimeout(() => {
            try {
                if (!this.isOnline()) return;
                const curDim = this.bot.dimension || dim;
                const fx = Math.floor(spot.x), fy = Math.floor(spot.y), fz = Math.floor(spot.z);
                if (!this.isSafePearlLandingSpot(curDim, fx, fy, fz)) return;
                this.bot.teleport(spot, { dimension: curDim });
                try { this.bot.addEffect("resistance", 40, { amplifier: 1, showParticles: false }); } catch {}
                try { curDim.playSound("mob.endermen.portal", spot); } catch {}
                try { curDim.spawnParticle("minecraft:portal_directional", { x: spot.x, y: spot.y + 1.0, z: spot.z }); } catch {}
                try { curDim.spawnParticle("minecraft:end_rod", { x: spot.x, y: spot.y + 1.0, z: spot.z }); } catch {}
                this.notify("§d🟣 [Ender Pearl Kawal] §5" + this.getBotName() + " §fTP aman ke dekat §e" + owner.name + " §7(verifikasi medan OK)§f!");
                system.runTimeout(() => {
                    try { if (this.isOnline()) this.tryAntiSuffocate(this.bot.dimension || curDim, this.bot.location); } catch {}
                }, 2);
            } catch {}
        }, forceNow ? 2 : 4);
        return true;
    },

    // Splash Potion of Regeneration ke player yang dilindungi sampai HP-nya PENUH + aktifkan Mode Rage Close Combat jika terpojok!
    tryGuardSplashRegenSupport(dim, bLoc, owner) {
        if (!this.isOnline() || !owner?.isValid) return false;
        const hpComp = owner.getComponent("minecraft:health");
        if (!hpComp) return false;
        const ownerHp = hpComp.currentValue ?? 20;
        const ownerMax = hpComp.effectiveMax ?? 20;
        const dOwner = dist3(bLoc, owner.location);
        if (dOwner > 16.0) return false;

        if (ownerHp >= ownerMax - 0.5) {
            this.guardOwnerNeedsFullHeal = false;
            return false;
        }

        const crowdNearOwner = this.countCloseCrowdHostiles(dim, owner.location, 9.0);
        const ownerUnderFire = crowdNearOwner.count >= 1 || ownerHp <= ownerMax - 3.5;
        if (ownerUnderFire) this.guardOwnerNeedsFullHeal = true;

        if (this.guardOwnerNeedsFullHeal && Main.currentTick - (this.lastGuardSplashTick || 0) >= 50) {
            this.lastGuardSplashTick = Main.currentTick;
            const oLoc = owner.location;
            try { dim.playSound("random.glass", oLoc); } catch {}
            try { dim.spawnParticle("minecraft:heart_particle", { x: oLoc.x, y: oLoc.y + 1.8, z: oLoc.z }); } catch {}
            try { dim.spawnParticle("minecraft:villager_happy", { x: oLoc.x, y: oLoc.y + 1.1, z: oLoc.z }); } catch {}
            try { owner.addEffect("regeneration", 120, { amplifier: 1, showParticles: true }); } catch {}
            if (ownerHp <= 9) {
                try { owner.addEffect("instant_health", 1, { amplifier: 0, showParticles: false }); } catch {}
                try { owner.addEffect("resistance", 80, { amplifier: 0, showParticles: false }); } catch {}
            }
            if (dOwner <= 5.5) {
                try { this.bot.addEffect("regeneration", 60, { amplifier: 0, showParticles: false }); } catch {}
            }
            if (Main.currentTick - (this.lastGuardSplashAnnounceTick || 0) >= 120) {
                this.lastGuardSplashAnnounceTick = Main.currentTick;
                this.notify("§d🧪 [Splash Regen] §5" + this.getBotName() + " §fmelempar Splash Regeneration ke §e" + owner.name + " §7(HP " + Math.round(ownerHp) + "/" + Math.round(ownerMax) + ")§f!");
            }
        }

        // Jika player yang dilindungi terluka berat/terpojok bersama musuh dekat -> LANGSUNG aktifkan Mode Rage Close Combat!
        if (this.adaptiveCombatEnabled && !this.rageModeActive && !this.isAirCombatActive()
            && crowdNearOwner.count >= 1 && (ownerHp <= 13 || crowdNearOwner.count >= 2)) {
            this.startRageMode(dim, bLoc, "Lindungi " + owner.name);
        }
        return this.guardOwnerNeedsFullHeal;
    },

        // 3 LAPIS BODYGUARD ANTI-TOUCH: jangan biarkan mob masuk zona larang / sempat memukul player yang dilindungi!
    tryBodyguardAntiTouch(dim, bLoc, owner) {
        if (!this.isOnline() || !owner?.isValid || this.isAirCombatActive() || this.combatStance === "peace") return false;
        const oLoc = owner.location;
        const zoneR = (this.combatStance === "agresif" || this.combatStance === "nightmare") ? 8.0 : 5.5;
        const breach = this.countCloseCrowdHostiles(dim, oLoc, zoneR);
        if (breach.count === 0) return false;

        // Filter hanya mob selantai (|dy| <= 4.0) agar tidak bereaksi terhadap mob di balik lantai lain!
        const realBreach = breach.list.filter((m) => Math.abs(m.location.y - oLoc.y) <= 4.0);
        if (realBreach.length === 0) return false;

        // Cari mob yang paling rapat ke player
        let closest = realBreach[0];
        let minD = dist3(oLoc, closest.location);
        let hasHeavy = DANGER_PACK_MOBS.has(closest.typeId);
        for (const m of realBreach) {
            const dm = dist3(oLoc, m.location);
            if (dm < minD) { minD = dm; closest = m; }
            if (DANGER_PACK_MOBS.has(m.typeId)) hasHeavy = true;
        }

        // Lapis 1: Kunci prioritas #1 absolut ke mob yang menembus zona player!
        this.guardPriorityThreat = closest;
        this.guardPriorityUntilTick = Math.max(this.guardPriorityUntilTick || 0, Main.currentTick + 200);
        this.setAssistTarget(closest);

        // Lapis 3 (Pre-Emptive Tameng Mode Rage): >= 2 mob atau 1 mob berat/Creeper masuk < 5.5m dari player -> LANGSUNG Rage!
        if (this.adaptiveCombatEnabled && !this.rageModeActive && (realBreach.length >= 2 || hasHeavy)) {
            this.startRageMode(dim, bLoc, "Tameng " + owner.name);
        }

        // Lapis 2: Gerakan ALAMI dulu di jarak 0-14m! Ender Pearl Intercept HANYA jika Ahmad benar-benar jauh (> 14m) atau beda lantai (> 5 blok) saat player terancam!
        const ownerHpNow = owner.getComponent("minecraft:health")?.currentValue ?? 20;
        const dToMob = dist3(bLoc, closest.location);
        const dyFromOwner = Math.abs(bLoc.y - oLoc.y);
        if (!this.cavalryActive && (dToMob > 14.0 || dyFromOwner > 5.0 || (ownerHpNow <= 10 && dToMob > 10.0))) {
            this.tryBodyguardPearlRecall(dim, bLoc, owner, closest, ownerHpNow <= 10);
        }

        // Lapis 2b: Guard Wind Charge Push (cooldown 2.2d) -> pental SEMUA mob < 6.0m dari player MENJAUH keluar zona! (0% damage ke player!)
        const now = Main.currentTick;
        if (this.adaptiveCombatEnabled && now - (this.lastGuardAntiTouchPushTick || 0) >= 44 && dist3(bLoc, oLoc) <= 10.5) {
            this.lastGuardAntiTouchPushTick = now;
            try { dim.playSound("breeze_wind_charge.burst", oLoc); } catch {
                try { dim.playSound("wind_charge.burst", oLoc); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: closest.location.x, y: closest.location.y + 0.6, z: closest.location.z }); } catch {}
            const pushList = this.countCloseCrowdHostiles(dim, oLoc, 6.2).list;
            let pushed = 0;
            for (const m of pushList) {
                if (Math.abs(m.location.y - oLoc.y) > 4.2) continue;
                try {
                    const dx = m.location.x - oLoc.x;
                    const dz = m.location.z - oLoc.z;
                    const h = Math.hypot(dx, dz) || 1;
                    const pushH = m.typeId === "minecraft:ravager" ? 1.15 : 1.50;
                    m.applyKnockback({ x: (dx / h) * pushH, z: (dz / h) * pushH }, 0.48);
                    m.applyDamage(2, { cause: "magic", damagingEntity: this.bot });
                    pushed++;
                } catch {}
            }
            if (pushed > 0) {
                this.notify("§b🌪 [Tameng Kawal] §5" + this.getBotName() + " §fmementalkan §e" + pushed + " mob §fmenjauh dari §a" + owner.name + "§f!");
            }
        }
        return false;
    },

    // Dijalankan tiap tick di RealBotManager.tick() saat Mode Bodyguard aktif
    tickBodyguardSupport(dim, bLoc) {
        if (this.mode !== "bodyguard" || !this.isOnline()) return false;
        let owner = this.getProtectedGuardOwner(dim);
        if (!owner && this.bodyguardOwnerName) {
            try {
                for (const p of world.getAllPlayers()) {
                    if (p?.isValid && p.name === this.bodyguardOwnerName) {
                        this.targetPlayer = p;
                        // Beda dimensi (misal player masuk Nether/End) -> TP ikut!
                        if (p.dimension?.id && p.dimension.id !== dim.id) {
                            this.teleportToPlayer(p);
                            return true;
                        }
                        owner = p;
                        break;
                    }
                }
            } catch {}
        }
        if (!owner) return false;

        this.tryGuardSplashRegenSupport(dim, bLoc, owner);
        this.tryBodyguardAntiTouch(dim, bLoc, owner);

        if (this.guardPriorityThreat && !this.guardPriorityThreat.isValid) {
            this.guardPriorityThreat = null;
        }
        if (!this.isAirCombatActive() && !this.ghastTravelActive && !this.cavalryActive && !this.travelHorseActive) {
            const dOwner = dist3(bLoc, owner.location);
            const dyOwner = Math.abs(bLoc.y - owner.location.y);
            const ownerAirborne = !!owner.isGliding || (!owner.isOnGround && this.getHeightAboveGround(dim, owner.location) >= 4.5);
            // PRIORITAS WINGMAN DI GUARD ME: jika player sedang terbang Elytra / di langit -> JANGAN Ender Pearl ke tanah! Langsung ikut naik Happy Ghast 20Hz atau Mid-Air Sync TP!
            if (ownerAirborne) {
                if (dOwner > 95) {
                    this.teleportToPlayer(owner);
                    return true;
                }
                if (this.startGhastTravelTo(dim, bLoc, owner.location.x, owner.location.y, owner.location.z, owner.name, owner, false, false)) {
                    return true;
                }
                return false;
            }
            const ownerRiding = !!owner.getComponent("minecraft:riding");
            const hardTpLim = ownerRiding ? 90 : 65;
            if (dOwner > hardTpLim) {
                this.teleportToPlayer(owner);
                return true;
            }
            // Jika player berkuda & terpisah 6.5-90m -> utamakan panggil Kuda Travel untuk mengejar alami dulu (JANGAN langsung Hard TP / Ender Pearl!)
            if (ownerRiding && dOwner >= 6.5 && this.startTravelHorseTo(dim, bLoc, owner.location.x, owner.location.z, owner.name, owner)) {
                return true;
            }
            // Biarkan Ahmad berjalan/berlari alami; TP Ender Pearl HANYA jika benar-benar jauh atau beda lantai > 6.5 blok!
            const pearlDist = ownerRiding ? 34.0 : 24.0;
            if (dOwner > pearlDist || (dOwner > 14.0 && dyOwner > 6.5)) {
                const safeThreat = this.guardPriorityThreat?.isValid ? this.guardPriorityThreat : null;
                this.tryBodyguardPearlRecall(dim, bLoc, owner, safeThreat, false);
            }
        }
        return false;
    },

    // =========================================================================
    // SMART ENDER PEARL DODGE INDOOR (0% NYANGKUT DI BLOK/PILAR + ANCHOR PLAYER!)
    // =========================================================================
    isSafePearlLandingSpot(dim, fx, fy, fz) {
        try {
            const floor = dim.getBlock({ x: fx, y: fy - 1, z: fz });
            const feet = dim.getBlock({ x: fx, y: fy, z: fz });
            const head = dim.getBlock({ x: fx, y: fy + 1, z: fz });
            if (!floor || floor.isAir || floor.isLiquid || this.isPassableBlock(floor)) return false;
            const fid = (floor.typeId || "").toLowerCase();
            if (fid.includes("lava") || fid.includes("magma") || fid.includes("fire") || fid.includes("cactus") || fid.includes("campfire")) return false;
            if (!feet || (!feet.isAir && !this.isPassableBlock(feet)) || feet.isLiquid) return false;
            if (!head || (!head.isAir && !this.isPassableBlock(head)) || head.isLiquid) return false;
            if (this.hasAdjacentLava(dim, { x: fx, y: fy, z: fz })) return false;
            return true;
        } catch {
            return false;
        }
    },

    findSafeEnderPearlSpot(dim, bLoc, threatLoc, requireLos = true) {
        const curDist = threatLoc ? dist3(bLoc, threatLoc) : 0;
        const guardOwner = this.getProtectedGuardOwner(dim);
        const ownerLoc = guardOwner ? guardOwner.location : null;
        const awayAng = threatLoc
            ? Math.atan2(bLoc.z - threatLoc.z, bLoc.x - threatLoc.x)
            : Math.random() * Math.PI * 2;
        // Prioritas sudut: lurus menjauh -> serong keluar garis Sonic Boom (+-40°, +-75°, +-110°) -> belakang
        const angleOffsets = [0, 0.70, -0.70, 1.30, -1.30, 1.90, -1.90, 2.45, -2.45, 3.14];
        const eye = { x: bLoc.x, y: bLoc.y + 1.4, z: bLoc.z };

        let bestSpot = null;
        let bestScore = -Infinity;

        for (const off of angleOffsets) {
            const ang = awayAng + off;
            const ux = Math.cos(ang), uz = Math.sin(ang);
            for (const r of (ownerLoc ? [9.5, 7.5, 11.5] : [14, 11, 8.5])) {
                const tx = Math.floor(bLoc.x + ux * r);
                const tz = Math.floor(bLoc.z + uz * r);
                const gy = this.findGroundY(dim, tx, tz, Math.floor(bLoc.y), false);
                if (gy === null || Math.abs(gy - bLoc.y) > 5) continue;
                if (!this.isSafePearlLandingSpot(dim, tx, gy, tz)) continue;

                const cand = { x: tx + 0.5, y: gy, z: tz + 0.5 };
                // MODE BODYGUARD: JANGAN menghindar terlalu jauh (> 14m) dari player yang dilindungi!
                if (ownerLoc && dist3(cand, ownerLoc) > 14.0) continue;

                // Cek raycast bersih agar tidak tembus ke balik tembok tebal/ruangan terkunci!
                if (requireLos) {
                    const rdx = cand.x - eye.x, rdy = (cand.y + 1.0) - eye.y, rdz = cand.z - eye.z;
                    const rLen = Math.sqrt(rdx * rdx + rdy * rdy + rdz * rdz) || 1;
                    try {
                        const hit = dim.getBlockFromRay(eye, { x: rdx / rLen, y: rdy / rLen, z: rdz / rLen }, {
                            maxDistance: Math.max(1, rLen - 0.8),
                            includePassableBlocks: false,
                            includeLiquidBlocks: false
                        });
                        if (hit?.block) continue;
                    } catch { continue; }
                }

                const newThreatDist = threatLoc ? dist3(cand, threatLoc) : r;
                const minSafeD = ownerLoc ? Math.max(curDist + 1.2, 7.5) : Math.max(curDist + 2.0, 9.5);
                if (threatLoc && newThreatDist < minSafeD) continue;
                const guardBonus = ownerLoc ? ((12.0 - dist3(cand, ownerLoc)) * 1.15) : 0;
                const score = newThreatDist + guardBonus - Math.abs(gy - bLoc.y) * 0.6;
                if (score > bestScore) {
                    bestScore = score;
                    bestSpot = cand;
                }
            }
        }
        // Fallback Bodyguard: jika tidak ada titik jauh di luar -> langsung cari lantai terverifikasi aman di sekitar player!
        if (!bestSpot && ownerLoc) {
            return this.findVerifiedSafeSpotNearPlayer(dim, ownerLoc, threatLoc, 2.5, 9.5);
        }
        return bestSpot;
    },

    // Lempar Smart Ender Pearl (efek partikel ungu + suara lempar -> 0.3 detik TP presisi ke titik 2-blok udara bersih + pengaman pasca-TP!)
    trySmartEnderPearlDodge(dim, bLoc, threat, forceNow = false) {
        if (!this.isOnline()) return false;
        const now = Main.currentTick;
        if (!forceNow && now - (this.lastEnderPearlTick || 0) < 90) return false; // cooldown 4.5 detik

        const spot = this.findSafeEnderPearlSpot(dim, bLoc, threat?.location || null, !forceNow)
            || (forceNow ? this.findSafeEnderPearlSpot(dim, bLoc, threat?.location || null, false) : null);
        if (!spot) return false;

        this.lastEnderPearlTick = now;
        this.lastActionLabel = "ender_pearl_dodge";
        try { dim.playSound("random.bow", bLoc); } catch {}
        try { dim.spawnParticle("minecraft:end_rod", { x: bLoc.x, y: bLoc.y + 1.4, z: bLoc.z }); } catch {}
        try { dim.spawnParticle("minecraft:portal_directional", { x: bLoc.x, y: bLoc.y + 1.0, z: bLoc.z }); } catch {}

        const delay = forceNow ? 2 : 6;
        system.runTimeout(() => {
            try {
                if (!this.isOnline()) return;
                const curDim = this.bot.dimension || dim;
                // Verifikasi ulang tepat sebelum mendarat (antisipasi pintu/blok bergerak!)
                const fx = Math.floor(spot.x), fy = Math.floor(spot.y), fz = Math.floor(spot.z);
                if (!this.isSafePearlLandingSpot(curDim, fx, fy, fz)) return;
                this.bot.teleport(spot, { dimension: curDim });
                try { this.bot.addEffect("resistance", 25, { amplifier: 1, showParticles: false }); } catch {}
                try { curDim.playSound("mob.endermen.portal", spot); } catch {}
                try { curDim.spawnParticle("minecraft:portal_directional", { x: spot.x, y: spot.y + 1.0, z: spot.z }); } catch {}
                try { curDim.spawnParticle("minecraft:end_rod", { x: spot.x, y: spot.y + 1.0, z: spot.z }); } catch {}
                this.notify("§d🟣 [Ender Pearl] §5" + this.getBotName() + " §fmenghindar cepat ke posisi aman (" + Math.round(dist3(bLoc, spot)) + "m)!");
                // Pengaman lapis kedua 2 tick pasca-TP: kalau ternyata mepet blok, langsung jalankan anti-suffocate!
                system.runTimeout(() => {
                    try {
                        if (this.isOnline()) this.tryAntiSuffocate(this.bot.dimension || curDim, this.bot.location);
                    } catch {}
                }, 2);
            } catch {}
        }, delay);
        return true;
    },

    createTempAdaptiveBow() {
        const stack = new ItemStack("minecraft:bow", 1);
        try { stack.nameTag = TEMP_ADAPTIVE_BOW_NAME; } catch {}
        try {
            const ench = stack.getComponent("minecraft:enchantable");
            if (ench) {
                for (const [name, lvl] of [["power", 5], ["punch", 2], ["flame", 1], ["unbreaking", 3]]) {
                    try {
                        const t = EnchantmentTypes.get(name);
                        if (t) ench.addEnchantment({ type: t, level: lvl });
                    } catch {}
                }
            }
        } catch {}
        return stack;
    },

    // Pastikan Ahmad punya Busur + Panah asli di tas untuk menembak alami (tarik tali busur & lepas panah asli — 0% panah muncul melayang dari udara!)
    ensureTempAdaptiveBowAndArrows() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return false;

        let hasAnyBow = false;
        let arrowCount = 0;
        let tempArrowSlot = -1;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            if (it.typeId === "minecraft:bow" || it.typeId === "minecraft:crossbow") hasAnyBow = true;
            if (it.typeId === "minecraft:arrow") {
                arrowCount += it.amount;
                if (it.nameTag === TEMP_ADAPTIVE_ARROW_NAME) tempArrowSlot = i;
            }
        }
        try {
            const off = this.bot.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Offhand);
            if (off?.typeId === "minecraft:arrow") arrowCount += off.amount;
        } catch {}

        if (hasAnyBow && arrowCount >= 4) return true;

        // 1. Jika belum punya Busur -> pinjamkan Busur Adaptif sementara di hotbar (slot lama disimpan 100% aman)
        if (!hasAnyBow) {
            const targetSlot = this.pickFreshHotbarSlot(container, 1);
            const oldIt = container.getItem(targetSlot);
            if (oldIt) {
                let freeBag = -1;
                for (let i = 9; i < container.size; i++) {
                    if (!container.getItem(i)) { freeBag = i; break; }
                }
                if (freeBag >= 0) container.setItem(freeBag, oldIt);
                else this.savedItemBeforeAdaptiveBow = oldIt;
            }
            try {
                const bow = this.createTempAdaptiveBow();
                container.setItem(targetSlot, bow);
                this.refreshHeldSlotVisual(targetSlot, bow);
                this.adaptiveBowUsed = true;
            } catch {}
        }

        // 2. Jika panah < 4 -> isi ulang tumpukan panah sementara (16 buah) agar animasi tarik busur alami tidak pernah macet!
        if (arrowCount < 4) {
            const arr = new ItemStack("minecraft:arrow", 16);
            try { arr.nameTag = TEMP_ADAPTIVE_ARROW_NAME; } catch {}
            if (tempArrowSlot >= 0) {
                try { container.setItem(tempArrowSlot, arr); this.adaptiveBowUsed = true; } catch {}
            } else {
                let freeSlot = -1;
                for (let i = container.size - 1; i >= 0; i--) {
                    if (!container.getItem(i)) { freeSlot = i; break; }
                }
                if (freeSlot < 0) {
                    freeSlot = container.size - 1;
                    const oldArrSlot = container.getItem(freeSlot);
                    if (oldArrSlot && !this.savedItemBeforeAdaptiveArrow) {
                        this.savedItemBeforeAdaptiveArrow = oldArrSlot;
                    }
                }
                try {
                    container.setItem(freeSlot, arr);
                    this.adaptiveBowUsed = true;
                } catch {}
            }
        }
        return !!this.getRangedWeaponInfo();
    },

    createTempTacticalCrossbow(style = "piercing") {
        const stack = new ItemStack("minecraft:crossbow", 1);
        try { stack.nameTag = TEMP_CROWD_CROSSBOW_NAME; } catch {}
        try {
            const ench = stack.getComponent("minecraft:enchantable");
            if (ench) {
                const primary = style === "multishot" ? ["multishot", 1] : ["piercing", 4];
                for (const [name, lvl] of [primary, ["quick_charge", 3], ["unbreaking", 3]]) {
                    try {
                        const t = EnchantmentTypes.get(name);
                        if (t) ench.addEnchantment({ type: t, level: lvl });
                    } catch {}
                }
            }
        } catch {}
        return stack;
    },

    // Equip a temporary Quick Charge III + Piercing IV (long line) or Multishot (mid-range wide crowd) crossbow with arrows.
    ensureTempTacticalCrossbowAndArrows(style = "piercing") {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return false;
        let existingSlot = -1;
        let arrowCount = 0;
        let tempArrowSlot = -1;
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            if (it.typeId === "minecraft:crossbow" && it.nameTag === TEMP_CROWD_CROSSBOW_NAME) existingSlot = i;
            if (it.typeId === "minecraft:arrow") {
                arrowCount += it.amount;
                if (it.nameTag === TEMP_ADAPTIVE_ARROW_NAME) tempArrowSlot = i;
            }
        }
        try {
            const off = this.bot.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Offhand);
            if (off?.typeId === "minecraft:arrow") arrowCount += off.amount;
        } catch {}

        const needNewStyle = existingSlot < 0 || this.activeTacticalCrossbowStyle !== style;
        if (needNewStyle) {
            this.cancelRangedDraw();
            let targetSlot = existingSlot >= 0 && existingSlot < 9 ? existingSlot : this.pickFreshHotbarSlot(container, 1);
            if (existingSlot >= 9) {
                try { container.setItem(existingSlot, undefined); } catch {}
            }
            if (existingSlot < 0 || existingSlot >= 9) {
                const oldIt = container.getItem(targetSlot);
                if (oldIt && oldIt.nameTag !== TEMP_CROWD_CROSSBOW_NAME) {
                    let freeBag = -1;
                    for (let i = 9; i < container.size; i++) {
                        if (!container.getItem(i)) { freeBag = i; break; }
                    }
                    if (freeBag >= 0) container.setItem(freeBag, oldIt);
                    else if (!this.savedItemBeforeAdaptiveBow) this.savedItemBeforeAdaptiveBow = oldIt;
                }
            }
            try {
                const cb = this.createTempTacticalCrossbow(style);
                container.setItem(targetSlot, cb);
                if (this.bot.selectedSlotIndex !== targetSlot) this.bot.selectedSlotIndex = targetSlot;
                this.rangedCooldownUntilTick = Math.max(this.rangedCooldownUntilTick || 0, Main.currentTick + 2);
                this.activeTacticalCrossbowStyle = style;
                this.adaptiveBowUsed = true;
            } catch {}
        }

        if (arrowCount < 4) {
            const arr = new ItemStack("minecraft:arrow", 16);
            try { arr.nameTag = TEMP_ADAPTIVE_ARROW_NAME; } catch {}
            if (tempArrowSlot >= 0) {
                try { container.setItem(tempArrowSlot, arr); this.adaptiveBowUsed = true; } catch {}
            } else {
                let freeSlot = -1;
                for (let i = container.size - 1; i >= 0; i--) {
                    if (!container.getItem(i)) { freeSlot = i; break; }
                }
                if (freeSlot < 0) {
                    freeSlot = container.size - 1;
                    const oldArrSlot = container.getItem(freeSlot);
                    if (oldArrSlot && !this.savedItemBeforeAdaptiveArrow) this.savedItemBeforeAdaptiveArrow = oldArrSlot;
                }
                try { container.setItem(freeSlot, arr); this.adaptiveBowUsed = true; } catch {}
            }
        }
        return !!this.getRangedWeaponInfo();
    },

    // Vanilla tactical Splash Healing II against clustered Undead (>= 3 mobs in 4.5m): hurts Undead and heals allies.
    tryUndeadSplashHealing(dim, bLoc, target, d) {
        if (!this.isOnline() || !target?.isValid || d < 4.0 || d > 9.5) return false;
        const now = Main.currentTick;
        if (now - (this.lastUndeadSplashTick || 0) < 200) return false;
        const center = target.location;
        const undeadList = [];
        const allies = [];
        try {
            for (const e of dim.getEntities({ location: center, maxDistance: 4.5 })) {
                if (!e?.isValid) continue;
                if (UNDEAD_CROWD_TYPES.has(e.typeId) || this.isDynamicUndeadEntity(e)) {
                    undeadList.push(e);
                } else if (e.typeId === "minecraft:player") {
                    allies.push(e);
                }
            }
        } catch {}
        if (undeadList.length < 3) return false;

        this.lastUndeadSplashTick = now;
        this.lastActionLabel = "splash_heal_undead(" + undeadList.length + ")";
        try {
            this.bot.lookAtEntity(target);
            try { dim.playSound("random.glass", center); } catch {}
            try { dim.spawnParticle("minecraft:heart_particle", { x: center.x, y: center.y + 1.2, z: center.z }); } catch {}
            try { dim.spawnParticle("minecraft:villager_happy", { x: center.x, y: center.y + 0.8, z: center.z }); } catch {}
            for (const u of undeadList) {
                try { u.applyDamage(10, { cause: "magic", damagingEntity: this.bot }); } catch {}
            }
            for (const p of allies) {
                try { p.addEffect("instant_health", 1, { amplifier: 1, showParticles: false }); } catch {}
            }
            this.notify("§d[Splash Healing II] §5" + this.getBotName() + " §fmenghantam §e" + undeadList.length + " Undead §fdengan Splash Healing II!");
            return true;
        } catch {
            return false;
        }
    },

    cleanupTempAdaptiveBow() {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        this.adaptiveBowUsed = false;
        this.activeTacticalCrossbowStyle = null;
        if (!container) return;
        try {
            let restoredBow = false;
            let restoredArr = false;
            for (let i = 0; i < container.size; i++) {
                const it = container.getItem(i);
                if (!it) continue;
                if (it.nameTag === TEMP_ADAPTIVE_BOW_NAME || it.nameTag === TEMP_CROWD_CROSSBOW_NAME) {
                    if (!restoredBow && this.savedItemBeforeAdaptiveBow) {
                        container.setItem(i, this.savedItemBeforeAdaptiveBow);
                        this.savedItemBeforeAdaptiveBow = null;
                        restoredBow = true;
                    } else {
                        container.setItem(i, undefined);
                    }
                } else if (it.nameTag === TEMP_ADAPTIVE_ARROW_NAME) {
                    if (!restoredArr && this.savedItemBeforeAdaptiveArrow) {
                        container.setItem(i, this.savedItemBeforeAdaptiveArrow);
                        this.savedItemBeforeAdaptiveArrow = null;
                        restoredArr = true;
                    } else {
                        container.setItem(i, undefined);
                    }
                }
            }
            if (this.savedItemBeforeAdaptiveBow) {
                container.addItem(this.savedItemBeforeAdaptiveBow);
                this.savedItemBeforeAdaptiveBow = null;
            }
            if (this.savedItemBeforeAdaptiveArrow) {
                container.addItem(this.savedItemBeforeAdaptiveArrow);
                this.savedItemBeforeAdaptiveArrow = null;
            }
        } catch {}
    },

    // Geser mencari sudut tembak bersih jika terhalang pilar/dinding Trial Chamber (tetap dalam radius Bodyguard jika sedang mengawal!)
    repositionForWardenShot(dim, bLoc, warden, wDist) {
        const wLoc = warden.location;
        const guardOwner = this.getProtectedGuardOwner(dim);
        const ownerLoc = guardOwner ? guardOwner.location : null;
        const baseAng = Math.atan2(bLoc.z - wLoc.z, bLoc.x - wLoc.x);
        const targetR = Math.max(9.5, Math.min(ownerLoc ? 13.0 : 16.0, wDist));
        const offsets = [0.75, -0.75, 1.35, -1.35, 2.0, -2.0];
        const fy = Math.floor(bLoc.y);

        let bestPt = null;
        let bestScore = Infinity;
        for (const off of offsets) {
            const ang = baseAng + off;
            const cx = Math.floor(wLoc.x + Math.cos(ang) * targetR);
            const cz = Math.floor(wLoc.z + Math.sin(ang) * targetR);
            const gy = this.findGroundY(dim, cx, cz, fy, false);
            if (gy === null || Math.abs(gy - fy) > 3) continue;
            if (!this.isSafePearlLandingSpot(dim, cx, gy, cz)) continue;
            const cand = { x: cx + 0.5, y: gy, z: cz + 0.5 };
            if (ownerLoc && dist3(cand, ownerLoc) > 14.0) continue;
            if (!this.hasClearArrowShot(dim, cand, warden)) continue;
            const sc = dist3(bLoc, cand) + (ownerLoc ? dist3(cand, ownerLoc) * 0.6 : 0);
            if (sc < bestScore) {
                bestScore = sc;
                bestPt = cand;
            }
        }
        this.setShieldBlocking(false);
        if (bestPt) {
            this.lastActionLabel = "warden_reposition(" + Math.round(wDist) + "m)";
            try { this.bot.moveToLocation(bestPt, { speed: 1.0 }); } catch {}
            return true;
        }
        if (ownerLoc && dist3(bLoc, ownerLoc) > 11.0) {
            this.lastActionLabel = "warden_regroup_owner";
            try { this.bot.moveToLocation(ownerLoc, { speed: 1.0 }); } catch {}
            return true;
        }
        if (wDist > 15.0) {
            this.lastActionLabel = "warden_seek_los(" + Math.round(wDist) + "m)";
            try { this.bot.navigateToEntity(warden, 1.0); } catch {}
            return true;
        }
        const ret = this.computeSmartRetreatSpot(dim, bLoc, wLoc, 6.5);
        if (ret.spot && (!ownerLoc || dist3(ret.spot, ownerLoc) <= 13.5)) {
            this.lastActionLabel = "warden_kite(" + Math.round(wDist) + "m)";
            try { this.bot.moveToLocation(ret.spot, { speed: 1.0 }); } catch {}
            return true;
        }
        return false;
    },

    // Context-aware pro-player anti-crowd ranged arsenal:
    // 1) Clustered Undead (>= 3 in 4.0-9.5m): Splash Healing II (hurts Undead, heals allies).
    // 2) High ground (>= 3 blocks above target) + player safe: Multishot Red Firework 7-Star Crossbow.
    // 3) Flat ground / cave (6-10.5m): Multishot + Quick Charge III Arrow Crossbow (3-arrow shotgun).
    // 4) Flat ground / cave (10.5-24m): Piercing IV + Quick Charge III Arrow Crossbow (punches through up to 5 mobs).
    tryCrowdFireworkCrossbow(dim, bLoc, target, d, allowOnHorse = false) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || !target?.isValid || this.eatingFoodId) return false;
        if (this.bot.isInWater || this.isAirCombatActive() || (this.cavalryActive && !allowOnHorse)) return false;

        if (!allowOnHorse && this.tryUndeadSplashHealing(dim, bLoc, target, d)) {
            return true;
        }

        if (d < 6.0 || d > 26.0) return false;
        if (!this.hasClearArrowShot(dim, bLoc, target)) return false;

        const cluster = this.countClusteredHostiles(dim, target.location, 8.0);
        const minCluster = target.typeId === "minecraft:creeper" ? 3 : 2;
        if (cluster.wardens < 2 && cluster.hostiles < minCluster) return false;

        const playerNear = this.isAnyHumanPlayerNear(dim, target.location, 6.5);
        const hasHighGround = (bLoc.y - target.location.y) >= 3.0;
        const now = Main.currentTick;
        if (!this.crowdCbBlockedMap) this.crowdCbBlockedMap = new Map();
        const blockedUntil = this.crowdCbBlockedMap.get(target.id) || 0;
        const canUseFirework = hasHighGround && !playerNear && d >= 7.0 && now >= blockedUntil;

        // Flat ground / cave / uphill (or player near target): use Piercing IV (line) or Multishot (mid-range wide crowd) arrow crossbow instead of Firework!
        if (!canUseFirework) {
            if (allowOnHorse) return false;
            this.cleanupTempFireworkCrossbow();
            const curStyle = this.activeTacticalCrossbowStyle;
            const style = d <= 10.0 ? "multishot" : (d >= 11.5 ? "piercing" : (curStyle || (d <= 10.5 ? "multishot" : "piercing")));
            if (!this.ensureTempTacticalCrossbowAndArrows(style)) return false;
            const ok = this.startOrContinueRangedAttack(dim, bLoc, target, d);
            if (ok) {
                this.lastActionLabel = (style === "multishot" ? "crowd_multishot_cb(" : "crowd_piercing_cb(") + cluster.hostiles + "mobs)";
            }
            return ok;
        }

        // High-ground Firework miss detection: if 2 consecutive Firework shots fail to damage target, block Firework for 6s and switch to Piercing/Multishot arrows.
        const curTargetHp = target.getComponent("minecraft:health")?.currentValue ?? 20;
        if (this.crowdCbTrackId === target.id) {
            if (curTargetHp < (this.crowdCbTrackHp ?? curTargetHp) - 0.5) {
                this.crowdCbTrackHp = curTargetHp;
                this.crowdCbMissShots = 0;
            } else if ((this.crowdCbMissShots || 0) >= 2 && now >= (this.indoorWardenCbNextTick || 0)) {
                this.crowdCbBlockedMap.set(target.id, now + 120);
                this.crowdCbMissShots = 0;
                this.crowdCbTrackId = null;
                return false;
            }
        } else {
            this.crowdCbTrackId = target.id;
            this.crowdCbTrackHp = curTargetHp;
            this.crowdCbMissShots = 0;
        }

        if (now < (this.indoorWardenCbNextTick || 0)) {
            try { this.aimCrossbowAtTarget(this.bot.location, target); } catch {}
            return true;
        }
        const cbSlot = this.equipFreshLoadedRedCrossbowSlot(dim, bLoc);
        if (cbSlot < 0) return false;

        this.cancelRangedDraw();
        this.indoorWardenCbNextTick = now + 18;
        this.indoorWardenCbUsed = true;
        this.crowdCbMissShots = (this.crowdCbMissShots || 0) + 1;
        this.fireworkAimLockUntilTick = now + 4;
        this.lastActionLabel = "highground_firework_cb(" + cluster.hostiles + "mobs)";
        try {
            if (!allowOnHorse) {
                try { this.bot.stopMoving(); } catch {}
            }
            if (this.bot.selectedSlotIndex !== cbSlot) this.bot.selectedSlotIndex = cbSlot;
            this.aimCrossbowAtTarget(this.bot.location, target);
            system.runTimeout(() => {
                try {
                    if (!this.isOnline() || !target?.isValid) return;
                    if (!allowOnHorse) {
                        try { this.bot.stopMoving(); } catch {}
                    }
                    if (this.bot.selectedSlotIndex !== cbSlot) this.bot.selectedSlotIndex = cbSlot;
                    this.aimCrossbowAtTarget(this.bot.location, target);
                    this.bot.useItemInSlot(cbSlot);
                    this.bot.stopUsingItem();
                } catch {}
            }, 2);
            return true;
        } catch {
            return false;
        }
    },

    // Kiting Darat Indoor lawan Warden (Trial Chamber / Gua):
    // - Gerombolan besar (>= 2 Warden atau >= 3 musuh ngumpul) & player jauh -> Pre-Loaded Crossbow Roket Merah 7-Star!
    // - 1v1 / player dekat (< 6.5m) -> 100% BUSUR ALAMI (pegang bow, tarik tali, lepas panah asli via RangedCombat!)
    tryIndoorWardenRangedCombat(dim, bLoc, warden, wDist) {
        if (!this.isOnline() || !warden?.isValid || this.eatingFoodId) return false;
        if (!this.hasClearArrowShot(dim, bLoc, warden)) return false;

        if (this.tryCrowdFireworkCrossbow(dim, bLoc, warden, wDist)) {
            return true;
        }

        // 100% BUSUR ALAMI: Ahmad pegang Busur di tangan, tarik tali busur penuh, bidik ballistik 10Hz, & lepas panah asli!
        if (!this.ensureTempAdaptiveBowAndArrows()) return false;
        this.lastActionLabel = "indoor_warden_bow(" + Math.round(wDist) + "m)";
        return this.startOrContinueRangedAttack(dim, bLoc, warden, wDist);
    },

    // Bersihkan semua kuda perang sementara milik Ahmad (anti spam kuda liar di map!)
    cleanupStrayWarhorses(dim) {
        try {
            if (this.cavalryHorse?.isValid) {
                try { this.cavalryHorse.getComponent("minecraft:rideable")?.ejectRiders(); } catch {}
                try { this.cavalryHorse.remove(); } catch {}
            }
        } catch {}
        this.cavalryHorse = null;
        try {
            const d = dim || this.bot?.dimension || overworld;
            const myWhTag = this.getEntityTag("warhorse");
            if (d) {
                for (const e of d.getEntities({ tags: [myWhTag] })) {
                    try { e.getComponent("minecraft:rideable")?.ejectRiders(); } catch {}
                    try { e.remove(); } catch {}
                }
            }
        } catch {}
    },

    isWalkableHorseSpot(dim, x, z, baseY) {
        const fx = Math.floor(x);
        const fz = Math.floor(z);
        const fy = Math.floor(baseY);
        const gy = this.findGroundY(dim, fx, fz, fy, false);
        if (gy === null || Math.abs(gy - fy) > 2) return null;
        try {
            const floor = dim.getBlock({ x: fx, y: gy - 1, z: fz });
            if (!floor || floor.isLiquid || floor.isAir) return null;
            if (this.hasAdjacentLava(dim, { x: fx, y: gy, z: fz })) return null;
            for (let dy = 0; dy <= 2; dy++) {
                const b = dim.getBlock({ x: fx, y: gy + dy, z: fz });
                if (b && !b.isAir && !this.isPassableBlock(b)) return null;
            }
        } catch {
            return null;
        }
        return gy;
    },

    isHorseLineClear(dim, p1, p2, samples = 5) {
        const baseY = p1.y;
        for (let i = 1; i <= samples; i++) {
            const t = i / samples;
            const x = p1.x + (p2.x - p1.x) * t;
            const z = p1.z + (p2.z - p1.z) * t;
            const gy = this.isWalkableHorseSpot(dim, x, z, baseY);
            if (gy === null) return false;
        }
        return true;
    },

    isOpenTerrainForCavalry(dim, bLoc, tLoc) {
        const bx = Math.floor(bLoc.x), by = Math.floor(bLoc.y), bz = Math.floor(bLoc.z);
        const tx = Math.floor(tLoc.x), ty = Math.floor(tLoc.y), tz = Math.floor(tLoc.z);
        if (Math.abs(ty - by) > 3) return false;
        if (!this.hasOpenSkyAbove(dim, bx, by + 1, bz, 8)) return false;
        if (!this.hasOpenSkyAbove(dim, tx, ty + 1, tz, 8)) return false;
        if (this.isPosInSafeZoneOnly(bLoc, dim?.id) || this.isPosInSafeZoneOnly(tLoc, dim?.id)) return false;

        let clearDirs = 0;
        for (let i = 0; i < 6; i++) {
            const ang = (i * Math.PI * 2) / 6;
            const cx = tLoc.x + Math.cos(ang) * 6.0;
            const cz = tLoc.z + Math.sin(ang) * 6.0;
            if (this.isWalkableHorseSpot(dim, cx, cz, tLoc.y) !== null) clearDirs++;
        }
        return clearDirs >= 4;
    },

    // Start Warhorse cavalry only on open Overworld ground (never in Nether lava, End void, or while flying/riding).
    shouldStartCavalryCombat(dim, bLoc, target, d, hostileCount = 1) {
        if (!this.isOnline() || !this.adaptiveCombatEnabled || this.combatStance === "peace") return false;
        if (dim?.id === "minecraft:the_nether" || dim?.id === "minecraft:the_end") return false;
        if (this.isAirCombatActive() || this.skyRiderGhastActive || this.skyRiderMaceDiveActive || this.destrGhastActive || this.destrFreefallMaceActive || this.ghastTravelActive
            || this.aquaticCombatActive || this.cavalryActive || this.travelHorseActive || this.rageMaceDiveActive) return false;
        if (this.elytraCombatEnabled && !this.rageModeActive && hostileCount >= 4) return false;
        if (this.bot.isInWater || this.isWaterAtOrBelow(dim, bLoc) || this.isInLavaNow(dim, bLoc) || this.eatingFoodId) return false;
        if (this.aquaticCombatEnabled && this.isWetForTridentCombat(dim, bLoc)) return false;
        if (Main.currentTick < (this.cavalryCooldownUntilTick || 0)) return false;
        if (!target?.isValid) return false;
        const allowWardenAggr = this.combatStance === "agresif" || this.combatStance === "nightmare";
        if ((target.typeId === "minecraft:warden" && !allowWardenAggr) || target.typeId === "minecraft:wither") return false;
        if (this.isDynamicFlyingEntity(dim, target)) return false;
        const maxD = this.rageModeActive ? 15.5 : 14.5;
        if (d < 7.0 || d > maxD) return false;
        // Saat Mode Rage: jika sudah ada musuh mepet <= 4.8m -> tetap Close Combat Rage (Pedang + Mace Smash), jangan panggil kuda!
        if (this.rageModeActive && this.countCloseCrowdHostiles(dim, bLoc, 4.8).count >= 1) return false;

        const hpVal = this.bot.getComponent("minecraft:health")?.currentValue ?? 20;
        if (hpVal < 9) return false;
        return this.isOpenTerrainForCavalry(dim, bLoc, target.location);
    },

    // Summon Kuda Perang Hitam/Coklat Ber-Armor Diamond yang CEPAT + langsung naik ke punggungnya!
    startCavalryCombat(dim, bLoc, target) {
        if (this.isSubsystemTripped?.("mount")) return false;
        if (!this.isOnline() || !target?.isValid) return false;
        this.cleanupStrayWarhorses(dim);
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}

        let horse = null;
        try {
            horse = dim.spawnEntity("minecraft:horse", { x: bLoc.x, y: bLoc.y + 0.1, z: bLoc.z });
        } catch {
            return false;
        }
        if (!horse?.isValid) return false;

        try {
            const myWhTag = this.getEntityTag("warhorse");
            horse.addTag(WARHORSE_TAG);
            horse.addTag(myWhTag);
            horse.addTag(this.getOwnerTag());
            horse.nameTag = "§5Kuda Perang " + this.getBotName();
            try { horse.triggerEvent("minecraft:ageable_grow_up"); } catch {}
            try { horse.triggerEvent("minecraft:on_tame"); } catch {}
            try { horse.getComponent("minecraft:tameable")?.tame(this.bot); } catch {}
            try {
                const vComp = horse.getComponent("minecraft:variant");
                if (vComp) vComp.value = Math.random() < 0.6 ? 4 : 5;
            } catch {}
            let saddled = false;
            try {
                const eq = horse.getComponent("minecraft:equippable");
                if (eq) eq.setEquipment(EquipmentSlot.Body, new ItemStack("minecraft:diamond_horse_armor", 1));
            } catch {}
            try {
                const inv = horse.getComponent("minecraft:inventory")?.container;
                if (inv) {
                    inv.setItem(0, new ItemStack("minecraft:saddle", 1));
                    inv.setItem(1, new ItemStack("minecraft:diamond_horse_armor", 1));
                    saddled = true;
                }
            } catch {}
            if (!saddled) {
                try { dim.runCommand("replaceitem entity @e[tag=" + WARHORSE_TAG + ",c=1] slot.saddle 0 saddle"); } catch {}
                try { dim.runCommand("replaceitem entity @e[tag=" + WARHORSE_TAG + ",c=1] slot.armor.body 0 diamond_horse_armor"); } catch {}
            }
            try { horse.addEffect("speed", 6000, { amplifier: this.rageModeActive ? 3 : 2, showParticles: false }); } catch {}
            try { horse.addEffect("jump_boost", 6000, { amplifier: 1, showParticles: false }); } catch {}
            try { horse.addEffect("resistance", 6000, { amplifier: 1, showParticles: false }); } catch {}
            try { horse.addEffect("regeneration", 6000, { amplifier: this.rageModeActive ? 1 : 0, showParticles: false }); } catch {}
            if (this.rageModeActive) {
                try { horse.addEffect("absorption", 600, { amplifier: 1, showParticles: false }); } catch {}
                try { dim.spawnParticle("minecraft:basic_flame_particle", { x: bLoc.x, y: bLoc.y + 1.0, z: bLoc.z }); } catch {}
                try { dim.playSound("mob.horse.angry", bLoc); } catch {}
            }

            const rideable = horse.getComponent("minecraft:rideable");
            const mounted = rideable ? rideable.addRider(this.bot) : false;
            if (!mounted) {
                try { horse.remove(); } catch {}
                return false;
            }
        } catch {
            try { if (horse?.isValid) horse.remove(); } catch {}
            return false;
        }

        this.ensureTempSpearSlot();
        this.cavalryActive = true;
        this.cavalryHorse = horse;
        this.cavalryTarget = target;
        this.cavalryPhase = "charge";
        this.cavalryPhaseStartTick = Main.currentTick;
        this.cavalryStarStep = 0;
        this.cavalryPassDir = null;
        this.cavalryTurnSpot = null;
        this.cavalryLastHitTick = 0;
        this.cavalryStuckTicks = 0;
        this.cavalryLastHorsePos = { x: horse.location.x, y: horse.location.y, z: horse.location.z };
        this.cavalryUnmountedTicks = 0;
        this.lastActionLabel = "cavalry_charge:" + target.typeId.replace("minecraft:", "");

        try { dim.playSound("mob.horse.angry", bLoc); } catch {}
        try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: bLoc.x, y: bLoc.y + 1.0, z: bLoc.z }); } catch {}
        if (Main.currentTick - (this.lastCavalryAnnounceTick || 0) >= 300) {
            this.lastCavalryAnnounceTick = Main.currentTick;
            this.notify("§6[KAVALERI DARAT] §5" + this.getBotName() + " §fmemanggil §eKuda Perang & Tombak §f— menerjang pola Bintang ke §c" + target.typeId.replace("minecraft:", "") + "§f!");
        }
        return true;
    },

    abortCavalryImmediate(cooldownTicks = 120, reason = "done") {
        if (!this.cavalryActive && !this.cavalryHorse) return;
        const dim = this.bot?.dimension || overworld;
        const lastTarget = this.cavalryTarget;
        this.cavalryActive = false;
        this.cavalryPhase = null;
        this.cavalryTarget = null;
        this.cavalryTurnSpot = null;
        this.cavalryPassDir = null;
        this.cavalryCooldownUntilTick = Main.currentTick + cooldownTicks;
        try {
            if (this.cavalryHorse?.isValid) {
                try { this.cavalryHorse.getComponent("minecraft:rideable")?.ejectRiders(); } catch {}
                try { dim.spawnParticle("minecraft:campfire_smoke_particle", { x: this.cavalryHorse.location.x, y: this.cavalryHorse.location.y + 1, z: this.cavalryHorse.location.z }); } catch {}
                try { this.cavalryHorse.remove(); } catch {}
            }
        } catch {}
        this.cavalryHorse = null;
        try { this.bot?.stopUsingItem(); } catch {}
        try { this.bot?.stopMoving(); } catch {}
        this.cleanupTempSpear();

        if (reason === "horse_dead" || reason === "dismounted" || reason === "stuck" || reason === "low_hp") {
            try { this.bot?.addEffect("resistance", 40, { amplifier: 1, showParticles: false }); } catch {}
            try { this.bot?.addEffect("speed", 60, { amplifier: 1, showParticles: false }); } catch {}
            if (lastTarget?.isValid && this.isOnline()) {
                try {
                    const bLoc = this.bot.location;
                    const tLoc = lastTarget.location;
                    const d = dist3(bLoc, tLoc);
                    if (d <= 6.5) {
                        const dx = bLoc.x - tLoc.x;
                        const dz = bLoc.z - tLoc.z;
                        const h = Math.hypot(dx, dz) || 1;
                        this.bot.applyKnockback({ x: (dx / h) * 0.72, z: (dz / h) * 0.72 }, 0.30);
                        const ret = this.computeSmartRetreatSpot(dim, bLoc, tLoc, 6.0);
                        if (ret.spot) this.bot.moveToLocation(ret.spot, { speed: 1.0 });
                    }
                } catch {}
            }
            if (reason === "horse_dead") {
                if (this.rageModeActive) {
                    // FALLBACK MOUNTED RAGE -> RAGE DARAT: kuda gugur -> tetap Mode Rage + pental musuh + ganti Pedang Rage & Shield Rage!
                    try {
                        const bLoc = this.bot.location;
                        const blast = this.countCloseCrowdHostiles(dim, bLoc, 6.2).list;
                        try { dim.playSound("breeze_wind_charge.burst", bLoc); } catch {}
                        try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: bLoc.x, y: bLoc.y + 0.6, z: bLoc.z }); } catch {}
                        for (const e of blast) {
                            const dx = e.location.x - bLoc.x, dz = e.location.z - bLoc.z;
                            const h = Math.hypot(dx, dz) || 1;
                            try { e.applyKnockback({ x: (dx / h) * 1.35, z: (dz / h) * 1.35 }, 0.48); } catch {}
                        }
                    } catch {}
                    this.ensureRageOffhandShield(true);
                    this.ensureRageSwordSlot();
                    this.notify("§4🔥 [Fallback Rage Darat] §5" + this.getBotName() + " §fKuda gugur → langsung ganti Pedang Diamond Rage + Shield!");
                } else {
                    this.notify("§e[Kavaleri] §5" + this.getBotName() + " §fKuda Perang gugur → langsung lompat mundur & tempur darat!");
                }
            }
        }
    },

    // Pack-Aware Target Selection: jika musuh bergerombol (misal 4 Ravager), pilih musuh di PINGGIR LUAR terdekat dengan kuda (JANGAN menerjang ke tengah kerumunan!)
    pickNextCavalryTarget(dim, pos) {
        try {
            const nearby = dim.getEntities({ location: pos, maxDistance: 26 });
            const candidates = [];
            for (const e of nearby) {
                if (!e?.isValid || e.id === this.bot?.id || e.id === this.cavalryHorse?.id) continue;
                const allowWardenAggr = this.combatStance === "agresif" || this.combatStance === "nightmare";
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip" || (e.typeId === "minecraft:warden" && !allowWardenAggr) || e.typeId === "minecraft:wither") continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                if (!this.isDynamicHostileEntity(e, allowWardenAggr)) continue;
                if (this.isEntityBlacklisted(e.id)) continue;
                if (Math.abs(e.location.y - pos.y) > 3.5) continue;
                candidates.push(e);
            }
            if (candidates.length === 0) return null;
            let cx = 0, cz = 0;
            for (const c of candidates) { cx += c.location.x; cz += c.location.z; }
            cx /= candidates.length;
            cz /= candidates.length;

            let best = null;
            let bestScore = Infinity;
            for (const e of candidates) {
                const dHorse = dist3(pos, e.location);
                const dCentroid = Math.hypot(e.location.x - cx, e.location.z - cz);
                // Prioritaskan musuh yang paling dekat dengan tepi luar (dCentroid besar)
                const creepPen = e.typeId === "minecraft:creeper" ? 1.0 : 0;
                const sc = dHorse - dCentroid * 0.65 + creepPen;
                if (sc < bestScore) { bestScore = sc; best = e; }
            }
            return best;
        } catch {
            return null;
        }
    },

    // Pilih titik sudut Bintang (☆) berikutnya (~144°) yang jauh dari SELURUH gerombolan musuh (anti putar balik ke tengah Ravager!)
    pickNextStarVertex(dim, horseLoc, targetLoc) {
        const curAng = Math.atan2(horseLoc.z - targetLoc.z, horseLoc.x - targetLoc.x);
        const offsets = [2.513, -2.513, 2.0, -2.0, 3.05, 1.55, -1.55];
        const pack = this.countCloseCrowdHostiles(dim, targetLoc, 14.0).list;

        let bestPt = null;
        let bestSafety = -Infinity;
        for (const off of offsets) {
            const ang = curAng + off;
            for (const r of [12.5, 10.5, 14.5]) {
                const vx = targetLoc.x + Math.cos(ang) * r;
                const vz = targetLoc.z + Math.sin(ang) * r;
                if (this.isPosProtected({ x: vx, y: targetLoc.y, z: vz }, dim?.id)) continue;
                const gy = this.isWalkableHorseSpot(dim, vx, vz, targetLoc.y);
                if (gy === null) continue;
                const pt = { x: vx, y: gy, z: vz };
                // Hitung jarak minimum titik sudut ini dari seluruh musuh dalam gerombolan (semakin jauh & bersih semakin baik!)
                let minDPack = 20;
                for (const m of pack) {
                    const dm = Math.hypot(m.location.x - vx, m.location.z - vz);
                    if (dm < minDPack) minDPack = dm;
                }
                const lineClearBonus = this.isHorseLineClear(dim, pt, targetLoc, 4) ? 5 : 0;
                const safety = minDPack + lineClearBonus;
                if (safety > bestSafety) {
                    bestSafety = safety;
                    bestPt = pt;
                }
            }
        }
        return bestPt;
    },

    steerWarhorseToward(dim, horse, goalX, goalZ, speedForce = 0.78) {
        const hLoc = horse.location;
        const dx = goalX - hLoc.x;
        const dz = goalZ - hLoc.z;
        const horiz = Math.hypot(dx, dz) || 0.0001;
        let ux = dx / horiz;
        let uz = dz / horiz;

        let jumpY = 0.0;
        const fy = Math.floor(hLoc.y);
        const ax = Math.floor(hLoc.x + ux * 1.9);
        const az = Math.floor(hLoc.z + uz * 1.9);
        try {
            const blk0 = dim.getBlock({ x: ax, y: fy, z: az });
            const blk1 = dim.getBlock({ x: ax, y: fy + 1, z: az });
            const blk2 = dim.getBlock({ x: ax, y: fy + 2, z: az });
            const solid0 = blk0 && !blk0.isAir && !this.isPassableBlock(blk0);
            const solid1 = blk1 && !blk1.isAir && !this.isPassableBlock(blk1);
            const solid2 = blk2 && !blk2.isAir && !this.isPassableBlock(blk2);
            const isLiquidAhead = (blk0 && blk0.isLiquid) || (dim.getBlock({ x: ax, y: fy - 1, z: az })?.isLiquid);
            // LAPIS 1 ANTISIPASI JURANG KUDA: cek drop >= 3 blok atau lava pada 2.6 & 4.0 blok di depan kuda sebelum menginjak bibir jurang!
            const horseDrop1 = this.getDropDepthAt(dim, hLoc.x + ux * 2.6, hLoc.z + uz * 2.6, hLoc.y, 4);
            const horseDrop2 = this.getDropDepthAt(dim, hLoc.x + ux * 4.0, hLoc.z + uz * 4.0, hLoc.y, 4);
            const cliffAhead = horseDrop1.depth >= 3 || horseDrop1.hitLava || horseDrop2.depth >= 4 || horseDrop2.hitLava;

            if (isLiquidAhead || cliffAhead || (solid0 && solid1 && solid2)) {
                const sideAngs = [0.95, -0.95, 1.45, -1.45];
                const baseA = Math.atan2(uz, ux);
                let steered = false;
                for (const sa of sideAngs) {
                    const na = baseA + sa;
                    const nx = Math.cos(na), nz = Math.sin(na);
                    if (this.isWalkableHorseSpot(dim, hLoc.x + nx * 2.2, hLoc.z + nz * 2.2, hLoc.y) !== null) {
                        ux = nx;
                        uz = nz;
                        steered = true;
                        break;
                    }
                }
                if (!steered) return false;
            } else if (solid0 && !solid2) {
                jumpY = solid1 ? 0.50 : 0.36;
            }
        } catch {}

        const yaw = Math.atan2(-ux, uz) * (180 / Math.PI);
        // FIX KUDA UNDUR-UNDUR: selalu bandingkan dengan rotasi ASLI kuda saat ini (bukan cache!), agar badan kuda 100% menghadap ke arah lari!
        let realHorseYaw = yaw + 99;
        try {
            const rot = horse.getRotation();
            if (rot && Number.isFinite(rot.y)) realHorseYaw = rot.y;
        } catch {}
        const diffHorseYaw = Math.abs(((yaw - realHorseYaw + 540) % 360) - 180);
        if (diffHorseYaw >= 3) {
            try { horse.setRotation({ x: 0, y: yaw }); } catch {}
        }
        const prevBotYaw = typeof this.cavalryLastYaw === "number" ? this.cavalryLastYaw : yaw + 99;
        const diffBotYaw = Math.abs(((yaw - prevBotYaw + 540) % 360) - 180);
        if (diffBotYaw >= 6 && Main.currentTick >= (this.fireworkAimLockUntilTick || 0)) {
            this.cavalryLastYaw = yaw;
            try { this.bot.setRotation({ x: 0, y: yaw }); } catch {}
        }
        try {
            horse.applyKnockback({ x: ux * speedForce, z: uz * speedForce }, jumpY);
        } catch {}
        return true;
    },

    // Loop presisi 10Hz (tiap 2 tick) Kavaleri Kuda Perang Pack-Aware Pola Bintang (☆) + Mounted Rage Knight!
    tickCavalryCombat2Tick() {
        if (!this.cavalryActive) return;
        this.touchSubsystemHeartbeat?.("cavalryActive", 2400);
        if (!this.isOnline() || !this.adaptiveCombatEnabled) {
            this.abortCavalryImmediate(80, "off");
            return;
        }
        const dim = this.bot.dimension || overworld;
        const horse = this.cavalryHorse;

        if (!horse?.isValid) {
            this.abortCavalryImmediate(180, "horse_dead");
            return;
        }
        const horseHp = horse.getComponent("minecraft:health")?.currentValue ?? 0;
        if (horseHp <= 0) {
            this.abortCavalryImmediate(180, "horse_dead");
            return;
        }
        // Jika hujan turun, kena air, menyentuh lava, atau sedang terbang aktif -> turun aman!
        if (horse.isInWater || this.bot.isInWater || this.isInLavaNow(dim, horse.location) || this.isAirCombatActive()
            || (this.aquaticCombatEnabled && this.isWetForTridentCombat(dim, horse.location))) {
            this.abortCavalryImmediate(80, "env");
            return;
        }

        let stillMounted = false;
        try {
            const riding = this.bot.getComponent("minecraft:riding");
            if (riding?.entityRidingOn?.id === horse.id) stillMounted = true;
        } catch {}
        if (!stillMounted) {
            this.cavalryUnmountedTicks = (this.cavalryUnmountedTicks || 0) + 2;
            if (this.cavalryUnmountedTicks <= 4 && dist3(this.bot.location, horse.location) <= 3.5) {
                try { horse.getComponent("minecraft:rideable")?.addRider(this.bot); } catch {}
            } else {
                this.abortCavalryImmediate(140, "dismounted");
                return;
            }
        } else {
            this.cavalryUnmountedTicks = 0;
        }

        const hLoc = horse.location;
        const hpVal = this.bot.getComponent("minecraft:health")?.currentValue ?? 20;
        const hasHealFood = this.countItems((id) => id === "minecraft:enchanted_golden_apple" || id === "minecraft:golden_apple" || id.includes("cooked_")) > 0;
        if (hpVal <= 5 && !hasHealFood) {
            this.abortCavalryImmediate(120, "low_hp");
            return;
        }

        // CRIMSON WARHORSE RAGE AURA + AUTO-DISMOUNT ANTI-KEPUNG VEX/MOB (<= 4.2m):
        if (this.rageModeActive) {
            if (Main.currentTick % 6 === 0) {
                try { dim.spawnParticle("minecraft:basic_flame_particle", { x: hLoc.x, y: hLoc.y + 0.9, z: hLoc.z }); } catch {}
            }
            const tightPack = this.countCloseCrowdHostiles(dim, hLoc, 4.2);
            const hasCloseVex = tightPack.list.some((m) => m.typeId === "minecraft:vex");
            if (hasCloseVex || tightPack.count >= 3) {
                this.abortCavalryImmediate(100, "rage_dismount_swarm");
                return;
            }
        }
        // ANTI-GANGBANG DI ATAS KUDA: jika dikepung >= 2 musuh dalam 5.4m -> lontarkan WIND CHARGE langsung dari atas kuda (2x tetap dikepung -> MODE RAGE!)
        const closeCrowd = this.countCloseCrowdHostiles(dim, hLoc, 5.4);
        if (closeCrowd.count >= 2 && this.tryWindChargeBurst(dim, hLoc)) {
            if (!this.cavalryActive) return; // jika baru masuk Mode Rage
        }

        // ANTI-CREEPER KAVALERI PROAKTIF: jangan kabur sebelum menusuk!
        // Hanya menghindar cepat jika Creeper mepet < 2.8m saat cooldown tusukan belum siap; kalau tusukan siap, langsung seruduk-tusuk & pental jauh di fase charge!
        for (const m of closeCrowd.list) {
            if (m.typeId === "minecraft:creeper") {
                const dm = dist3(hLoc, m.location);
                if (dm < 2.8 && (Main.currentTick - (this.cavalryLastHitTick || 0) < 12)) {
                    const awX = hLoc.x - m.location.x, awZ = hLoc.z - m.location.z;
                    const awH = Math.hypot(awX, awZ) || 1;
                    this.cavalryPassDir = { x: awX / awH, z: awZ / awH };
                    this.cavalryPhase = "pass_through";
                    this.cavalryPhaseStartTick = Main.currentTick;
                    break;
                }
            }
        }

        if (this.cavalryLastHorsePos && dist3(hLoc, this.cavalryLastHorsePos) < 0.45) {
            this.cavalryStuckTicks = (this.cavalryStuckTicks || 0) + 2;
            if (this.cavalryStuckTicks >= 26) {
                this.abortCavalryImmediate(120, "stuck");
                return;
            }
        } else {
            this.cavalryStuckTicks = 0;
            this.cavalryLastHorsePos = { x: hLoc.x, y: hLoc.y, z: hLoc.z };
        }

        let target = this.cavalryTarget;
        if (!target?.isValid || dist3(hLoc, target.location) > 30 || Math.abs(target.location.y - hLoc.y) > 4.5) {
            target = this.pickNextCavalryTarget(dim, hLoc);
            this.cavalryTarget = target;
            if (!target) {
                // SEAMLESS HANDOFF: jika player yang diikuti/dikawal sedang berkuda -> JANGAN hapus kuda & JANGAN Hard TP! Langsung ubah kuda yang sama jadi Kuda Travel untuk mengejar player!
                const escortP = (this.mode === "bodyguard" ? this.getProtectedGuardOwner(dim) : (this.mode === "follow" ? this.targetPlayer : null));
                if (escortP?.isValid && (!escortP.dimension?.id || escortP.dimension.id === dim.id) && !escortP.isGliding) {
                    const pRiding = !!escortP.getComponent("minecraft:riding");
                    const dEsc = dist3(hLoc, escortP.location);
                    if ((pRiding || dEsc >= 14) && dEsc <= 90) {
                        this.cavalryActive = false;
                        this.cavalryTarget = null;
                        this.cavalryPhase = null;
                        this.cavalryCooldownUntilTick = Main.currentTick + 40;
                        this.travelHorseActive = true;
                        this.travelHorseEscortPlayer = escortP;
                        this.travelHorseDest = { x: escortP.location.x, z: escortP.location.z, label: escortP.name };
                        this.travelHorseStuckTicks = 0;
                        this.travelHorseLastPos = { x: hLoc.x, y: hLoc.y, z: hLoc.z };
                        try { horse.nameTag = "§bKuda Perjalanan Ahmad"; } catch {}
                        this.cleanupTempSpear();
                        this.lastActionLabel = "horse_escort(" + Math.round(dEsc) + "m)";
                        return;
                    }
                }
                this.abortCavalryImmediate(50, "clear");
                return;
            }
            this.cavalryPhase = "charge";
            this.cavalryPhaseStartTick = Main.currentTick;
        }

        const now = Main.currentTick;
        const phaseTicks = now - (this.cavalryPhaseStartTick || now);
        const tLoc = target.location;
        const d = dist3(hLoc, tLoc);

        if (phaseTicks % 10 === 0 && (target.isInWater || !this.hasOpenSkyAbove(dim, Math.floor(tLoc.x), Math.floor(tLoc.y) + 1, Math.floor(tLoc.z), 6) || this.isPosInSafeZoneOnly(tLoc, dim?.id))) {
            this.abortCavalryImmediate(100, "indoors");
            return;
        }

        this.idleTicks = 0;
        this.areaStuckTicks = 0;

        // =========================================================================
        // FASE 1: CHARGE — Menyerempet TEPI LUAR gerombolan (away from pack centroid -> 0% masuk kepungan 4 Ravager!) -> TUSUK SPEAR -> LEWATI!
        // =========================================================================
        if (this.cavalryPhase === "charge") {
            if (this.eatingFoodId || hpVal <= 10) {
                const awX = hLoc.x - tLoc.x, awZ = hLoc.z - tLoc.z;
                const awH = Math.hypot(awX, awZ) || 1;
                this.cavalryPassDir = { x: awX / awH, z: awZ / awH };
                this.cavalryPhase = "pass_through";
                this.cavalryPhaseStartTick = now;
                return;
            }
            this.lastActionLabel = "cavalry_star_charge:" + target.typeId.replace("minecraft:", "");
            // MOUNTED FIREWORK CROSSBOW: saat jarak masih > 8.5m & ada gerombolan >= 3 mob (player aman >= 6.5m) -> tembak Crossbow Roket Merah dari punggung kuda!
            // Saat mendekat <= 8.5m -> otomatis ganti Tombak Kavaleri untuk tusukan maut!
            if (d > 8.5 && this.tryCrowdFireworkCrossbow(dim, this.bot.location, target, d, true)) {
                this.lastActionLabel = "cavalry_firework_cb(" + Math.round(d) + "m)";
            } else if (d <= 8.5) {
                this.ensureTempSpearSlot();
            }

            let vx = 0, vz = 0;
            try {
                const vel = target.getVelocity();
                if (vel) { vx = vel.x || 0; vz = vel.z || 0; }
            } catch {}
            const predX = tLoc.x + vx * 4;
            const predZ = tLoc.z + vz * 4;

            // Hitung sisi LUAR gerombolan (menjauhi pusat kerumunan Ravager lain!)
            const toDx = predX - hLoc.x, toDz = predZ - hLoc.z;
            const toH = Math.hypot(toDx, toDz) || 1;
            const rightX = -toDz / toH, rightZ = toDx / toH;
            let sideSign = ((this.cavalryStarStep || 0) % 2 === 0) ? 1 : -1;
            const pack = this.countCloseCrowdHostiles(dim, tLoc, 10.0).list;
            if (pack.length >= 2) {
                let pcx = 0, pcz = 0;
                for (const m of pack) { pcx += m.location.x; pcz += m.location.z; }
                pcx /= pack.length; pcz /= pack.length;
                const dotRight = (pcx - predX) * rightX + (pcz - predZ) * rightZ;
                // Jika pusat gerombolan ada di sebelah kanan -> menyerempet sebelah KIRI (-1), dan sebaliknya!
                sideSign = dotRight > 0 ? -1 : 1;
            }
            const grazeOff = target.typeId === "minecraft:ravager" ? 3.1 : (target.typeId === "minecraft:creeper" ? 2.6 : 1.9);
            const aimX = predX + rightX * sideSign * grazeOff;
            const aimZ = predZ + rightZ * sideSign * grazeOff;
            const ok = this.steerWarhorseToward(dim, horse, aimX, aimZ, this.rageModeActive ? 0.90 : 0.82);

            const strikeRange = target.typeId === "minecraft:ravager" ? 5.3 : (target.typeId === "minecraft:creeper" ? 5.4 : 4.9);
            if (d <= strikeRange && now - (this.cavalryLastHitTick || 0) >= 12) {
                this.cavalryLastHitTick = now;
                this.lastCombatTick = now;
                const savedHitLoc = { x: tLoc.x, y: tLoc.y, z: tLoc.z };
                try {
                    const hitYaw = Math.atan2(-(savedHitLoc.x - hLoc.x), savedHitLoc.z - hLoc.z) * (180 / Math.PI);
                    // Hanya kepala penunggang yang menoleh sesaat menusuk — JANGAN putar badan kuda ke belakang!
                    try { this.bot.setRotation({ x: 0, y: hitYaw }); } catch {}
                    this.bot.attackEntity(target);
                    if (target?.isValid) {
                        const isCreeperT = target.typeId === "minecraft:creeper";
                        target.applyDamage(this.rageModeActive ? 16 : (isCreeperT ? 12 : 11), { cause: "entityAttack", damagingEntity: this.bot });
                        const kdx = savedHitLoc.x - hLoc.x, kdz = savedHitLoc.z - hLoc.z;
                        const kh = Math.hypot(kdx, kdz) || 1;
                        const kbPush = isCreeperT ? 0.88 : 0.65;
                        target.applyKnockback({ x: (kdx / kh) * kbPush, z: (kdz / kh) * kbPush }, isCreeperT ? 0.36 : 0.34);
                    }
                    try { dim.playSound("item.trident.hit", savedHitLoc); } catch {}
                    try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: savedHitLoc.x, y: savedHitLoc.y + 1.0, z: savedHitLoc.z }); } catch {}
                    if (this.rageModeActive) {
                        try { dim.spawnParticle("minecraft:basic_flame_particle", { x: savedHitLoc.x, y: savedHitLoc.y + 1.0, z: savedHitLoc.z }); } catch {}
                    }
                    this.triggerDiveSweepingShockwave(dim, savedHitLoc, target?.isValid ? target : null, !!this.rageModeActive);
                } catch {}

                const pDx = aimX - hLoc.x, pDz = aimZ - hLoc.z;
                const ph = Math.hypot(pDx, pDz) || 1;
                this.cavalryPassDir = { x: pDx / ph, z: pDz / ph };
                this.cavalryPhase = "pass_through";
                this.cavalryPhaseStartTick = now;
                return;
            }

            if (!ok || phaseTicks >= 34) {
                this.cavalryTurnSpot = this.pickNextStarVertex(dim, hLoc, tLoc);
                this.cavalryPhase = "turn";
                this.cavalryPhaseStartTick = now;
            }
            return;
        }

        // =========================================================================
        // FASE 2: PASS_THROUGH — Melesat jauh melewati musuh (13.5m untuk Ravager / 10.5m mob lain -> jaga jarak aman!)
        // =========================================================================
        if (this.cavalryPhase === "pass_through") {
            this.lastActionLabel = "cavalry_pass(" + Math.round(d) + "m)";
            const dir = this.cavalryPassDir || { x: 1, z: 0 };
            const gx = hLoc.x + dir.x * 10;
            const gz = hLoc.z + dir.z * 10;
            const ok = this.steerWarhorseToward(dim, horse, gx, gz, 0.82);

            const passGoalDist = target.typeId === "minecraft:ravager" ? 13.5 : (target.typeId === "minecraft:creeper" ? 7.5 : 10.5);
            if (d >= passGoalDist || !ok || phaseTicks >= 26) {
                this.cavalryStarStep = ((this.cavalryStarStep || 0) + 1) % 5;
                // Pilih lagi musuh tepi luar terbaik sebelum menentukan sudut Bintang berikutnya!
                const betterT = this.pickNextCavalryTarget(dim, hLoc);
                if (betterT) { target = betterT; this.cavalryTarget = betterT; }
                this.cavalryTurnSpot = this.pickNextStarVertex(dim, hLoc, target.location);
                this.cavalryPhase = this.cavalryTurnSpot ? "turn" : "charge";
                this.cavalryPhaseStartTick = now;
            }
            return;
        }

        // =========================================================================
        // FASE 3: TURN — Pindah ke titik sudut Bintang teraman (~144°) lalu kunci ulang & terjang lagi!
        // =========================================================================
        if (this.cavalryPhase === "turn") {
            this.lastActionLabel = "cavalry_star_turn(#" + ((this.cavalryStarStep || 0) + 1) + ")";
            // Saat putar balik di jarak jauh (> 8.5m) -> bombardir Crossbow Roket Merah ke gerombolan dari atas kuda!
            if (d > 8.5 && target?.isValid) {
                this.tryCrowdFireworkCrossbow(dim, this.bot.location, target, d, true);
            }
            const spot = this.cavalryTurnSpot;
            if (!spot) {
                this.cavalryPhase = "charge";
                this.cavalryPhaseStartTick = now;
                return;
            }
            const dSpot = Math.hypot(spot.x - hLoc.x, spot.z - hLoc.z);
            const ok = this.steerWarhorseToward(dim, horse, spot.x, spot.z, 0.78);
            if (dSpot <= 2.8 || !ok || phaseTicks >= 28) {
                this.cavalryPhase = "charge";
                this.cavalryPhaseStartTick = now;
            }
        }
    },

    // Travel horse for flat Overworld trips and mounted player escort. Blocked in Nether, End, Safe Zones, water, and rain.
    startTravelHorseTo(dim, bLoc, destX, destZ, label = "travel", escortPlayer = null) {
        if (this.isSubsystemTripped?.("mount")) return false;
        if (!this.isOnline() || this.isAirCombatActive() || this.skyRiderGhastActive || this.skyRiderMaceDiveActive || this.destrGhastActive || this.destrFreefallMaceActive
            || this.ghastTravelActive || this.cavalryActive || this.travelHorseActive || this.rageMaceDiveActive) return false;
        if (dim?.id === "minecraft:the_nether" || dim?.id === "minecraft:the_end") return false;
        if (this.bot.isInWater || this.isWaterAtOrBelow(dim, bLoc) || this.isInLavaNow(dim, bLoc) || this.eatingFoodId) return false;
        if (this.isPosInSafeZoneOnly(bLoc, dim?.id) || this.isRainingOnBot(dim, bLoc)) return false;
        if (Main.currentTick < (this.travelHorseCooldownUntilTick || 0)) return false;
        const bx = Math.floor(bLoc.x), by = Math.floor(bLoc.y), bz = Math.floor(bLoc.z);
        if (!this.hasOpenSkyAbove(dim, bx, by + 1, bz, 8)) return false;

        // VERIFIKASI MEDAN TERBUKA DI DEPAN KUDA (anti spam spawn lalu nabrak pohon/bukit/jurang!)
        const hdx = destX - bLoc.x, hdz = destZ - bLoc.z;
        const hLen = Math.hypot(hdx, hdz) || 1;
        const ux = hdx / hLen, uz = hdz / hLen;
        let clearPath = false;
        const baseA = Math.atan2(uz, ux);
        for (const off of [0, 0.55, -0.55]) {
            const nx = Math.cos(baseA + off), nz = Math.sin(baseA + off);
            const p1 = this.isWalkableHorseSpot(dim, bLoc.x + nx * 2.5, bLoc.z + nz * 2.5, bLoc.y);
            const p2 = this.isWalkableHorseSpot(dim, bLoc.x + nx * 5.0, bLoc.z + nz * 5.0, bLoc.y);
            if (p1 !== null && p2 !== null && Math.abs(p1 - bLoc.y) <= 2 && Math.abs(p2 - p1) <= 2) {
                clearPath = true;
                break;
            }
        }
        if (!clearPath) return false;

        this.cleanupStrayWarhorses(dim);
        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}

        let horse = null;
        try { horse = dim.spawnEntity("minecraft:horse", { x: bLoc.x, y: bLoc.y + 0.1, z: bLoc.z }); } catch { return false; }
        if (!horse?.isValid) return false;
        try {
            const myWhTag = this.getEntityTag("warhorse");
            horse.addTag(WARHORSE_TAG);
            horse.addTag(myWhTag);
            horse.addTag(this.getOwnerTag());
            horse.nameTag = "§bKuda Perjalanan " + this.getBotName();
            try { horse.triggerEvent("minecraft:ageable_grow_up"); } catch {}
            try { horse.triggerEvent("minecraft:on_tame"); } catch {}
            try { horse.getComponent("minecraft:tameable")?.tame(this.bot); } catch {}
            let saddled = false;
            try {
                const eq = horse.getComponent("minecraft:equippable");
                if (eq) eq.setEquipment(EquipmentSlot.Body, new ItemStack("minecraft:diamond_horse_armor", 1));
            } catch {}
            try {
                const inv = horse.getComponent("minecraft:inventory")?.container;
                if (inv) {
                    inv.setItem(0, new ItemStack("minecraft:saddle", 1));
                    inv.setItem(1, new ItemStack("minecraft:diamond_horse_armor", 1));
                    saddled = true;
                }
            } catch {}
            if (!saddled) {
                try { dim.runCommand("replaceitem entity @e[tag=" + WARHORSE_TAG + ",c=1] slot.saddle 0 saddle"); } catch {}
                try { dim.runCommand("replaceitem entity @e[tag=" + WARHORSE_TAG + ",c=1] slot.armor.body 0 diamond_horse_armor"); } catch {}
            }
            try { horse.addEffect("speed", 6000, { amplifier: 2, showParticles: false }); } catch {}
            try { horse.addEffect("jump_boost", 6000, { amplifier: 1, showParticles: false }); } catch {}
            try { horse.addEffect("resistance", 6000, { amplifier: 1, showParticles: false }); } catch {}
            try { horse.addEffect("regeneration", 6000, { amplifier: 0, showParticles: false }); } catch {}
            const mounted = horse.getComponent("minecraft:rideable")?.addRider(this.bot);
            if (!mounted) { try { horse.remove(); } catch {} return false; }
        } catch {
            try { if (horse?.isValid) horse.remove(); } catch {}
            return false;
        }

        this.travelHorseActive = true;
        this.cavalryHorse = horse;
        this.travelHorseDest = { x: destX, z: destZ, label };
        this.travelHorseEscortPlayer = escortPlayer || null;
        this.travelHorseStuckTicks = 0;
        this.travelHorseLastPos = { x: horse.location.x, y: horse.location.y, z: horse.location.z };
        this.lastActionLabel = escortPlayer ? "horse_escort" : ("horse_travel:" + label);
        try { dim.playSound("mob.horse.angry", bLoc); } catch {}
        if (!escortPlayer && Main.currentTick - (this.lastTravelHorseAnnounceTick || 0) >= 240) {
            this.lastTravelHorseAnnounceTick = Main.currentTick;
            const d = Math.round(Math.hypot(destX - bLoc.x, destZ - bLoc.z));
            this.notify("§6[Kuda Travel] §5" + this.getBotName() + " §fmemanggil Kuda Cepat menuju §e" + label + " §7(~" + d + " blok)!");
        }
        return true;
    },

    stopTravelHorse(cooldownTicks = 60, reason = "done") {
        if (!this.travelHorseActive) return;
        const dim = this.bot?.dimension || overworld;
        this.travelHorseActive = false;
        this.travelHorseDest = null;
        this.travelHorseEscortPlayer = null;
        this.travelHorseCooldownUntilTick = Main.currentTick + cooldownTicks;
        if (!this.cavalryActive) {
            try {
                if (this.cavalryHorse?.isValid) {
                    const hl = this.cavalryHorse.location;
                    try { this.cavalryHorse.getComponent("minecraft:rideable")?.ejectRiders(); } catch {}
                    try { dim.spawnParticle("minecraft:campfire_smoke_particle", { x: hl.x, y: hl.y + 1, z: hl.z }); } catch {}
                    try { this.cavalryHorse.remove(); } catch {}
                }
            } catch {}
            this.cavalryHorse = null;
        }
        try { this.bot?.stopMoving(); } catch {}
    },

    // Promosikan Kuda Travel yang sedang ditunggangi menjadi Kuda Perang secara mulus (0 despawn!) saat player memukul mob atau ada ancaman!
    engageTargetFromTravelHorse(dim, target) {
        if (!this.travelHorseActive || !target?.isValid) return false;
        const horse = this.cavalryHorse;
        if (!horse?.isValid) {
            this.stopTravelHorse(30, "engage");
            return false;
        }
        const tLoc = target.location;
        const canMountedFight = !target.isInWater
            && !this.isPosInSafeZoneOnly(tLoc, dim?.id)
            && this.hasOpenSkyAbove(dim, Math.floor(tLoc.x), Math.floor(tLoc.y) + 1, Math.floor(tLoc.z), 6);
        if (canMountedFight) {
            this.travelHorseActive = false;
            this.travelHorseDest = null;
            this.travelHorseEscortPlayer = null;
            this.cavalryActive = true;
            this.cavalryTarget = target;
            this.cavalryPhase = "charge";
            this.cavalryPhaseStartTick = Main.currentTick;
            this.cavalryPasses = 0;
            this.cavalryHitThisPass = false;
            this.cavalryStuckTicks = 0;
            this.cavalryLastHorsePos = { x: horse.location.x, y: horse.location.y, z: horse.location.z };
            try { horse.nameTag = "§6Kuda Perang Ahmad"; } catch {}
            this.ensureTempSpearSlot();
            this.lastActionLabel = "cavalry_coop:" + target.typeId.replace("minecraft:", "");
            return true;
        }
        this.stopTravelHorse(30, "engage_foot");
        return false;
    },

    tickTravelHorse2Tick() {
        if (!this.travelHorseActive || !this.isOnline()) return;
        this.touchSubsystemHeartbeat?.("travelHorseActive", 2400);
        const dim = this.bot.dimension || overworld;
        const horse = this.cavalryHorse;
        if (!horse?.isValid) {
            this.stopTravelHorse(80, "missing");
            return;
        }
        let stillMounted = false;
        try {
            const riding = this.bot.getComponent("minecraft:riding");
            if (riding?.entityRidingOn?.id === horse.id) stillMounted = true;
        } catch {}
        if (!stillMounted) {
            this.stopTravelHorse(80, "dismounted");
            return;
        }
        const hLoc = horse.location;
        if (horse.isInWater || this.bot.isInWater || this.isInLavaNow(dim, hLoc) || this.isPosInSafeZoneOnly(hLoc, dim?.id)) {
            this.stopTravelHorse(70, "env");
            return;
        }
        // PRIORITAS CO-OP HIT SAAT BERKUDA: jika player memukul mob (guardPriorityThreat / assistTarget) <= 26m -> langsung serbu pakai Kuda Perang!
        if (this.combatStance !== "peace") {
            const coopT = (this.guardPriorityThreat?.isValid && Main.currentTick < (this.guardPriorityUntilTick || 0))
                ? this.guardPriorityThreat
                : (this.assistTarget?.isValid ? this.assistTarget : null);
            if (coopT && coopT.id !== this.bot.id && dist3(hLoc, coopT.location) <= 26) {
                this.engageTargetFromTravelHorse(dim, coopT);
                return;
            }
            const isTransitHome = !this.travelHorseEscortPlayer
                && (this.mode === "go_home" || this.mode === "milestone_return" || this.mode === "haul_return" || this.mode === "goto" || this.mode === "find_structure");
            const closeCrowd = this.countCloseCrowdHostiles(dim, hLoc, isTransitHome ? 6.5 : 9.5);
            const curHp = this.bot.getComponent("minecraft:health")?.currentValue ?? 20;
            const hasUrgentThreat = closeCrowd.list.some((m) => m?.typeId === "minecraft:creeper" || this.isDynamicBossEntity(m));
            // ANTI-SPAM KUDA TRAVEL: saat pulang ke Base & HP aman > 14, terobos mob pinggir jalan (hanya turun jika dikepung >= 3 atau ada Creeper/Boss!)
            const shouldEngage = isTransitHome
                ? (closeCrowd.count >= 3 || hasUrgentThreat || (closeCrowd.count >= 1 && curHp <= 14))
                : (closeCrowd.count >= 1);
            if (shouldEngage && closeCrowd.list[0]?.isValid) {
                this.travelHorseCooldownUntilTick = Math.max(this.travelHorseCooldownUntilTick || 0, Main.currentTick + 400);
                this.engageTargetFromTravelHorse(dim, closeCrowd.list[0]);
                return;
            }
        }
        if (this.travelHorseLastPos && dist3(hLoc, this.travelHorseLastPos) < 0.45) {
            this.travelHorseStuckTicks = (this.travelHorseStuckTicks || 0) + 2;
            if (this.travelHorseStuckTicks >= 24) {
                const stuckEscort = this.travelHorseEscortPlayer;
                const dStuck = stuckEscort?.isValid ? dist3(hLoc, stuckEscort.location) : 0;
                this.stopTravelHorse(stuckEscort ? 80 : 360, "stuck");
                // HANYA Hard TP saat benar-benar nyangkut & tertinggal jauh (> 52m)!
                if (stuckEscort?.isValid && dStuck > 52) {
                    this.teleportToPlayer(stuckEscort);
                }
                return;
            }
        } else {
            this.travelHorseStuckTicks = 0;
            this.travelHorseLastPos = { x: hLoc.x, y: hLoc.y, z: hLoc.z };
        }
        this.idleTicks = 0;

        if (this.travelHorseEscortPlayer) {
            const p = this.travelHorseEscortPlayer;
            if (!p?.isValid || (this.mode !== "follow" && this.mode !== "bodyguard") || p.isGliding) {
                this.stopTravelHorse(50, "escort_end");
                return;
            }
            const pLoc = p.location;
            const dP = dist3(hLoc, pLoc);
            // Biarkan kuda mengejar alami sampai 90 blok — HANYA Hard TP jika ketinggalan sangat jauh (> 90m)!
            if (dP > 90) {
                this.stopTravelHorse(40, "far_tp");
                this.teleportToPlayer(p);
                return;
            }
            const playerRiding = !!p.getComponent("minecraft:riding");
            if (dP <= 7.5 && !playerRiding) {
                this.stopTravelHorse(50, "escort_close");
                return;
            }
            let tx = pLoc.x, tz = pLoc.z;
            try {
                const vd = p.getViewDirection();
                if (vd) { tx = pLoc.x - vd.x * 3.8; tz = pLoc.z - vd.z * 3.8; }
            } catch {}
            this.lastActionLabel = "horse_escort(" + Math.round(dP) + "m)";
            if (dP > 4.2) {
                const gallopSpd = dP > 18 ? 1.05 : (playerRiding ? 0.96 : 0.88);
                if (!this.steerWarhorseToward(dim, horse, tx, tz, gallopSpd)) {
                    this.stopTravelHorse(80, "blocked");
                    if (dP > 55) this.teleportToPlayer(p);
                }
            }
            return;
        }

        const travelModes = new Set(["go_home", "goto", "haul_return", "haul_goback", "milestone_return", "find_structure", "guard_base", "recover_loot"]);
        const dest = this.travelHorseDest;
        if (!dest || !travelModes.has(this.mode)) {
            this.stopTravelHorse(40, "mode_end");
            return;
        }
        const horiz = Math.hypot(dest.x - hLoc.x, dest.z - hLoc.z);
        this.lastActionLabel = "horse_travel:" + dest.label + "(" + Math.round(horiz) + "m)";
        if (horiz <= 16) {
            this.stopTravelHorse(60, "arrived");
            return;
        }
        if (!this.steerWarhorseToward(dim, horse, dest.x, dest.z, 0.88)) {
            this.stopTravelHorse(360, "blocked");
        }
    },

    // MID-RANGE SPEAR DARAT (1x tusuk pembuka di 4.5-6.0m, cooldown 5 detik -> lalu langsung maju tebas Pedang + Shield!)
    tryMidRangeSpearAttack(dim, bLoc, target, d) {
        if (!this.isOnline() || this.elytraCombatEnabled || this.isAirCombatActive() || this.cavalryActive || this.rageModeActive) return false;
        if (this.bot.isInWater || this.eatingFoodId) return false;
        if (!target?.isValid || d < 4.5 || d > 6.0) return false;
        if (Math.abs(target.location.y - bLoc.y) > 2.4) return false;
        // Cooldown 5 detik per tusuk pembuka -> setelah menusuk 1x, langsung maju masuk Pedang + Shield!
        if (Main.currentTick - (this.lastMidSpearOpenerTick || 0) < 100) return false;

        this.ensureTempSpearSlot();
        this.setShieldBlocking(false);
        this.lastActionLabel = "spear_opener:" + target.typeId.replace("minecraft:", "") + "(" + d.toFixed(1) + "m)";
        try {
            const dx = target.location.x - bLoc.x, dz = target.location.z - bLoc.z;
            const yaw = Math.atan2(-dx, dz) * (180 / Math.PI);
            try { this.bot.setRotation({ x: 0, y: yaw }); } catch {}
            if (d <= 5.5 && Main.currentTick - this.lastCombatTick >= 12) {
                this.lastCombatTick = Main.currentTick;
                this.lastMidSpearOpenerTick = Main.currentTick;
                try { this.bot.attackEntity(target); } catch {}
                target.applyDamage(8, { cause: "entityAttack", damagingEntity: this.bot });
                const h = Math.hypot(dx, dz) || 1;
                try { target.applyKnockback({ x: (dx / h) * 0.45, z: (dz / h) * 0.45 }, 0.22); } catch {}
                try { dim.playSound("item.trident.hit", target.location); } catch {}
                try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: target.location.x, y: target.location.y + 1.0, z: target.location.z }); } catch {}
            } else if (d > 5.4 && Main.currentTick - this.lastCombatNavTick >= 12) {
                this.lastCombatNavTick = Main.currentTick;
                this.bot.navigateToEntity(target, 1.0);
            }
        } catch {}
        return true;
    }
};
