import { EquipmentSlot, GameMode, ItemStack, system, TicksPerSecond, world } from "@minecraft/server";
import * as gametest from "@minecraft/server-gametest";
import {
    BOT_NAME,
    HOSTILE_TYPES,
    NEUTRAL_UNPROVOKED,
    ANIMAL_TYPES,
    AQUATIC_TYPES,
    ENTITY_FILTER_MAP,
    ORE_TARGETS,
    ORE_TARGET_Y,
    LOG_TYPES,
    initDynamicBlockRegistry,
    dist3
} from "LLM/bot/BotConstants";
import { attachBotMixins } from "LLM/bot/BotMixins";
import { setLang, tr } from "LLM/bot/Lang";
import WarManager from "LLM/WarManager";

class BotInstance {
    constructor(cfg, llmBridge, fleetManager) {
        this.botId = String(cfg?.id || "bot_1");
        this.botName = String(cfg?.name || BOT_NAME);
        this.slotIndex = Number(cfg?.slotIndex || 0);
        this.teamId = Number(cfg?.team ?? WarManager.getBotTeam(this.botId) ?? 0);
        this.fleet = fleetManager;
        this.bridge = llmBridge;
        this.swimPulse = 0;
        this.initialized = true;
        this.skyRiderGhastActive = false;
        this.skyRiderMaceDiveActive = false;
        this.skyRiderGhast = null;
        this.coopWorkHint = null;
        this.coopDigStreak = 0;
        this.lastCoopDigTick = 0;
        this.lastCoopNotifyTick = 0;
        this.initFailsafeSystem();
        this.initSpatialMemory();
        this.initAllyDroneSystem();
        this.initPlayerCompanion();
        this.bot = null;
        this.mode = "free";
        this.targetPlayer = null;
        this.assistTarget = null;
        this.assistUntilTick = 0;
        this.afkLocation = null;
        this.planQueue = [];
        this.modeExpiresTick = 0;
        this.lastMovePos = null;
        this.idleTicks = 0;
        this.lastTickCheck = 0;
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.breakingStartTick = 0;
        this.failedBlocks = new Map();
        this.failedEntities = new Map();
        this.pillarBlocks = [];
        this.pillarDescending = false;
        this.lastPillarTick = 0;
        this.lastCraftTick = 0;
        this.lastPrereqAnnounceTick = 0;
        this.eatingUntilTick = 0;
        this.eatingFoodId = null;
        this.eatingBeforeCount = 0;
        this.lastArmorTick = 0;
        this.huntFilter = "all";
        this.roamAngle = Math.random() * Math.PI * 2;
        this.lastRoamTurnTick = 0;
        this.roamCheckTick = 0;
        this.roamCheckPos = null;
        this.navTargetKey = null;
        this.navStartTick = 0;
        this.navStartPos = null;
        this.pickupTargetId = null;
        this.pickupStartTick = 0;
        this.combatTargetId = null;
        this.combatStartTick = 0;
        this.combatStartDist = Infinity;
        this.huntTargetId = null;
        this.huntStartTick = 0;
        this.huntStartDist = Infinity;
        this.noBlockTicks = 0;
        this.lastCombatTick = 0;
        this.lastCombatNavTick = 0;
        this.lastEatTick = 0;
        this.lastWorkNavTick = 0;
        this.lastRoamNavTick = 0;
        this.lastPickupNavTick = 0;
        this.lastFollowNavTick = 0;
        this.lastHuntNavTick = 0;
        this.inWaterTicks = 0;
        this.submergedTicks = 0;
        this.waterStuckTicks = 0;
        this.divingForPrey = false;
        this.divePreyEntity = null;
        this.waterCheckPos = null;
        this.waterEscapeTarget = null;
        this.waterTargetTick = 0;
        this.lastWaterEscapeNavTick = 0;
        this.climbingWaterfallTarget = null;
        this.swimCruiseTarget = null;
        this.swimCruiseUntilTick = 0;
        this.lastWaterPlugTick = 0;
        this.footholdBreakLoc = null;
        this.warnedSwimPush = false;
        this.pathHistory = [];
        this.lastPathLogTick = 0;
        this.trapStuckPos = null;
        this.trapStuckTicks = 0;
        this.areaAnchorPos = null;
        this.areaStuckTicks = 0;
        this.boxedTicks = 0;
        this.escapePillarCount = 0;
        this.escapeBreakingLoc = null;
        this.escapeBreakingTypeId = null;
        this.escapeBreakingStartTick = 0;
        this.escapeDir = null;
        this.pendingReplantSpots = [];
        this.lastReplantTick = 0;
        this.lastTorchTick = 0;
        this.lastOffhandTick = 0;
        this.offhandPreference = "auto";
        this.buildQueue = [];
        this.buildName = "";
        this.buildNavTick = 0;
        this.buildStuckTicks = 0;
        this.structureTargetKey = "village";
        this.foundStructureLoc = null;
        this.lastStructureScanTick = 0;
        this.scoutAnchor = null;
        this.scoutHeading = 0;
        this.scoutLegDist = 160;
        this.scoutLastReportTick = 0;
        this.travelStuckPos = null;
        this.travelStuckTicks = 0;
        this.travelProgressDist = Infinity;
        this.travelProgressTicks = 0;
        this.travelProgressTargetKey = "";
        this.gotoTarget = null;
        this.lastGotoReportTick = 0;
        this.storeChestFilter = "all";
        this.storeChestTarget = null;
        this.lastChestNavTick = 0;
        this.lastBagCheckTick = 0;
        this.lastDeathLoc = null;
        this.deathStreak = 0;
        this.lastDeathTick = 0;
        this.recoverClearTicks = 0;
        this.lastRecoverReportTick = 0;
        this.recentEvents = [];
        this.lastWatchdogTick = 0;
        this.lastWatchdogUrgentTick = 0;
        this.urgentThinkCallback = null;
        this.homeLocation = null;
        this.lastFleeNavTick = 0;
        this.playerCommandActive = false;
        this.playerCommandOwner = "";
        this.lastGappleCheckTick = 0;
        this.clearingThreatsActive = false;
        this.lastThreatAnnounceTick = 0;
        this.lastConduciveAnnounceTick = 0;
        this.mineHeading = Math.floor(Math.random() * 4);
        this.mineBranchSteps = 0;
        this.deepMiningActive = false;
        this.lastDeepMineAnnounceTick = 0;
        this.surfaceShaftAnchor = null;
        this.ascentHeading = -1;
        this.ascentLastPosKey = "";
        this.ascentStuckCount = 0;
        this.mineStepLastPosKey = "";
        this.mineStepStuckCount = 0;
        this.savedWorkAnchor = null;
        this.returnWorkTicks = 0;
        this.lastReturnWorkNavTick = 0;
        this.lastReturnAnnounceTick = 0;
        this.preMinePrepTicks = 0;
        this.lastPreMineAnnounceTick = 0;
        this.fetchChestFilter = "all";
        this.fetchChestTarget = null;
        this.smeltTargetPos = null;
        this.lastSmeltNavTick = 0;
        this.guardPostLoc = null;
        this.guardPatrolAngle = 0;
        this.lastGuardNavTick = 0;
        this.lastBreedTickBySpecies = new Map();
        this.lastFarmNavTick = 0;
        this.safeZones = [];
        this.pendingZonePos1 = new Map();
        this.learnedHostileTypes = new Set();
        this.familyHostileCache = new Map();
        this.familyUndeadCache = new Map();
        this.noBreakMode = false;
        this.creeperZoneShield = true;
        this.creeperAutoRepair = true;
        this.magicHealQueue = [];
        this.haulConfig = null;
        this.haulReturnTicks = 0;
        this.milestoneLoop = null;
        this.storeChestZone = null;
        this.lastProgressCheckTick = 0;
        this.lastDoorOpenTick = 0;
        this.doorWaypoint = null;
        this.doorNavTick = 0;
        this.stepUpExitSpot = null;
        this.stepUpExitTick = 0;
        this.dryMineTarget = null;
        this.antiLoopAnchor = null;
        this.antiLoopTicks = 0;
        this.antiLoopSoftDone = false;
        this.antiLoopLastTpTick = -1200;
        this.antiLoopLastInvHash = "";
        this.invRestoredAfterBoot = true;
        this.bootRestorePending = false;
        this.rangedDrawing = false;
        this.rangedTarget = null;
        this.rangedDrawStartTick = 0;
        this.rangedCrossbowFireTick = 0;
        this.rangedStrafeDir = 1;
        this.rangedLastStrafeTick = 0;
        this.rangedCooldownUntilTick = 0;
        this.shieldBlockingActive = false;
        this.creeperCloseSinceTick = 0;
        this.lastHurtByWardenTick = 0;
        this.lastHurtByRavagerTick = 0;
        this.lastHurtByRangedTick = 0;
        this.lastRavagerParryTick = 0;
        this.ravagerCounterUntilTick = 0;
        this.ravagerRetreatUntilTick = 0;
        this.lastWardenWarnTick = 0;
        this.elytraCombatEnabled = false;
        this.wardenEmergencyFlight = true;
        this.aquaticCombatEnabled = true;
        this.aquaticCombatActive = false;
        this.aquaticTarget = null;
        this.aquaticOrbitAngle = 0;
        this.aquaticOrbitDir = 1;
        this.aquaticChargingTrident = false;
        this.aquaticChargeStartTick = 0;
        this.aquaticTridentMode = null;
        this.lastWetCombatTick = 0;
        this.riptideDashUntilTick = 0;
        this.currentWeather = "Clear";
        this.lastTridentThrowTick = 0;
        this.savedItemBeforeAquaticTrident = null;
        this.lastAquaticProjTick = 0;
        this.lastAquaticAnnounceTick = 0;
        this.elytraActive = false;
        this.elytraWardenMode = false;
        this.elytraDestructiveMode = false;
        this.ghastTravelActive = false;
        this.travelGhast = null;
        this.ghastTravelPhase = null;
        this.ghastTravelPhaseStartTick = 0;
        this.ghastTravelDest = null;
        this.ghastEscortPlayer = null;
        this.ghastBoardingPlayer = null;
        this.ghastHasHumanPassenger = false;
        this.ghastTrackedHumans = null;
        this.ghastKinVel = null;
        this.ghastLastYaw = null;
        this.ghastCooldownUntilTick = 0;
        this.goHomeCoopPlayer = null;
        this.destrGhastActive = false;
        this.destrGhast = null;
        this.destrGhastPhase = null;
        this.destrTarget = null;
        this.destrTrackedHumans = null;
        this.destrFreefallMaceActive = false;
        this.destrGhastCooldownUntilTick = 0;
        this.destructiveModeEnabled = false;
        this.safePlayerMode = true;
        this.verboseChatEnabled = false;
        this.destructiveCommanderName = "";
        this.rescuePlayerName = "";
        this.terminatorTargetPlayerName = "";
        this.terminatorDuelMode = false;
        this.elytraWasSummoned = false;
        this.savedChestplateBeforeElytra = null;
        this.lastWardenArrowTick = 0;
        this.elytraPhase = null;
        this.elytraPhaseStartTick = 0;
        this.elytraTarget = null;
        this.elytraOrbitAngle = 0;
        this.elytraSwoopCount = 0;
        this.elytraCooldownUntilTick = 0;
        this.lastElytraAnnounceTick = 0;
        this.cavalryActive = false;
        this.cavalryHorse = null;
        this.cavalryTarget = null;
        this.cavalryPhase = null;
        this.cavalryPhaseStartTick = 0;
        this.cavalryCooldownUntilTick = 0;
        this.lastCavalryAnnounceTick = 0;
        this.savedItemBeforeSpear = null;
        this.adaptiveCombatEnabled = true;
        this.combatStance = "steady";
        this.rageModeActive = false;
        this.rageModeUntilTick = 0;
        this.savedArmorBeforeRage = null;
        this.savedOffhandBeforeRage = null;
        this.savedItemBeforeRageSword = null;
        this.windChargeCount = 0;
        this.windChargeWindowStartTick = 0;
        this.lastWindChargeTick = 0;
        initDynamicBlockRegistry();
        this.waterfallTryTicks = 0;
        this.waterfallCooldownUntilTick = 0;
        this.chestStuckTicks = 0;
        this.chestLastDist = Infinity;
        this.pitAnchorPos = null;
        this.pitStuckTicks = 0;
        this.lastActionLabel = "init";

        // Muat koordinat Base permanen, Zona Aman Rumah, mode Anti-Hancur, & Proteksi Creeper jika pernah di-set
        try {
            const hRaw = world.getDynamicProperty(this.getHomeKey());
            if (typeof hRaw === "string" && hRaw) {
                const h = JSON.parse(hRaw);
                if (h && typeof h.x === "number") this.homeLocation = h;
            }
            const savedStance = world.getDynamicProperty(this.getStanceKey());
            if (savedStance === "peace" || savedStance === "steady" || savedStance === "agresif" || savedStance === "nightmare") {
                this.combatStance = savedStance;
            }
            const zRaw = world.getDynamicProperty("ahmad_safe_zones");
            if (typeof zRaw === "string" && zRaw) {
                const arr = JSON.parse(zRaw);
                if (Array.isArray(arr)) this.safeZones = arr.filter((z) => z && typeof z.minX === "number");
            }
            const lhRaw = world.getDynamicProperty("aaip_learned_hostiles");
            if (typeof lhRaw === "string" && lhRaw) {
                const lh = JSON.parse(lhRaw);
                if (Array.isArray(lh)) {
                    for (const tid of lh) {
                        if (typeof tid === "string" && tid.includes(":")) this.learnedHostileTypes.add(tid);
                    }
                }
            }
            this.noBreakMode = world.getDynamicProperty("ahmad_no_break") === true;
            this.elytraCombatEnabled = world.getDynamicProperty("ahmad_elytra_combat") === true;
            // Strictly bind destructiveModeEnabled to combatStance === "nightmare" so duels/purges never leak Nightmare mode!
            this.destructiveModeEnabled = (this.combatStance === "nightmare");
            try { world.setDynamicProperty("ahmad_destructive_mode", this.destructiveModeEnabled); } catch {}
            const spProp = world.getDynamicProperty("ahmad_safe_player");
            if (typeof spProp === "boolean") this.safePlayerMode = spProp;
            const vcProp = world.getDynamicProperty("ahmad_verbose_chat");
            if (typeof vcProp === "boolean") this.verboseChatEnabled = vcProp;
            const adProp = world.getDynamicProperty("ahmad_adaptive_combat");
            if (typeof adProp === "boolean") this.adaptiveCombatEnabled = adProp;
            const wfProp = world.getDynamicProperty("ahmad_warden_flight");
            if (typeof wfProp === "boolean") this.wardenEmergencyFlight = wfProp;
            const aqProp = world.getDynamicProperty("ahmad_aquatic_combat");
            if (typeof aqProp === "boolean") this.aquaticCombatEnabled = aqProp;
            const cs = world.getDynamicProperty("ahmad_creeper_shield");
            if (typeof cs === "boolean") this.creeperZoneShield = cs;
            const cr = world.getDynamicProperty("ahmad_creeper_repair");
            if (typeof cr === "boolean") this.creeperAutoRepair = cr;
            const mlRaw = world.getDynamicProperty("ahmad_milestone_loop");
            if (typeof mlRaw === "string" && mlRaw) {
                const ml = JSON.parse(mlRaw);
                if (ml && ml.active) {
                    this.milestoneLoop = ml;
                    this.milestoneLoop.phase = "work";
                    this.milestoneLoop.taskStartTick = 0;
                    this.milestoneLoop.lastBasePrepTick = 0;
                    this.milestoneLoop.lastFoodAttemptTick = 0;
                }
            }
        } catch {}

        if (cfg?.stance && (cfg.stance === "peace" || cfg.stance === "steady" || cfg.stance === "agresif" || cfg.stance === "nightmare")) {
            this.combatStance = cfg.stance;
            this.destructiveModeEnabled = (this.combatStance === "nightmare");
        }
        this.teamId = WarManager.getBotTeam(this.botId);
    }

    getOwnerTag() {
        return "aaip_owner_" + (this.botId || "bot_1");
    }

    getEntityTag(kind) {
        return String(kind || "ent") + "_" + (this.botId || "bot_1");
    }

    getInvSaveKey(backup = false) {
        if (!this.botId || this.botId === "bot_1") return backup ? "ahmad_inv_backup" : "ahmad_inv_save";
        return "aaip_inv_" + (backup ? "bk_" : "") + this.botId;
    }

    getAutosaveKey() {
        if (!this.botId || this.botId === "bot_1") return "ahmad_autosave";
        return "aaip_autosave_" + this.botId;
    }

    getHomeKey() {
        if (!this.botId || this.botId === "bot_1") return "ahmad_home";
        return "aaip_home_" + this.botId;
    }

    getStanceKey() {
        if (!this.botId || this.botId === "bot_1") return "aaip_combat_stance";
        return "aaip_stance_" + this.botId;
    }

    isEnemyEntity(entity) {
        if (!this.isOnline() || !entity?.isValid) return false;
        return WarManager.areEnemies(this.bot, entity);
    }

    isFriendlyEntity(entity) {
        if (!this.isOnline() || !entity?.isValid) return false;
        return WarManager.areAllies(this.bot, entity);
    }

    ensureWarCombatKit() {
        if (!this.isOnline()) return;
        try {
            const c = this.bot.getComponent("minecraft:inventory")?.container;
            const eq = this.bot.getComponent("minecraft:equippable");
            if (!c) return;
            const hasSword = this.countItems((id) => id.includes("_sword") || id === "minecraft:mace") > 0;
            if (!hasSword) c.addItem(new ItemStack("minecraft:diamond_sword", 1));
            if (this.countItems((id) => id === "minecraft:bow" || id === "minecraft:crossbow") === 0) {
                c.addItem(new ItemStack("minecraft:bow", 1));
                c.addItem(new ItemStack("minecraft:arrow", 32));
            }
            if (this.countItems((id) => id === "minecraft:golden_apple" || id === "minecraft:enchanted_golden_apple") < 4) {
                c.addItem(new ItemStack("minecraft:golden_apple", 8));
            }
            if (this.countItems((id) => id === "minecraft:ender_pearl") < 2) {
                c.addItem(new ItemStack("minecraft:ender_pearl", 4));
            }
            if (eq) {
                if (!eq.getEquipment(EquipmentSlot.Head)) eq.setEquipment(EquipmentSlot.Head, new ItemStack("minecraft:iron_helmet", 1));
                if (!eq.getEquipment(EquipmentSlot.Chest)) eq.setEquipment(EquipmentSlot.Chest, new ItemStack("minecraft:iron_chestplate", 1));
                if (!eq.getEquipment(EquipmentSlot.Legs)) eq.setEquipment(EquipmentSlot.Legs, new ItemStack("minecraft:iron_leggings", 1));
                if (!eq.getEquipment(EquipmentSlot.Feet)) eq.setEquipment(EquipmentSlot.Feet, new ItemStack("minecraft:iron_boots", 1));
                if (!eq.getEquipment(EquipmentSlot.Offhand)) eq.setEquipment(EquipmentSlot.Offhand, new ItemStack("minecraft:shield", 1));
            }
        } catch {}
    }

    // HIGH-INTENSITY 10Hz PVP ENGINE KHUSUS TEAM WAR & BOT DUEL 1v1!
    tickHighIntensityWarPvP2Tick(dim, bLoc) {
        if (!this.isOnline() || !WarManager.isBotInActiveWarOrDuel(this.botId)) return false;
        if (this.isAirCombatActive() || this.ghastTravelActive || this.cavalryActive || this.aquaticCombatActive || this.eatingFoodId) return false;

        const rival = WarManager.findNearestWarEnemyForBot(this, 110);
        if (!rival?.isValid) return false;
        const rLoc = rival.location;
        const dx = rLoc.x - bLoc.x;
        const dy = rLoc.y - bLoc.y;
        const dz = rLoc.z - bLoc.z;
        const d = Math.hypot(dx, dy, dz);
        const horiz = Math.hypot(dx, dz) || 1;
        this.lastActionLabel = "WAR:" + (rival.name || "rival").slice(0, 12) + "(" + Math.round(d) + "m)";

        try { this.bot.lookAtEntity(rival); } catch {}

        // 1. Segera lepas Mothership Ally Drones di mode Agresif/Nightmare!
        if ((this.combatStance === "agresif" || this.combatStance === "nightmare")
            && Main.currentTick % 16 === 0 && typeof this.trySummonAllyDrones === "function") {
            this.trySummonAllyDrones(dim, bLoc, rival, this.combatStance === "nightmare" ? "nightmare" : "agresif");
        }

        // 2. Aktifkan Mode Rage cepat saat duel jarak dekat (< 14m) di Agresif/Nightmare!
        if (!this.rageModeActive && d <= 14 && (this.combatStance === "agresif" || this.combatStance === "nightmare")
            && this.adaptiveCombatEnabled && Main.currentTick - (this.lastWarRageCheckTick || 0) >= 60) {
            this.lastWarRageCheckTick = Main.currentTick;
            const hpNow = this.bot.getComponent("minecraft:health")?.currentValue ?? 20;
            if (hpNow <= 17 || this.combatStance === "nightmare") {
                this.startRageMode(dim, bLoc, "War PvP vs " + (rival.name || "Rival"));
            }
        }

        // 3. Ender Pearl Gap-Close saat rival kabur 11–26m!
        if (d >= 11.0 && d <= 26.0 && Main.currentTick - (this.lastWarPearlTick || 0) >= 140
            && this.countItems((id) => id === "minecraft:ender_pearl") > 0) {
            const spot = { x: rLoc.x - (dx / horiz) * 2.2, y: rLoc.y + 0.2, z: rLoc.z - (dz / horiz) * 2.2 };
            if (this.safeTeleport(dim, spot, { airborneCushion: true })) {
                this.consumeItems((id) => id === "minecraft:ender_pearl", 1);
                this.lastWarPearlTick = Main.currentTick;
                try { dim.playSound("mob.endermen.portal", spot); } catch {}
                try { dim.spawnParticle("minecraft:mob_portal", spot); } catch {}
                return true;
            }
        }

        // 4. Wind Charge Burst Knock-Up + Smash tiap 5 detik di jarak 3.2–7.5m!
        if (d >= 3.2 && d <= 7.5 && Main.currentTick - (this.lastWarWindTick || 0) >= 100) {
            this.lastWarWindTick = Main.currentTick;
            try {
                rival.applyKnockback({ x: (dx / horiz) * 0.45, z: (dz / horiz) * 0.45 }, 0.56);
                rival.applyDamage(2.5, { cause: "projectile", damagingEntity: this.bot });
                try { dim.playSound("breeze_wind_charge.burst", rLoc); } catch {}
                try { dim.spawnParticle("minecraft:wind_explosion_emitter", rLoc); } catch {}
            } catch {}
        }

        // 5. PvP Sprint-Strafe Chase & Fast 7-Tick Combo Strike!
        this.selectBestItem(["mace", "netherite_sword", "diamond_sword", "iron_sword", "stone_sword", "netherite_axe", "diamond_axe"]);
        if (d <= 3.85) {
            // Lateral strafe memutar musuh agar duel terasa hidup seperti player PvP asli!
            const strafeDir = ((Math.floor(Main.currentTick / 24) % 2) === 0) ? 1 : -1;
            const perpX = (-dz / horiz) * strafeDir * 1.4;
            const perpZ = (dx / horiz) * strafeDir * 1.4;
            try {
                this.bot.moveToLocation({ x: rLoc.x + perpX, y: rLoc.y, z: rLoc.z + perpZ }, { speed: 1.0 });
            } catch {}

            if (Main.currentTick - (this.lastCombatTick || 0) >= 7) {
                this.lastCombatTick = Main.currentTick;
                this.warMeleeHits = (this.warMeleeHits || 0) + 1;
                const doJumpCrit = this.bot.isOnGround && (this.warMeleeHits % 2 === 0);
                if (doJumpCrit) {
                    try { this.bot.jump(); } catch {}
                }
                try {
                    this.bot.attackEntity(rival);
                    if (doJumpCrit) {
                        rival.applyDamage(3.5, { cause: "entityAttack", damagingEntity: this.bot });
                        try { dim.spawnParticle("minecraft:critical_hit_emitter", { x: rLoc.x, y: rLoc.y + 1.1, z: rLoc.z }); } catch {}
                    }
                    // W-Tap sprint reset knockback
                    rival.applyKnockback({ x: (dx / horiz) * 0.48, z: (dz / horiz) * 0.48 }, 0.22);
                } catch {}
            }
            return true;
        }

        // Jarak 3.85–18m: Sprint kejar agresif (10Hz!) + lompat saat naik kontur
        if (d <= 18.0) {
            try {
                this.bot.moveToLocation(rLoc, { speed: 1.0 });
                if (dy > 0.45 && this.bot.isOnGround) this.bot.jump();
            } catch {}
            return true;
        }
        return false;
    }

    tickFast20Hz() {
        try {
                if (!this.isOnline()) return;
                if (this.destrGhastActive || this.destrFreefallMaceActive) {
                    this.tickDestructiveGhast1Tick();
                } else if (this.skyRiderGhastActive || this.skyRiderMaceDiveActive) {
                    this.tickSkyRiderCombat1Tick();
                } else if (this.elytraActive) {
                    this.tickElytraCombat1Tick();
                } else if (this.ghastTravelActive) {
                    this.tickGhastTravel1Tick();
                } else if (this.aquaticCombatActive && this.aquaticChargingTrident) {
                    this.tickAquaticTridentAim1Tick();
                } else if (this.rageWindVaultVolleyActive || this.rangedDrawing || this.rangedCrossbowFireTick > 0 || (this.rangedTarget?.isValid && Main.currentTick <= (this.rangedAutoRedrawUntilTick || 0))) {
                    this.tickRangedAim2Tick();
                }

        } catch {}
    }

    tickMedium2Hz() {
        try {
                if (!this.isOnline()) return;
                if (this.aquaticCombatActive) {
                    if (this.shieldBlockingActive) this.setShieldBlocking(false);
                    this.tickAquaticCombat2Tick();
                    return;
                }
                if (this.cavalryActive) {
                    if (this.shieldBlockingActive) this.setShieldBlocking(false);
                    this.tickCavalryCombat2Tick();
                    return;
                }
                if (this.travelHorseActive) {
                    if (this.shieldBlockingActive) this.setShieldBlocking(false);
                    this.tickTravelHorse2Tick();
                    return;
                }
                if (this.tickHighIntensityWarPvP2Tick(this.bot.dimension || overworld, this.bot.location)) {
                    return;
                }
                if (this.bot.isInWater) {
                    if (this.shieldBlockingActive) this.setShieldBlocking(false);
                    this.swimPulse = (this.swimPulse || 0) + 1;
                    const l = this.bot.location;
                    if (this.divingForPrey && this.divePreyEntity?.isValid && this.submergedTicks < 160) {
                        // Menyelam 3D aktif mengejar ikan/cumi/glow_squid sampai dalam (tanpa terdorong jump ke permukaan!)
                        try { this.bot.swim(); } catch {}
                        if ((this.swimPulse || 0) % 2 === 0) {
                            const pLoc = this.divePreyEntity.location;
                            const dx = pLoc.x - l.x;
                            const dy = (pLoc.y + 0.3) - (l.y + 0.5);
                            const dz = pLoc.z - l.z;
                            const d3 = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
                            if (d3 > 1.8) {
                                const vx = (dx / d3) * 0.28;
                                const vz = (dz / d3) * 0.28;
                                const vy = Math.max(-0.28, Math.min(0.24, (dy / d3) * 0.30));
                                this.bot.lookAtEntity(this.divePreyEntity);
                                this.pushSwim(vx, vy, vz);
                            }
                        }
                    } else if (this.climbingWaterfallTarget) {
                        this.bot.jump();
                        if ((this.swimPulse || 0) % 2 === 0) {
                            const wf = this.climbingWaterfallTarget;
                            const dx = wf.x - l.x;
                            const dz = wf.z - l.z;
                            const d = Math.hypot(dx, dz) || 1;
                            const pullH = d > 0.25 ? Math.min(0.22, d * 0.25) : 0;
                            this.pushSwim((dx / d) * pullH, 0.36, (dz / d) * pullH);
                        }
                    } else if (this.waterEscapeTarget) {
                        this.bot.jump();
                        if ((this.swimPulse || 0) % 2 === 0) {
                            const sh = this.waterEscapeTarget;
                            const dx = sh.x - l.x;
                            const dz = sh.z - l.z;
                            const horiz = Math.hypot(dx, dz) || 1;
                            if (horiz > 0.4) {
                                const ux = dx / horiz;
                                const uz = dz / horiz;
                                const dy = sh.y - l.y;
                                const pushH = horiz <= 2.2 ? 0.30 : 0.24;
                                const pushY = (dy > 0.15 || this.submergedTicks > 0) ? 0.28 : 0.14;
                                this.bot.moveToLocation(sh, { speed: 1.0 });
                                this.pushSwim(ux * pushH, pushY, uz * pushH);
                            }
                        }
                    } else if (this.swimCruiseTarget && Main.currentTick < this.swimCruiseUntilTick && !this.divingForPrey) {
                        this.bot.jump();
                        if ((this.swimPulse || 0) % 3 === 0) {
                            const cr = this.swimCruiseTarget;
                            const dx = cr.x - l.x;
                            const dz = cr.z - l.z;
                            const horiz = Math.hypot(dx, dz) || 1;
                            if (horiz > 1.0) {
                                const ux = dx / horiz;
                                const uz = dz / horiz;
                                this.pushSwim(ux * 0.24, 0.16, uz * 0.24);
                            }
                        }
                    } else if (!this.divingForPrey || this.submergedTicks >= 160) {
                        this.bot.jump();
                    }
                } else {
                    if (this.bot.isSwimming) {
                        // Anti "duyung darat": begitu naik ke daratan kering, langsung matikan pose berenang!
                        try { this.bot.stopSwimming(); } catch {}
                    }
                    // ANTISIPASI JURANG & LUBANG 4 LAPIS (tiap 2 tick, otomatis skip saat mining/pillar/Elytra!)
                    this.tickCliffAndPitGuard(this.bot.dimension || overworld, this.bot.location);
                }

        } catch {}
    }

    handleProjectileHitBlock(ev) {
        try {
                const proj = ev.projectile;
                if (!proj?.isValid || !proj.hasTag("ahmad_magic_proj")) return;
                if (proj.hasTag("ahmad_destr_heavy") && !proj.hasTag("ahmad_aoe_done")) {
                    proj.addTag("ahmad_aoe_done");
                    const hitPos = ev.location || proj.location;
                    this.triggerDestructiveHeavyBlast(proj.dimension, hitPos);
                    proj.remove();
                    return;
                }
                if (proj.hasTag("ahmad_destr_arrow") && !proj.hasTag("ahmad_aoe_done")) {
                    proj.addTag("ahmad_aoe_done");
                    const hitPos = ev.location || proj.location;
                    this.triggerDestructiveArrowBlast(proj.dimension, hitPos);
                    proj.remove();
                    return;
                }
                if (proj.hasTag("ahmad_firework_aoe") && !proj.hasTag("ahmad_aoe_done")) {
                    proj.addTag("ahmad_aoe_done");
                    const hitPos = ev.location || proj.location;
                    this.triggerFireworkAoE(proj.dimension, hitPos, proj.hasTag("ahmad_firework_boss"));
                }
                proj.remove();

        } catch {}
    }

    handleProjectileHitEntity(ev) {
        try {
                const proj = ev.projectile;
                if (!proj?.isValid) return;
                const hit = ev.getEntityHit()?.entity;

                // CHANNELING PETIR (Rain & Thunder!): setiap Trident Loyalty Ahmad mengenai musuh saat hujan/badai -> sambar Petir!
                if (hit?.isValid && this.adaptiveCombatEnabled
                    && (proj.typeId === "minecraft:thrown_trident" || proj.hasTag("ahmad_aquatic_proj"))
                    && (ev.source?.id === this.bot?.id || this.aquaticCombatActive)
                    && hit.id !== this.bot?.id && hit.typeId !== "minecraft:player") {
                    if (this.isRainingOnBot(hit.dimension, hit.location)) {
                        this.triggerChannelingLightningStrike(hit.dimension, hit.location, hit);
                    }
                }

                if (!proj.hasTag("ahmad_magic_proj")) return;
                if (proj.hasTag("ahmad_destr_heavy") && !proj.hasTag("ahmad_aoe_done")) {
                    proj.addTag("ahmad_aoe_done");
                    const hitPos = hit?.isValid ? hit.location : (ev.location || proj.location);
                    this.triggerDestructiveHeavyBlast(proj.dimension, hitPos);
                    proj.remove();
                    return;
                }
                if (proj.hasTag("ahmad_destr_arrow") && !proj.hasTag("ahmad_aoe_done")) {
                    proj.addTag("ahmad_aoe_done");
                    const hitPos = hit?.isValid ? hit.location : (ev.location || proj.location);
                    this.triggerDestructiveArrowBlast(proj.dimension, hitPos);
                    proj.remove();
                    return;
                }
                if (proj.hasTag("ahmad_firework_aoe") && !proj.hasTag("ahmad_aoe_done")) {
                    proj.addTag("ahmad_aoe_done");
                    const hitPos = hit?.isValid ? hit.location : (ev.location || proj.location);
                    this.triggerFireworkAoE(proj.dimension, hitPos, proj.hasTag("ahmad_firework_boss"));
                    proj.remove();
                    return;
                }
                if (hit?.isValid) {
                    if (hit.typeId === "minecraft:warden" || hit.typeId === "minecraft:wither") {
                        try { hit.applyDamage(5, { cause: "magic", damagingEntity: this.bot || undefined }); } catch {}
                        try { hit.dimension.playSound("item.trident.hit", hit.location); } catch {}
                    } else if (proj.hasTag("ahmad_aquatic_proj") && hit.id !== this.bot?.id && hit.typeId !== "minecraft:player") {
                        try { hit.applyDamage(4, { cause: "magic", damagingEntity: this.bot || undefined }); } catch {}
                        try { hit.dimension.playSound("item.trident.hit", hit.location); } catch {}
                    }
                }
                proj.remove();

        } catch {}
    }

    handleEntityHurt(ev) {
        try {
                if (!this.bot?.isValid) return;
                const dimNow = this.bot.dimension || overworld;

                const guardOwner = this.getProtectedGuardOwner(dimNow);
                // CO-OP COMBAT COMPANION (Follow & Bodyguard): begitu player yang diikuti/dikawal MENYERANG suatu mob -> Ahmad langsung ikut fokus menghabisi mob itu!
                const companionOwner = guardOwner || ((this.mode === "follow" && this.targetPlayer?.isValid) ? this.targetPlayer : null);
                const hitter = ev.damageSource?.damagingEntity;
                const victim = ev.hurtEntity;
                if (companionOwner && this.combatStance !== "peace"
                    && hitter?.isValid && hitter.id === companionOwner.id
                    && victim?.isValid && victim.id !== this.bot.id && victim.id !== companionOwner.id
                    && victim.typeId !== "minecraft:player") {
                    this.guardPriorityThreat = victim;
                    this.guardPriorityUntilTick = Main.currentTick + 260;
                    this.failedEntities.delete(victim.id);
                    this.setAssistTarget(victim);
                    // Jika Ahmad sedang berkuda Travel Horse & target dalam jangkauan (<= 26m) -> LANGSUNG ubah kuda yang sama jadi Kuda Perang & serbu target yang dipukul player!
                    if (this.travelHorseActive && dist3(this.bot.location, victim.location) <= 26) {
                        this.engageTargetFromTravelHorse(dimNow, victim);
                    }
                    // Focus-Fire Squad Ping: ikut kunci dengan Mothership Ally Drones!
                    this.onHumanPlayerHitTarget(hitter, victim);
                    return;
                }

                // FOCUS-FIRE SQUAD PING UMUM: saat player teman memukul mob di dekat Ahmad -> ikut kunci target!
                if (hitter?.typeId === "minecraft:player" && hitter.id !== this.bot.id && victim?.isValid && victim.id !== this.bot.id) {
                    this.onHumanPlayerHitTarget(hitter, victim);
                }

                // SKY COUNTERMEASURE: jika Dreadnought Ghast atau Ahmad di atasnya terkena damage -> manuver geser tajam + Wind Charge Flare!
                if (this.destrGhastActive && victim?.isValid && (victim.id === this.destrGhast?.id || victim.id === this.bot.id)) {
                    this.triggerDestrSkyCountermeasure(dimNow, victim.location);
                }

                // PRIORITAS #1 BODYGUARD & NIGHTMARE RETALIATION: jika player yang dilindungi terkena pukulan mob/player -> LANGSUNG balas kunci!
                const protectedName = guardOwner?.name || this.destructiveCommanderName || this.rescuePlayerName || "";
                const hurtIsProtectedPlayer = ev.hurtEntity?.typeId === "minecraft:player"
                    && protectedName && ev.hurtEntity.name === protectedName;

                if (hurtIsProtectedPlayer) {
                    const hitBy = ev.damageSource?.damagingEntity;
                    const protP = ev.hurtEntity;
                    if (guardOwner) this.tryGuardSplashRegenSupport(dimNow, this.bot.location, guardOwner);

                    // NIGHTMARE RULE: jika player lain (non-Creative) memukul player yang dilindungi -> LANGSUNG kunci & bantai!
                    if ((this.combatStance === "nightmare" || this.destructiveModeEnabled)
                        && hitBy?.isValid && hitBy.typeId === "minecraft:player"
                        && hitBy.id !== this.bot.id && hitBy.name !== protectedName
                        && !this.isPlayerCreativeOrSpectator(hitBy)) {
                        this.terminatorTargetPlayerName = hitBy.name;
                        this.notify("§c[NIGHTMARE] §f" + hitBy.name + " menyerang §a" + protP.name + "§f! " + this.getBotName() + " langsung membalas!");
                        return;
                    }

                    if (guardOwner && hitBy?.isValid && hitBy.id !== this.bot.id && hitBy.typeId !== "minecraft:player") {
                        this.learnHostileTypeIfAnomaly(hitBy);
                        this.guardPriorityThreat = hitBy;
                        this.guardPriorityUntilTick = Main.currentTick + 320;
                        this.failedEntities.delete(hitBy.id);
                        this.setAssistTarget(hitBy);
                        if (Main.currentTick - (this.lastGuardVengeanceAnnounceTick || 0) >= 120) {
                            this.lastGuardVengeanceAnnounceTick = Main.currentTick;
                            this.notify("§c[Prioritas Kawal] §f" + this.getBotName() + " mengunci §e" + hitBy.typeId.replace("minecraft:", "") + " §fyang melukai §a" + guardOwner.name + "§f!");
                        }
                        if (!this.elytraActive && !this.cavalryActive && dist3(this.bot.location, guardOwner.location) > 10.5) {
                            this.tryBodyguardPearlRecall(dimNow, this.bot.location, guardOwner, hitBy, true);
                        }
                    }
                    return;
                }

                if (ev.hurtEntity?.id !== this.bot.id) return;
                const attacker = ev.damageSource?.damagingEntity;
                const cause = ev.damageSource?.cause || "";
                const dmg = Number(ev.damage || 0);
                const curHp = this.bot.getComponent("minecraft:health")?.currentValue ?? 20;

                // BURST-DAMAGE (DPS) PRE-EMPTIVE RESCUE: Totem offhand swap + instant Gapple + Danger Memory!
                try {
                    this.onBotDamageBurstCheck(dimNow, this.bot.location, dmg, curHp, cause, attacker);
                } catch {}

                if (cause === "sonicBoom" || attacker?.typeId === "minecraft:warden") {
                    this.lastHurtByWardenTick = Main.currentTick;
                    if (this.combatStance !== "peace" && this.adaptiveCombatEnabled && !this.rageModeActive && !this.elytraActive && curHp > 0) {
                        this.startRageMode(dimNow, this.bot.location, "Terserang Warden");
                    }
                    return;
                }
                if (!attacker?.isValid || attacker.id === this.bot.id) return;
                if (attacker.typeId === "minecraft:player" && !this.isEnemyEntity(attacker)) {
                    // NIGHTMARE RULE: jika player lain (non-Creative & bukan yang dilindungi) memukul Ahmad -> LANGSUNG kunci & bantai!
                    if ((this.combatStance === "nightmare" || this.destructiveModeEnabled) && !this.isCommanderProtected(attacker) && !this.isPlayerCreativeOrSpectator(attacker)) {
                        this.terminatorTargetPlayerName = attacker.name;
                        this.notify("§c[NIGHTMARE] §f" + attacker.name + " menyerang " + this.getBotName() + "! Langsung dikunci!");
                    }
                    return;
                }
                this.learnHostileTypeIfAnomaly(attacker);

                // AKTIVASI MODE RAGE BERDASARKAN DAMAGE BESAR (sesuai 4 Mode: Peace=OFF, Steady=2x berat, Agresif/Nightmare=1x sedang!)
                if (this.combatStance !== "peace" && this.adaptiveCombatEnabled && !this.rageModeActive && !this.elytraActive && curHp > 0) {
                    const isAggr = this.combatStance === "agresif" || this.combatStance === "nightmare";
                    if (!Array.isArray(this.heavyDamageHits)) this.heavyDamageHits = [];
                    const nowT = Main.currentTick;
                    this.heavyDamageHits = this.heavyDamageHits.filter((t) => nowT - t <= 140);
                    if (dmg >= (isAggr ? 3.5 : 4.5)) this.heavyDamageHits.push(nowT);
                    if (dmg >= (isAggr ? 3.5 : 8.5) || this.heavyDamageHits.length >= 2 || curHp <= (isAggr ? 13 : 10)) {
                        this.heavyDamageHits = [];
                        this.startRageMode(dimNow, this.bot.location, "Damage Berat " + attacker.typeId.replace("minecraft:", ""));
                    }
                }
                if (attacker.typeId === "minecraft:ravager") {
                    this.lastHurtByRavagerTick = Main.currentTick;
                    if (this.shieldBlockingActive) {
                        this.ravagerCounterUntilTick = Main.currentTick + 24;
                        this.ravagerRetreatUntilTick = Main.currentTick + 54;
                    }
                }
                if (cause === "projectile" || attacker.typeId === "minecraft:skeleton" || attacker.typeId === "minecraft:stray"
                    || attacker.typeId === "minecraft:bogged" || attacker.typeId === "minecraft:pillager" || attacker.typeId === "minecraft:breeze") {
                    this.lastHurtByRangedTick = Main.currentTick;
                }
                this.failedEntities.delete(attacker.id);
                this.setAssistTarget(attacker);

        } catch {}
    }

    handleEntityDie(ev) {
        try {
                // DEAD BOOM GHAST + MACE METEOR DROP: jika Dreadnought Happy Ghast tertembak jatuh / mati!
                if (this.destrGhast?.isValid && ev.deadEntity?.id === this.destrGhast.id) {
                    const crashDim = ev.deadEntity.dimension || this.bot?.dimension || overworld;
                    const crashPos = ev.deadEntity.location || this.bot?.location;
                    this.triggerDeadBoomGhastAndMaceDrop(crashDim, crashPos);
                    return;
                }
                // TACTICAL BAILOUT: jika Sky-Rider Happy Ghast tertembak jatuh / mati -> loncat Slow Falling + Counter Mace Drop!
                if (this.skyRiderGhast?.isValid && ev.deadEntity?.id === this.skyRiderGhast.id) {
                    const crashDim = ev.deadEntity.dimension || this.bot?.dimension || overworld;
                    const crashPos = ev.deadEntity.location || this.bot?.location;
                    this.triggerSkyRiderBailout(crashDim, crashPos);
                    return;
                }
                // FALLBACK ANTI-BUG: jika Kuda Perang / Travel / Happy Ghast Ahmad mati saat ditunggangi -> langsung bersihkan state & lanjut!
                if (this.travelGhast?.isValid && ev.deadEntity?.id === this.travelGhast.id) {
                    this.stopGhastTravel(100, "ghast_dead");
                    return;
                }
                if (this.cavalryHorse?.isValid && ev.deadEntity?.id === this.cavalryHorse.id) {
                    if (this.travelHorseActive) this.stopTravelHorse(120, "horse_dead");
                    else this.abortCavalryImmediate(180, "horse_dead");
                    return;
                }
                // PLAYER DEATH LOOT-KEEPER: catat TKP & amankan drop player yang mati sebelum despawn 5 menit!
                if (ev.deadEntity?.typeId === "minecraft:player" && ev.deadEntity.name !== this.getBotName()) {
                    const deathCause = ev.damageSource?.cause || "unknown";
                    this.onHumanPlayerDied(ev.deadEntity, deathCause);
                }

                // AGRESIF TARGET CHAINING: begitu 1 musuh mati dalam 12m, langsung kunci musuh terdekat berikutnya dalam 10m tanpa jeda kosong!
                if (this.bot?.isValid && ev.deadEntity?.id !== this.bot.id && this.combatStance === "agresif"
                    && !this.bot.isInWater && ev.deadEntity?.typeId !== "minecraft:player") {
                    try {
                        const bDim = this.bot.dimension || overworld;
                        const deadPos = ev.deadEntity?.location;
                        if (deadPos && dist3(this.bot.location, deadPos) <= 13.0) {
                            let nextMob = null;
                            let bestD = 10.5;
                            for (const m of bDim.getEntities({ location: this.bot.location, maxDistance: 10.5 })) {
                                if (!m?.isValid || m.id === this.bot.id || m.id === ev.deadEntity.id) continue;
                                if (m.typeId === "minecraft:player") continue;
                                if (!this.isDynamicHostileEntity(m, true)) continue;
                                if (NEUTRAL_UNPROVOKED.has(m.typeId)) continue;
                                const dm = dist3(this.bot.location, m.location);
                                if (dm < bestD) { bestD = dm; nextMob = m; }
                            }
                            if (nextMob) {
                                this.assistTarget = nextMob;
                                this.assistUntilTick = Main.currentTick + 160;
                                this.lastCombatNavTick = 0;
                            }
                        }
                    } catch {}
                }
                if (this.bot && ev.deadEntity?.id === this.bot.id) {
                    this.steadyBlinkStrikeActive = false;
                    this.rageMaceDiveActive = false;
                    this.stopDestructiveGhast(80, "bot_dead");
                    this.stopSkyRiderGhast(80, "bot_dead");
                    this.cleanupAllAllyDrones(this.bot.dimension || overworld, "bot_dead");
                    this.stopGhastTravel(80, "bot_dead");
                    this.abortCavalryImmediate(120, "bot_dead");
                    this.cleanupTempAdaptiveBow();
                    this.endRageMode("dead");
                    const cause = ev.damageSource?.cause || "unknown";
                    const killer = ev.damageSource?.damagingEntity?.typeId || "";
                    const recent = this.pathHistory.slice(-12).join(" | ");
                    const dLoc = this.bot.location;
                    const dDimId = this.bot.dimension?.id || "minecraft:overworld";
                    console.warn("[RealBotManager] DEATH cause=" + cause + (killer ? " by=" + killer : "") + " at X:" + Math.floor(dLoc.x) + " Y:" + Math.floor(dLoc.y) + " Z:" + Math.floor(dLoc.z) + " | PATH: " + recent);
                    this.recordEvent("mati (" + cause + (killer ? " " + killer.replace("minecraft:", "") : "") + ") di X:" + Math.floor(dLoc.x) + " Z:" + Math.floor(dLoc.z));
                    try {
                        this.recordSpatialMemory("danger", killer ? killer.replace("minecraft:", "") : cause, dDimId, dLoc, "death:" + cause);
                    } catch {}

                    // Cegah loop mati berulang di lokasi berbahaya yang sama
                    const sameDangerSpot = this.lastDeathLoc && (Main.currentTick - this.lastDeathTick < 600)
                        && Math.hypot(dLoc.x - this.lastDeathLoc.x, dLoc.z - this.lastDeathLoc.z) < 18;
                    this.deathStreak = sameDangerSpot ? (this.deathStreak + 1) : 1;
                    this.lastDeathTick = Main.currentTick;

                    const wasBodyguard = this.mode === "bodyguard" || !!this.bodyguardOwnerName;
                    const bgOwnerName = this.bodyguardOwnerName || this.targetPlayer?.name || "";
                    const burned = cause === "lava" || cause === "void" || cause === "magma";
                    const canRecover = !wasBodyguard && !burned && this.deathStreak < 2;
                    if (canRecover) {
                        this.lastDeathLoc = {
                            x: Math.floor(dLoc.x),
                            y: Math.floor(dLoc.y),
                            z: Math.floor(dLoc.z),
                            dimId: dDimId,
                            diedTick: Main.currentTick
                        };
                    } else {
                        this.lastDeathLoc = null;
                    }

                    this.climbingWaterfallTarget = null;
                    this.waterEscapeTarget = null;
                    this.swimCruiseTarget = null;
                    this.footholdBreakLoc = null;
                    const note = wasBodyguard
                        ? (" — setelah bangkit akan langsung TP kembali mengawal " + (bgOwnerName || "player") + "!")
                        : (canRecover
                            ? " — setelah bangkit akan kembali ke X:" + Math.floor(dLoc.x) + " Y:" + Math.floor(dLoc.y) + " Z:" + Math.floor(dLoc.z) + " ambil barang!"
                            : (burned ? " (barang hangus di " + cause + ")" : " (lokasi terlalu berbahaya, batal balik)"));
                    this.notify("§5[" + this.getBotName() + "] §7Bangkit kembali... (" + cause + ")" + note);

                    system.runTimeout(() => {
                        try {
                            if (this.bot?.isValid) {
                                this.bot.respawn();
                                system.runTimeout(() => {
                                    if (!this.isOnline()) return;
                                    this.ensureStarterGapple(true);
                                    if (wasBodyguard && bgOwnerName) {
                                        let owner = null;
                                        try {
                                            for (const p of world.getAllPlayers()) {
                                                if (p?.isValid && p.name === bgOwnerName) { owner = p; break; }
                                            }
                                        } catch {}
                                        if (owner) {
                                            this.mode = "bodyguard";
                                            this.targetPlayer = owner;
                                            this.bodyguardOwnerName = owner.name;
                                            this.playerCommandActive = true;
                                            this.modeExpiresTick = 0;
                                            this.teleportToPlayer(owner);
                                            try { this.bot.addEffect("resistance", 80, { amplifier: 1, showParticles: false }); } catch {}
                                            this.notify("§a[Bodyguard] §5" + this.getBotName() + " §fbangkit & langsung TP kembali mengawal §e" + owner.name + "§f!");
                                        }
                                    }
                                }, 15);
                                if (canRecover && this.lastDeathLoc) {
                                    system.runTimeout(() => {
                                        if (this.isOnline() && this.lastDeathLoc) {
                                            this.startRecoverLoot();
                                        }
                                    }, 25);
                                }
                            }
                        } catch (e) {
                            console.warn("[RealBotManager] respawn warn:", e);
                        }
                    }, 60);
                }

        } catch {}
    }

    autoRestoreFromSavedPos() {
        try {
            const saved = world.getDynamicProperty(this.getAutosaveKey());
            if (typeof saved === "string" && saved) {
                const pos = JSON.parse(saved);
                if (pos && typeof pos.x === "number" && !this.isOnline()) {
                    this.invRestoredAfterBoot = false;
                    this.bootRestorePending = true;
                    let restoreDim = overworld;
                    try {
                        if (pos.dimId && pos.dimId !== "minecraft:overworld") {
                            restoreDim = world.getDimension(pos.dimId) || overworld;
                        }
                    } catch { restoreDim = overworld; }
                    this.bot = gametest.spawnSimulatedPlayer({ dimension: restoreDim, x: pos.x, y: pos.y, z: pos.z }, this.getBotName(), GameMode.Survival);
                    if (this.bot) {
                        if (!this.spawnedSimBots) this.spawnedSimBots = new Set();
                        this.spawnedSimBots.add(this.bot);
                        if (this.fleet?.spawnedSimBots) this.fleet.spawnedSimBots.add(this.bot);
                    }
                    this.mode = "free";
                    this.lastMovePos = { x: pos.x, y: pos.y, z: pos.z };
                    this.lastTickCheck = Main.currentTick;
                    console.warn("[BotInstance] Auto-restored " + this.getBotName() + " (" + this.botId + ") at " + restoreDim.id + " X:" + Math.floor(pos.x) + " Y:" + Math.floor(pos.y) + " Z:" + Math.floor(pos.z));
                    system.runTimeout(() => {
                        try {
                            this.restoreInventorySnapshot(true);
                            this.ensureStarterGapple(true);
                        } catch {}
                        this.invRestoredAfterBoot = true;
                        this.bootRestorePending = false;
                    }, 4);
                    return true;
                }
            }
        } catch (err) {
            this.invRestoredAfterBoot = true;
            this.bootRestorePending = false;
            console.warn("[BotInstance] autoRestore warn (" + this.botId + "):", err);
        }
        this.invRestoredAfterBoot = true;
        this.bootRestorePending = false;
        return false;
    }

    isOnline() {
        try {
            return !!(this.bot && this.bot.isValid);
        } catch {
            return false;
        }
    }

    isAirCombatActive() {
        return !!(this.skyRiderGhastActive || this.skyRiderMaceDiveActive || this.destrGhastActive || this.destrFreefallMaceActive || this.elytraActive);
    }

    isLocationLoaded(dim, loc) {
        if (!dim || !loc || !Number.isFinite(loc.x) || !Number.isFinite(loc.y) || !Number.isFinite(loc.z)) return false;
        try {
            const b = dim.getBlock({
                x: Math.floor(loc.x),
                y: Math.max(-64, Math.min(319, Math.floor(loc.y))),
                z: Math.floor(loc.z)
            });
            return !!b;
        } catch {
            return false;
        }
    }

    // =========================================================================
    // DYNAMIC MOB CLASSIFIER: detects vanilla hostiles + ANY custom/addon/anomaly mob (flying, aquatic, boss, undead, ground)!
    // =========================================================================
    learnHostileTypeIfAnomaly(entity) {
        if (!entity?.isValid) return false;
        const tid = entity.typeId || "";
        if (!tid || tid.startsWith("minecraft:")) return false;
        try {
            if (entity.getComponent("minecraft:is_tamed")) return false;
            const hp = entity.getComponent("minecraft:health");
            if (!hp || (hp.effectiveMax ?? 0) <= 0) return false;
        } catch {
            return false;
        }
        if (!this.learnedHostileTypes) this.learnedHostileTypes = new Set();
        if (this.learnedHostileTypes.has(tid)) return false;
        this.learnedHostileTypes.add(tid);
        if (this.learnedHostileTypes.size > 48) {
            const first = this.learnedHostileTypes.values().next().value;
            if (first) this.learnedHostileTypes.delete(first);
        }
        try { world.setDynamicProperty("aaip_learned_hostiles", JSON.stringify([...this.learnedHostileTypes])); } catch {}
        this.notify("§d[Adaptive AI] §5" + this.getBotName() + " §fmengenali ancaman anomali baru: §e" + tid + "§f!");
        return true;
    }

    isDynamicHostileEntity(entity, allowWarden = false) {
        if (!entity?.isValid) return false;
        if (entity.id === this.bot?.id || entity.id === this.cavalryHorse?.id
            || entity.id === this.travelGhast?.id || entity.id === this.destrGhast?.id) return false;
        const tid = entity.typeId || "";
        if (!tid || tid === "minecraft:player") return false;
        if (tid === "minecraft:warden") return !!allowWarden;
        if (tid === "minecraft:ender_dragon") return true;
        if (HOSTILE_TYPES.has(tid)) return true;

        // Fast skip known vanilla non-hostile/passive/decorative entities.
        if (ANIMAL_TYPES.has(tid) || AQUATIC_TYPES.has(tid) || tid === "minecraft:item" || tid === "minecraft:xp_orb"
            || tid === "minecraft:arrow" || tid === "minecraft:armor_stand" || tid === "minecraft:villager"
            || tid === "minecraft:villager_v2" || tid === "minecraft:wandering_trader" || tid === "minecraft:happy_ghast"
            || tid === "minecraft:iron_golem" || tid === "minecraft:snow_golem" || tid === "minecraft:allay"
            || tid === "minecraft:pufferfish" || tid === "minecraft:area_effect_cloud" || tid === "minecraft:boat"
            || tid === "minecraft:chest_boat" || tid === "minecraft:minecart") return false;

        try {
            if (entity.hasTag("ahmad_warhorse") || entity.hasTag("ahmad_travel_ghast") || entity.hasTag("ahmad_destr_ghast")) return false;
            if (entity.getComponent("minecraft:is_tamed")) return false;
            const hp = entity.getComponent("minecraft:health");
            if (!hp || (hp.currentValue ?? 0) <= 0) return false;
        } catch {
            return false;
        }

        // Learned custom/anomaly hostile from previous hits or attacks.
        if (this.learnedHostileTypes?.has(tid)) return true;

        // Vanilla non-HOSTILE_TYPES (e.g. bees, foxes, goats) stay peaceful unless directly in assistTarget.
        if (tid.startsWith("minecraft:")) return false;

        // Custom / addon / anomaly entity: inspect tags and minecraft:type_family (cached per typeId!).
        try {
            if (entity.hasTag("hostile") || entity.hasTag("boss") || entity.hasTag("anomaly") || entity.hasTag("enemy")) return true;
        } catch {}

        if (this.familyHostileCache?.has(tid)) return this.familyHostileCache.get(tid);

        let isCustomHostile = false;
        try {
            const fam = entity.getComponent("minecraft:type_family");
            if (fam && typeof fam.hasTypeFamily === "function") {
                const hostileFams = ["monster", "hostile", "undead", "boss", "illager", "zombie", "skeleton", "arthropod", "anomaly", "horror", "mutant", "demon"];
                for (const f of hostileFams) {
                    if (fam.hasTypeFamily(f)) { isCustomHostile = true; break; }
                }
            }
        } catch {}
        if (!this.familyHostileCache) this.familyHostileCache = new Map();
        this.familyHostileCache.set(tid, isCustomHostile);
        return isCustomHostile;
    }

    isDynamicFlyingEntity(dim, entity) {
        if (!entity?.isValid) return false;
        const tid = entity.typeId || "";
        if (tid === "minecraft:phantom" || tid === "minecraft:ghast" || tid === "minecraft:blaze"
            || tid === "minecraft:vex" || tid === "minecraft:breeze"
            || tid === "minecraft:wither" || tid === "minecraft:ender_dragon") return true;
        if (entity.isInWater) return false;
        try {
            if (!entity.isOnGround && dim) {
                const agl = this.getHeightAboveGround(dim, entity.location);
                if (agl >= 2.8) return true;
            }
            if (!tid.startsWith("minecraft:")) {
                const fam = entity.getComponent("minecraft:type_family");
                if (fam && (fam.hasTypeFamily("flying") || fam.hasTypeFamily("aerial"))) return true;
            }
        } catch {}
        return false;
    }

    isDynamicBossEntity(entity) {
        if (!entity?.isValid) return false;
        const tid = entity.typeId || "";
        if (tid === "minecraft:warden" || tid === "minecraft:wither"
            || tid === "minecraft:ender_dragon" || tid === "minecraft:elder_guardian") return true;
        try {
            const maxHp = entity.getComponent("minecraft:health")?.effectiveMax ?? 20;
            if (maxHp >= 80) return true;
        } catch {}
        return false;
    }

    isDynamicUndeadEntity(entity) {
        if (!entity?.isValid) return false;
        const tid = entity.typeId || "";
        if (tid === "minecraft:zombie" || tid === "minecraft:zombie_villager" || tid === "minecraft:husk"
            || tid === "minecraft:drowned" || tid === "minecraft:skeleton" || tid === "minecraft:stray"
            || tid === "minecraft:bogged" || tid === "minecraft:wither_skeleton" || tid === "minecraft:phantom"
            || tid === "minecraft:wither" || tid === "minecraft:zoglin") return true;
        if (this.familyUndeadCache?.has(tid)) return this.familyUndeadCache.get(tid);
        let undead = false;
        try {
            const fam = entity.getComponent("minecraft:type_family");
            if (fam && typeof fam.hasTypeFamily === "function" && fam.hasTypeFamily("undead")) undead = true;
        } catch {}
        if (!this.familyUndeadCache) this.familyUndeadCache = new Map();
        this.familyUndeadCache.set(tid, undead);
        return undead;
    }

    getBotName() {
        return this.botName || BOT_NAME;
    }

    // Pusat notifikasi event Ahmad:
    // - SELALU tercatat bersih di log server ([AhmadEvent]) walau Debug Verbose Chat = OFF!
    // - Hanya muncul di chat in-game jika Verbose Chat = ON atau important = true!
    notify(msg, important = false) {
        if (!msg) return;
        const plain = String(msg).replace(/§./g, "");
        try { console.warn("[AhmadEvent] " + plain); } catch {}
        if (important || this.verboseChatEnabled) {
            try { world.sendMessage(msg); } catch {}
        }
    }

    // Umpan balik tombol menu / perintah: saat Verbose OFF hanya kirim ke player yang mengklik (0% spam chat global)!
    sendFeedback(msg, player = null) {
        if (!msg) return;
        const plain = String(msg).replace(/§./g, "");
        try { console.warn("[AhmadEvent] " + plain); } catch {}
        if (this.verboseChatEnabled) {
            try { world.sendMessage(msg); } catch {}
        } else if (player?.isValid) {
            try { player.sendMessage(msg); } catch {}
        }
    }

    setVerboseChatEnabled(enabled, player = null) {
        this.verboseChatEnabled = !!enabled;
        try { world.setDynamicProperty("ahmad_verbose_chat", this.verboseChatEnabled); } catch {}
        const msg = tr(
            "§b[Debug Verbose Chat] §5" + this.getBotName() + " §fnotifikasi event di chat: " + (this.verboseChatEnabled ? "§aON (tampil di chat & log server)" : "§cOFF (chat bersih, tetap tercatat di log server)"),
            "§b[Debug Verbose Chat] §5" + this.getBotName() + " §fchat event logs: " + (this.verboseChatEnabled ? "§aON (shown in chat and server log)" : "§cOFF (chat stays quiet, server log still records events)")
        );
        if (player?.isValid) {
            try { player.sendMessage(msg); } catch {}
        } else {
            try { world.sendMessage(msg); } catch {}
        }
        return this.verboseChatEnabled;
    }

    setBotLanguage(lang, player = null) {
        const next = setLang(lang);
        const msg = next === "en"
            ? "§b[Language] §fBot UI and AI replies set to §aEnglish (EN)§f."
            : "§b[Bahasa] §fMenu bot dan balasan AI diatur ke §aBahasa Indonesia (ID)§f.";
        this.sendFeedback(msg, player);
        return next;
    }

    setAssistTarget(entity) {
        if (!entity?.isValid) return;
        this.assistTarget = entity;
        this.assistUntilTick = Main.currentTick + 20 * TicksPerSecond;
    }

    isBotPlayerName(name) {
        if (this.fleet?.isBotPlayerName) return this.fleet.isBotPlayerName(name);
        return typeof name === "string" && (name === this.getBotName() || name.startsWith(this.getBotName() + "("));
    }

    // Hapus satu instance SimulatedPlayer secara bersih (Bedrock 1.26 memakai sim.disconnect(), bukan gametest.removeSimulatedPlayer!).
    disconnectBotInstance(botObj) {
        if (!botObj) return false;
        try {
            const riding = botObj.getComponent?.("minecraft:riding")?.entityRidingOn;
            if (riding?.isValid) riding.getComponent("minecraft:rideable")?.ejectRiders();
        } catch {}
        try {
            if (typeof botObj.disconnect === "function") {
                botObj.disconnect();
                return true;
            }
        } catch (e) {
            console.warn("[RealBotManager] bot.disconnect warn:", e);
        }
        try {
            if (typeof gametest.removeSimulatedPlayer === "function") {
                gametest.removeSimulatedPlayer(botObj);
                return true;
            }
        } catch (e) {
            console.warn("[RealBotManager] removeSimulatedPlayer warn:", e);
        }
        try {
            if (botObj.name) {
                (globalThis.overworld || world.getDimension("overworld"))?.runCommand('kick "' + String(botObj.name).replace(/"/g, "") + '"');
                return true;
            }
        } catch {}
        return false;
    }

    // Sapu bersih SimulatedPlayer yatim/duplikat (seperti "Ahmad Raja Kegelapan(2)") dari registry & world.getAllPlayers().
    cleanupOrphanSimulatedBots(keepId = null) {
        if (this.fleet?.cleanupOrphanSimulatedBots) return this.fleet.cleanupOrphanSimulatedBots(keepId);
        let removed = 0;
        const handledIds = new Set();
        if (this.spawnedSimBots) {
            for (const sim of [...this.spawnedSimBots]) {
                if (!sim) { this.spawnedSimBots.delete(sim); continue; }
                let sid = null;
                let valid = false;
                try { valid = !!sim.isValid; sid = sim.id; } catch {}
                if (!valid) { this.spawnedSimBots.delete(sim); continue; }
                if (keepId && sid === keepId) continue;
                handledIds.add(sid);
                if (this.disconnectBotInstance(sim)) {
                    removed++;
                    console.warn("[RealBotManager] Disconnected tracked orphan SimulatedPlayer.");
                }
                this.spawnedSimBots.delete(sim);
            }
        }
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid) continue;
                if (!this.isBotPlayerName(p.name)) continue;
                if (keepId && p.id === keepId) continue;
                if (handledIds.has(p.id)) continue;
                if (this.disconnectBotInstance(p)) {
                    removed++;
                    console.warn("[RealBotManager] Removed orphan/duplicate SimulatedPlayer: " + p.name);
                }
            }
        } catch {}
        return removed;
    }

    // Refresh visual SimulatedPlayer di tempat yang sama tanpa kehilangan tas/armor/mode (memperbaiki bug ghoib BDS 1.26!).
    refreshBotVisualInPlace(targetLoc = null, targetDim = null, notifyPlayer = null, reason = "resync") {
        if (this.resyncInProgress) return false;
        if (!this.isOnline()) {
            const cleaned = this.cleanupOrphanSimulatedBots(null);
            if (cleaned > 0 && notifyPlayer?.isValid) {
                notifyPlayer.sendMessage("§a[AAIP] §fMembersihkan §e" + cleaned + " §fbot ghoib/duplikat. Silakan spawn lagi.");
            }
            return false;
        }
        this.resyncInProgress = true;
        this.lastVisualResyncTick = Main.currentTick;

        const oldBot = this.bot;
        const savedDim = targetDim || oldBot.dimension || overworld;
        const rawLoc = targetLoc || oldBot.location;
        const savedLoc = { x: rawLoc.x, y: rawLoc.y, z: rawLoc.z };
        const savedHp = oldBot.getComponent("minecraft:health")?.currentValue ?? 20;
        const savedMode = this.mode;
        const savedTargetPlayer = this.targetPlayer;
        const savedBgOwner = this.bodyguardOwnerName;
        const savedAfkLoc = this.afkLocation;
        const savedPlanQueue = Array.isArray(this.planQueue) ? [...this.planQueue] : [];
        const savedExpires = this.modeExpiresTick;
        const savedCmdActive = this.playerCommandActive;
        const savedCmdOwner = this.playerCommandOwner;

        try {
            this.cancelRangedDraw();
            this.setShieldBlocking(false);
            if (this.destrGhastActive) this.stopDestructiveGhast(0, "resync");
            if (this.skyRiderGhastActive || this.skyRiderMaceDiveActive) this.stopSkyRiderGhast(0, "resync");
            this.cleanupAllAllyDrones(savedDim, "resync");
            if (this.ghastTravelActive) this.stopGhastTravel(0, "resync");
            if (this.cavalryActive) this.abortCavalryImmediate(0, "resync");
            if (this.travelHorseActive) this.stopTravelHorse(0, "resync");
            if (this.elytraActive) this.abortElytraImmediate(0);
            if (this.rageModeActive) this.endRageMode("resync");
            this.cleanupTempAdaptiveBow();
            if (this.invRestoredAfterBoot && !this.bootRestorePending) {
                this.saveInventorySnapshot();
            }
        } catch {}

        this.disconnectBotInstance(oldBot);
        if (this.spawnedSimBots) this.spawnedSimBots.delete(oldBot);
        this.cleanupOrphanSimulatedBots(null);
        this.bot = null;

        system.runTimeout(() => {
            try {
                this.cleanupOrphanSimulatedBots(null);
                this.bot = gametest.spawnSimulatedPlayer(
                    { dimension: savedDim, x: savedLoc.x, y: savedLoc.y, z: savedLoc.z },
                    this.getBotName(),
                    GameMode.Survival
                );
                if (!this.spawnedSimBots) this.spawnedSimBots = new Set();
                if (this.bot) { this.spawnedSimBots.add(this.bot); if (this.fleet?.spawnedSimBots) this.fleet.spawnedSimBots.add(this.bot); }
                this.mode = savedMode;
                this.targetPlayer = savedTargetPlayer;
                this.bodyguardOwnerName = savedBgOwner;
                this.afkLocation = savedAfkLoc;
                this.planQueue = savedPlanQueue;
                this.modeExpiresTick = savedExpires;
                this.playerCommandActive = savedCmdActive;
                this.playerCommandOwner = savedCmdOwner;
                this.lastMovePos = { x: savedLoc.x, y: savedLoc.y, z: savedLoc.z };
                this.lastTickCheck = Main.currentTick;
                this.invRestoredAfterBoot = false;
                this.bootRestorePending = true;

                system.runTimeout(() => {
                    try {
                        this.restoreInventorySnapshot(true);
                        if (this.bot?.isValid && savedHp > 0 && savedHp < 20) {
                            const hc = this.bot.getComponent("minecraft:health");
                            if (hc) hc.setCurrentValue(Math.max(1, Math.min(20, savedHp)));
                        }
                    } catch {}
                    this.invRestoredAfterBoot = true;
                    this.bootRestorePending = false;
                    this.resyncInProgress = false;
                    console.warn("[RealBotManager] Visual resync complete (" + reason + ") at X:" + Math.floor(savedLoc.x) + " Y:" + Math.floor(savedLoc.y) + " Z:" + Math.floor(savedLoc.z));
                    if (notifyPlayer?.isValid) {
                        notifyPlayer.sendMessage("§a[AAIP] §fVisual §5" + this.getBotName() + " §fberhasil di-refresh (anti-ghoib & anti-duplikat)!");
                    }
                }, 3);
            } catch (err) {
                this.invRestoredAfterBoot = true;
                this.bootRestorePending = false;
                this.resyncInProgress = false;
                console.warn("[RealBotManager] resync respawn warn:", err);
            }
        }, 2);
        return true;
    }

    spawnAtPlayer(player) {
        if (!player?.isValid) return false;
        if (this.isOnline()) {
            const loc = player.location;
            const dim = player.dimension || overworld;
            this.refreshBotVisualInPlace({ x: loc.x + 1.5, y: loc.y, z: loc.z + 1.5 }, dim, player, "spawn_refresh");
            return true;
        }
        try {
            // Sapu bot orphan/duplikat dulu sebelum spawn baru agar TIDAK PERNAH muncul Ahmad(2)!
            this.cleanupOrphanSimulatedBots(null);
            const loc = player.location;
            const dim = player.dimension || overworld;
            const spawnLoc = { dimension: dim, x: loc.x + 1.5, y: loc.y, z: loc.z + 1.5 };
            this.bot = gametest.spawnSimulatedPlayer(spawnLoc, this.getBotName(), GameMode.Survival);
            if (!this.spawnedSimBots) this.spawnedSimBots = new Set();
            if (this.bot) { this.spawnedSimBots.add(this.bot); if (this.fleet?.spawnedSimBots) this.fleet.spawnedSimBots.add(this.bot); }
            this.mode = "follow";
            this.targetPlayer = player;
            this.afkLocation = null;
            this.planQueue = [];
            this.modeExpiresTick = Main.currentTick + 300 * TicksPerSecond;
            this.lastMovePos = { x: spawnLoc.x, y: spawnLoc.y, z: spawnLoc.z };
            this.idleTicks = 0;
            this.lastTickCheck = Main.currentTick;
            world.setDynamicProperty(this.getAutosaveKey(), JSON.stringify({ x: spawnLoc.x, y: spawnLoc.y, z: spawnLoc.z, dimId: dim.id || "minecraft:overworld", mode: "free" }));
            system.runTimeout(() => this.ensureStarterGapple(true), 5);
            world.sendMessage("§5👑 §d" + this.getBotName() + " §f(Player Asli) telah bangkit di dekat §a" + player.name + "§f!");
            return true;
        } catch (err) {
            console.error("[RealBotManager] spawn error:", err);
            player.sendMessage("§c[" + this.getBotName() + "] Gagal spawn SimulatedPlayer: " + (err?.message || err));
            return false;
        }
    }

    despawn(player) {
        if (!this.isOnline()) {
            const cleaned = this.cleanupOrphanSimulatedBots(null);
            if (cleaned > 0) {
                world.setDynamicProperty(this.getAutosaveKey(), "");
                player?.sendMessage("§a[" + this.getBotName() + "] §fMembersihkan §e" + cleaned + " §fbot duplikat yang nyangkut!");
                return;
            }
            player?.sendMessage("§7[Ahmad] " + this.getBotName() + " sedang tidak aktif.");
            return;
        }
        try {
            this.stopDestructiveGhast(0, "despawn");
            this.stopSkyRiderGhast(0, "despawn");
            this.cleanupAllAllyDrones(null, "despawn");
            this.stopGhastTravel(0, "despawn");
            this.abortCavalryImmediate(0, "despawn");
            this.cleanupTempAdaptiveBow();
            this.endRageMode("despawn");
            this.cleanupStrayWarhorses();
            this.cleanupStrayTravelGhasts();
            this.cleanupStrayDestrGhasts();
            this.disconnectBotInstance(this.bot);
            if (this.spawnedSimBots) this.spawnedSimBots.delete(this.bot);
        } catch (err) {
            console.warn("[RealBotManager] despawn warn:", err);
        }
        this.bot = null;
        this.cleanupOrphanSimulatedBots(null);
        this.mode = "free";
        this.planQueue = [];
        this.breakingLoc = null;
        world.setDynamicProperty(this.getAutosaveKey(), "");
        world.sendMessage("§5👑 §7" + this.getBotName() + " kembali ke alam kegelapan (despawn).");
    }

    teleportToPlayer(player) {
        if (!this.isOnline() || !player?.isValid) return false;
        try {
            const pDim = player.dimension || overworld;
            const pLoc = player.location;
            const pAgl = this.getHeightAboveGround(pDim, pLoc);
            const playerAirborne = !!player.isGliding || (!player.isOnGround && pAgl >= 4.0);

            this.bot.stopMoving();
            this.bot.stopBreakingBlock();
            this.breakingLoc = null;
            if (this.travelHorseActive) this.stopTravelHorse(30, "tp");
            if (this.ghastTravelActive) this.stopGhastTravel(0, "tp");
            if (this.destrGhastActive) this.stopDestructiveGhast(0, "tp");
            if (this.skyRiderGhastActive || this.skyRiderMaceDiveActive) this.stopSkyRiderGhast(0, "tp");

            // MID-AIR SYNCED WINGMAN TP: jika player sedang terbang Elytra -> TP ke belakang-samping player & langsung summon Happy Ghast Wingman di udara!
            if (playerAirborne) {
                let bx = pLoc.x + 4.5, by = pLoc.y + 2.5, bz = pLoc.z + 4.5;
                let pvx = 0, pvy = 0, pvz = 0;
                try {
                    const vd = player.getViewDirection();
                    if (vd) {
                        bx = pLoc.x - vd.x * 7.5 + (-vd.z) * 3.5;
                        bz = pLoc.z - vd.z * 7.5 + (vd.x) * 3.5;
                        by = pLoc.y + 3.0;
                    }
                    const pv = player.getVelocity();
                    if (pv) {
                        pvx = Number.isFinite(pv.x) ? pv.x : 0;
                        pvy = Number.isFinite(pv.y) ? pv.y : 0;
                        pvz = Number.isFinite(pv.z) ? pv.z : 0;
                    }
                } catch {}
                try {
                    const blk = pDim.getBlock({ x: Math.floor(bx), y: Math.floor(by), z: Math.floor(bz) });
                    if (blk && !blk.isAir && !this.isPassableBlock(blk)) {
                        bx = pLoc.x; by = pLoc.y + 3.0; bz = pLoc.z;
                    }
                } catch {}

                if (this.elytraActive) this.abortElytraImmediate(10);
                try { this.bot.removeEffect("slow_falling"); } catch {}
                try { this.bot.addEffect("resistance", 40, { amplifier: 3, showParticles: false }); } catch {}
                this.safeTeleport(pDim, { x: bx, y: by, z: bz }, { allowMidAir: true, allowUnloaded: true, airborneCushion: false });
                this.ghastCooldownUntilTick = 0;
                if (this.startGhastTravelTo(pDim, { x: bx, y: by, z: bz }, pLoc.x, pLoc.y, pLoc.z, player.name, player, false, true)) {
                    this.ghastKinVel = { x: pvx, y: pvy, z: pvz };
                    return true;
                }
                try { this.bot.addEffect("slow_falling", 80, { amplifier: 0, showParticles: false }); } catch {}
                return true;
            }

            // TP Darat biasa: rapikan Elytra/Ghast dulu kalau masih aktif
            if (this.elytraActive) this.abortElytraImmediate(20);
            this.safeTeleport(
                pDim,
                { x: pLoc.x + 1.5, y: pLoc.y, z: pLoc.z + 1.5 },
                { allowUnloaded: true, airborneCushion: true }
            );
            return true;
        } catch (err) {
            console.warn("[RealBotManager] teleport error:", err);
            return false;
        }
    }

    setMode(action, player, durationSeconds = 240, itemFilter = "all", announce = true, fromPlayer = false) {
        if (!this.isOnline()) {
            player?.sendMessage("§e[Ahmad] Belum di-spawn! Spawn dulu lewat Admin Tool → Ahmad Raja Kegelapan.");
            return false;
        }
        const isRealPlayerOrder = !!(fromPlayer || (player?.isValid && player.name !== this.getBotName() && announce));
        if (action === "free") {
            this.playerCommandActive = false;
            this.playerCommandOwner = "";
        } else if (isRealPlayerOrder && action !== "come" && action !== "drop_loot" && action !== "craft" && action !== "equip_offhand" && action !== "drop_junk" && action !== "set_home" && action !== "zone_pos1" && action !== "zone_pos2" && action !== "zone_radius" && action !== "chest_only" && action !== "no_break_on" && action !== "no_break_off") {
            this.playerCommandActive = true;
            this.playerCommandOwner = player?.name || "Player";
        }
        if (action === "come") {
            this.teleportToPlayer(player);
            if (announce) world.sendMessage("§5[" + this.getBotName() + "] §fTeleport ke dekat §a" + player.name + "§f!");
            return true;
        }
        if (action === "drop_loot") {
            this.dropLoot(player, itemFilter);
            return true;
        }
        if (action === "craft") {
            this.craftItemByOrder(itemFilter, player);
            return true;
        }
        if (action === "equip_offhand") {
            this.equipOffhandByOrder(itemFilter, player);
            return true;
        }
        if (action === "build_shelter" || action === "build_tower" || action === "build_portal") {
            return this.startBuildStructure(action, player);
        }
        if (action === "find_structure") {
            return this.startFindStructure(itemFilter, player);
        }
        if (action === "goto") {
            return this.startGotoCoords(itemFilter, player);
        }
        if (action === "store_chest") {
            return this.startStoreChest(itemFilter, player);
        }
        if (action === "fetch_chest") {
            return this.startFetchChest(itemFilter, player);
        }
        if (action === "smelt_base") {
            return this.startSmeltBase(itemFilter, player);
        }
        if (action === "drop_junk") {
            this.declutterInventory(true);
            return true;
        }
        if (action === "recover_loot") {
            return this.startRecoverLoot(player);
        }
        if (action === "set_home") {
            return this.setHomeHere(player);
        }
        if (action === "zone_pos1") {
            return this.setZonePos1(player);
        }
        if (action === "zone_pos2") {
            return this.setZonePos2(player, itemFilter === "all" ? "" : itemFilter);
        }
        if (action === "zone_radius") {
            const rad = parseInt(String(itemFilter || "25").replace(/[^\d]/g, ""), 10) || 25;
            return this.addRadiusSafeZone(player, rad);
        }
        if (action === "chest_only" || action === "no_break_on") {
            return this.setNoBreakMode(true, player);
        }
        if (action === "no_break_off") {
            return this.setNoBreakMode(false, player);
        }
        if (action === "go_home" || (action === "home" && this.homeLocation)) {
            this.haulConfig = null;
            if (this.milestoneLoop?.active) { this.milestoneLoop = null; this.saveMilestoneLoop(); }
            return this.startGoHome(player);
        }
        if (action === "haul_loop") {
            if (this.milestoneLoop?.active) { this.milestoneLoop = null; this.saveMilestoneLoop(); }
            return this.startHaulLoop(itemFilter, player);
        }
        if (action === "stop_haul") {
            this.haulConfig = null;
            this.notify("§e[Siklus Tambang] §5" + this.getBotName() + " §fmenghentikan siklus tambang & setor chest.");
            return this.setMode("free", player, 0, "all", false, false);
        }
        if (action === "destructive_on") {
            return this.setDestructiveModeEnabled(true, player);
        }
        if (action === "destructive_off") {
            return this.setDestructiveModeEnabled(false, player);
        }
        if (action === "safe_player_on") {
            return this.setSafePlayerMode(true, player);
        }
        if (action === "safe_player_off") {
            return this.setSafePlayerMode(false, player);
        }
        if (action === "verbose_on") {
            return this.setVerboseChatEnabled(true, player);
        }
        if (action === "verbose_off") {
            return this.setVerboseChatEnabled(false, player);
        }
        if (action === "adaptive_on") {
            return this.setAdaptiveCombatEnabled(true, player);
        }
        if (action === "adaptive_off") {
            return this.setAdaptiveCombatEnabled(false, player);
        }
        if (action === "heroic_rescue") {
            return this.startHeroicRescue(player);
        }
        if (action === "kill_player") {
            return this.startTerminatorKillPlayer(itemFilter === "all" ? "" : itemFilter, player, false);
        }
        if (action === "duel_player") {
            return this.startTerminatorKillPlayer(player?.name || "", player, true);
        }
        if (action === "stop_duel") {
            return this.stopTerminatorDuel(player);
        }
        if (action === "basmi_mob") {
            return this.startDestructiveMobPurge(player);
        }
        if (action === "milestone_loop") {
            return this.startMilestoneLoop(itemFilter === "all" ? "" : itemFilter, player);
        }
        if (action === "stop_milestone") {
            return this.stopMilestoneLoop("Dihentikan oleh player → Ahmad kembali ke mode bebas (free).", player);
        }
        if (action === "find_item") {
            const q = String(itemFilter || "").trim();
            if (!q || q === "all") return false;
            return this.startDynamicItemFind(q, player, durationSeconds);
        }
        if (action === "remember_poi") {
            const ref = player?.isValid ? player.location : this.bot.location;
            const refDim = (player?.isValid ? player.dimension : this.bot.dimension)?.id || "minecraft:overworld";
            return this.rememberCustomPoi(itemFilter, refDim, ref, player);
        }
        if (action === "keep_player_loot") {
            return this.startPlayerLootKeeper(player?.name || itemFilter, null, null, null);
        }

        // Jika player memberi perintah mode lain secara langsung (bukan transisi internal siklus haul / milestone) -> hentikan siklus aktif!
        if (this.haulConfig && action !== this.haulConfig.mineMode && action !== "haul_return" && action !== "haul_goback" && action !== "store_chest") {
            this.haulConfig = null;
        }
        if (this.milestoneLoop?.active && isRealPlayerOrder && action !== "milestone_loop" && action !== "milestone_return" && action !== "store_chest") {
            this.milestoneLoop = null;
            this.storeChestZone = null;
            this.saveMilestoneLoop();
            this.notify("§e[Milestone Rekursif] §fDimatikan karena perintah manual baru.");
        }

        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.escapeBreakingLoc = null;
        this.escapeBreakingTypeId = null;
        this.escapeDir = null;
        this.escapePillarCount = 0;
        this.trapStuckTicks = 0;
        this.areaStuckTicks = 0;
        this.boxedTicks = 0;
        this.navTargetKey = null;
        this.noBlockTicks = 0;
        this.preMinePrepTicks = 0;
        const keepDeepTunnel = this.mode === action && !!ORE_TARGETS[action] && (this.deepMiningActive || !!this.surfaceShaftAnchor);
        if (!keepDeepTunnel) {
            this.deepMiningActive = false;
            this.surfaceShaftAnchor = null;
        }
        this.ascentHeading = -1;
        this.ascentStuckCount = 0;
        this.waterfallTryTicks = 0;
        this.savedWorkAnchor = null;
        this.returnWorkTicks = 0;
        this.targetPlayer = player || this.targetPlayer;
        this.mode = action === "home" ? "afk" : action;
        if (this.mode !== "guard_base") this.autoNightGuard = false;
        if (this.travelHorseActive) this.stopTravelHorse(30, "mode_change");
        if (this.elytraTravelMode) this.beginElytraLanding("mode_change");
        if (this.ghastTravelActive) {
            this.ghastTravelPhase = "landing";
            this.ghastTravelPhaseStartTick = Main.currentTick;
            this.ghastLandingWaitTicks = 0;
            this.ghastLandingAnnounced = false;
        }
        if (this.mode === "bodyguard") {
            this.bodyguardOwnerName = this.targetPlayer?.name || this.bodyguardOwnerName || "";
            this.playerCommandActive = true;
        } else if (this.mode !== "recover_loot") {
            this.bodyguardOwnerName = "";
        }
        if (this.mode === "guard_base") {
            let guardAnchor = this.homeLocation;
            if (!guardAnchor && Array.isArray(this.safeZones) && this.safeZones.length > 0) {
                const z0 = this.safeZones[0];
                guardAnchor = { x: Math.floor((z0.minX + z0.maxX) / 2), y: typeof z0.y === "number" ? z0.y : 64, z: Math.floor((z0.minZ + z0.maxZ) / 2) };
            }
            this.guardPostLoc = guardAnchor
                ? { x: guardAnchor.x, y: guardAnchor.y, z: guardAnchor.z }
                : { x: Math.floor(this.bot.location.x), y: Math.floor(this.bot.location.y), z: Math.floor(this.bot.location.z) };
            this.guardPatrolAngle = 0;
            this.lastGuardNavTick = 0;
        }
        if (this.mode === "hunt") {
            this.huntFilter = String(itemFilter || "all").toLowerCase().trim() || "all";
            this.roamAngle = Math.random() * Math.PI * 2;
        }
        this.idleTicks = 0;
        this.lastMovePos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        this.lastWorkNavTick = 0;
        this.lastRoamNavTick = 0;
        this.lastHuntNavTick = 0;

        if (this.mode === "afk") {
            this.afkLocation = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
            this.modeExpiresTick = Main.currentTick + 24 * 3600 * TicksPerSecond;
        } else if (this.mode === "free" || this.mode === "bodyguard") {
            this.afkLocation = null;
            this.modeExpiresTick = 0;
        } else {
            this.afkLocation = null;
            const isDeepOre = typeof ORE_TARGET_Y[this.mode] === "number" && ORE_TARGET_Y[this.mode] <= 20;
            const minDur = this.playerCommandActive ? 360 : (isDeepOre ? 180 : 30);
            this.modeExpiresTick = Main.currentTick + Math.max(minDur, Math.min(900, Number(durationSeconds) || 240)) * TicksPerSecond;
        }

        if (announce) {
            const extra = (this.mode === "hunt" && this.huntFilter && this.huntFilter !== "all") ? " (" + this.huntFilter + ")" : "";
            this.notify("§5[Ahmad Mode] §d" + this.getBotName() + " §f→ §e" + this.mode + extra);
        }
        return true;
    }

    setPlan(steps, player, fromPlayer = false) {
        const clean = (steps || []).filter((s) => s && s.action && s.action !== "chat").slice(0, 5);
        if (clean.length === 0) return;
        this.playerCommandActive = !!fromPlayer;
        this.playerCommandOwner = fromPlayer ? (player?.name || "Player") : "";
        this.planQueue = clean.map((s) => ({
            action: s.action,
            duration: Math.max(fromPlayer ? 120 : 30, Math.min(600, Number(s.duration) || (fromPlayer ? 240 : 90))),
            item: String(s.item || "all"),
            fromPlayer: !!fromPlayer
        }));
        this.targetPlayer = player || this.targetPlayer;
        if (this.planQueue.length > 1) {
            this.notify("§6[Rencana " + this.getBotName() + "] §e" + this.planQueue.map((s) => s.action).join(" -> "));
        }
        this.advancePlan(false);
    }

    advancePlan(announce = true) {
        if (this.planQueue.length === 0) {
            this.setMode("free", this.targetPlayer, 0, "all", false, false);
            return;
        }
        const next = this.planQueue.shift();
        if (next.action === "come" || next.action === "drop_loot" || next.action === "craft" || next.action === "equip_offhand" || next.action === "drop_junk" || next.action === "set_home") {
            this.setMode(next.action, this.targetPlayer, 5, next.item, false, !!next.fromPlayer);
            system.runTimeout(() => {
                if (this.planQueue.length > 0) this.advancePlan(true);
            }, 30);
            return;
        }
        this.setMode(next.action, this.targetPlayer, next.duration, next.item, announce, !!next.fromPlayer);
    }

    tick() {
        if (!this.isOnline() || this.bootRestorePending) return;
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;
        if (!this.isLocationLoaded(dim, bLoc)) {
            if (!this.standbyUnloadedChunk) {
                this.standbyUnloadedChunk = true;
                console.warn("[RealBotManager] Standby: chunk di X:" + Math.floor(bLoc.x) + " Y:" + Math.floor(bLoc.y) + " Z:" + Math.floor(bLoc.z) + " belum loaded/ticking (menunggu player atau chunk aktif).");
            }
            return;
        }
        if (this.standbyUnloadedChunk) {
            this.standbyUnloadedChunk = false;
            console.warn("[BotInstance] Chunk di X:" + Math.floor(bLoc.x) + " Y:" + Math.floor(bLoc.y) + " Z:" + Math.floor(bLoc.z) + " aktif kembali, melanjutkan aktivitas " + this.getBotName() + ".");
        }

        // FAILSAFE VOID & NETHER ROOF GUARD SEMUA DIMENSI (Overworld, Nether, The End)
        if (this.tickAllDimensionVoidGuard(dim, bLoc)) return;
        // Rekam breadcrumb pijakan aman tiap ~5 blok + pantau sighting player & Live Operator HUD
        this.recordBreadcrumb(dim, bLoc);
        this.tickRecordPlayerSightings();
        this.tickOperatorHud();

        // Rekam jejak path tiap 1 detik (25 langkah terakhir) agar bisa dilihat saat terjadi kematian / debug!
        if (Main.currentTick - this.lastPathLogTick >= 20) {
            this.lastPathLogTick = Main.currentTick;
            const hpNow = Math.round(this.bot.getComponent("minecraft:health")?.currentValue ?? 20);
            const entry = Math.floor(bLoc.x) + "," + Math.floor(bLoc.y) + "," + Math.floor(bLoc.z)
                + "(" + this.mode + "/" + this.lastActionLabel + (this.bot.isInWater ? "/W" : "") + "/HP" + hpNow + ")";
            this.pathHistory.push(entry);
            if (this.pathHistory.length > 25) this.pathHistory.shift();
        }

        if (this.mode !== "free" && this.mode !== "afk" && this.modeExpiresTick > 0 && Main.currentTick >= this.modeExpiresTick) {
            if (this.planQueue.length > 0) this.advancePlan(true);
            else this.setMode("free", this.targetPlayer, 0, "all", false);
        }

        if (Main.currentTick - this.lastTickCheck >= TicksPerSecond) {
            const delta = Main.currentTick - this.lastTickCheck;
            this.lastTickCheck = Main.currentTick;
            if (!this.lastMovePos || dist3(bLoc, this.lastMovePos) >= 1.0 || this.breakingLoc) {
                this.lastMovePos = { x: bLoc.x, y: bLoc.y, z: bLoc.z };
                this.idleTicks = 0;
            } else if (this.mode !== "afk" && this.mode !== "free") {
                this.idleTicks += delta;
                if (this.idleTicks >= 60 * TicksPerSecond) {
                    if (this.playerCommandActive) {
                        // Jika ini tugas langsung dari player -> JANGAN batalkan! Putar arah jelajah dan terus lanjutkan tugas player!
                        this.idleTicks = 0;
                        this.roamAngle += 1.8;
                        this.lastRoamNavTick = 0;
                    } else if (this.planQueue.length > 0) {
                        this.advancePlan(true);
                        return;
                    } else {
                        this.notify("§7[" + this.getBotName() + "] Diam 1 menit, kembali ke mode §2Survival Bebas");
                        this.setMode("free", this.targetPlayer, 0, "all", false, false);
                        return;
                    }
                }
            }
        }

        try { this.tickRageModeSafety(); } catch {}
        try { if (this.tickBodyguardSupport(dim, bLoc)) return; } catch {}
        this.tryAutoEquipArmor();
        this.tryAutoEquipOffhand();
        if (Main.currentTick - this.lastGappleCheckTick >= 200 && !this.eatingFoodId) {
            this.lastGappleCheckTick = Main.currentTick;
            this.ensureStarterGapple(false);
        }
        if (this.tryAutoEat()) return;
        // LEASE / HEARTBEAT WATCHDOG: pastikan flag 20Hz tidak pernah macet selamanya sebelum early-return!
        try { this.checkActiveFlagLeases(dim, bLoc); } catch {}
        if (this.elytraActive || this.skyRiderGhastActive || this.skyRiderMaceDiveActive || this.ghastTravelActive || this.destrGhastActive || this.destrFreefallMaceActive || this.cavalryActive || this.travelHorseActive) {
            this.idleTicks = 0;
            this.areaStuckTicks = 0;
            this.antiLoopTicks = 0;
            return;
        }
        // PRIORITAS WINGMAN UDARA (Happy Ghast 20Hz) & HORSE COMPANION (Follow & Bodyguard) SEBELUM combat darat!
        this.underwaterEscortActive = false;
        if (this.mode === "follow" || this.mode === "bodyguard") {
            const escortP = this.mode === "bodyguard" ? this.getProtectedGuardOwner(dim) : this.targetPlayer;
            if (escortP?.isValid && (!escortP.dimension?.id || escortP.dimension.id === dim.id)) {
                const pInWater = !!escortP.isInWater || this.isDeepUnderwater(dim, escortP.location);
                if (pInWater) {
                    this.underwaterEscortActive = true;
                    if (this.bot.isInWater) {
                        try { this.bot.addEffect("water_breathing", 80, { amplifier: 0, showParticles: false }); } catch {}
                        try { this.bot.addEffect("conduit_power", 80, { amplifier: 0, showParticles: false }); } catch {}
                    }
                }
                const pAirborne = !pInWater && !this.isWaterAtOrBelow(dim, escortP.location)
                    && (!!escortP.isGliding || (!escortP.isOnGround && this.getHeightAboveGround(dim, escortP.location) >= 4.5));
                if (pAirborne) {
                    const dEsc = dist3(bLoc, escortP.location);
                    if (dEsc > 95) {
                        this.teleportToPlayer(escortP);
                        return;
                    }
                    if (this.startGhastTravelTo(dim, bLoc, escortP.location.x, escortP.location.y, escortP.location.z, escortP.name, escortP, false, false)) {
                        return;
                    }
                } else {
                    const pRiding = !!escortP.getComponent("minecraft:riding");
                    const dEsc = dist3(bLoc, escortP.location);
                    if (pRiding && dEsc >= 6.5 && dEsc <= 90 && this.countCloseCrowdHostiles(dim, bLoc, 4.5).count === 0) {
                        if (this.startTravelHorseTo(dim, bLoc, escortP.location.x, escortP.location.z, escortP.name, escortP)) {
                            return;
                        }
                    }
                }
            }
        }
        this.cleanupTempElytraSword();
        if (this.tryAntiSuffocate(dim, bLoc)) return;
        if (this.runGlobalAntiLoopFailsafe(dim, bLoc)) return;
        if (this.tryAquaticCombat(dim, bLoc)) return;
        if (this.tryEscapeWater(dim, bLoc)) return;
        if (this.tryFleeDanger(dim, bLoc)) return;
        if (this.tryDestructiveTick(dim, bLoc)) return;
        if (this.tryEnderDragonCombat(dim, bLoc)) return;
        if (this.tryAvoidWarden(dim, bLoc)) return;

        // WAR / DUEL FOCUS LOCK: selama Team War atau Duel Bot 1v1 aktif -> 100% fokus perang, JANGAN reboisasi/setor chest/berburu domba!
        const inActiveWar = WarManager.isBotInActiveWarOrDuel(this.botId);
        if (!inActiveWar) {
            this.tryAutoCraft();
            this.tryAutoTorch(dim, bLoc);
        }
        if (this.tryAutoCombat()) return;
        if (inActiveWar) {
            const warRival = WarManager.findNearestWarEnemyForBot(this, 160);
            if (warRival?.isValid) {
                const wLoc = warRival.location;
                const wd = Math.hypot(wLoc.x - bLoc.x, wLoc.z - bLoc.z);
                this.lastActionLabel = "WAR_CHASE:" + Math.round(wd) + "m";
                if (wd >= 10 && this.shouldStartSkyRiderCombat(dim, bLoc, warRival, wd, 1)) {
                    if (this.startSkyRiderCombat(dim, bLoc, warRival, true)) return;
                }
                if (!this.navigateSmart(dim, wLoc.x, wLoc.z, wLoc.y, 1.0, false)) {
                    try { this.bot.moveToLocation(wLoc, { speed: 1.0 }); } catch {}
                }
                return;
            }
        }
        // Pastikan status jongkok/Shield mati bersih di luar combat agar Ahmad tidak jongkok/nunduk di Zona Aman!
        if (this.shieldBlockingActive || this.bot.isSneaking) {
            this.setShieldBlocking(false);
        }
        if (this.tryEscapeTrap(dim, bLoc)) return;
        this.runWatchdog(dim, bLoc);
        if (this.tryReturnToWorkAnchor(dim, bLoc)) return;
        if (this.haulConfig && this.tickHaulCoordinator(dim, bLoc)) return;
        if (this.milestoneLoop?.active && this.tickMilestoneCoordinator(dim, bLoc)) return;
        // Jika berganti mode lain saat masih ada sisa dirt pillar -> bersihkan semua pillar dulu sebelum pergi!
        if (this.pillarBlocks.length > 0 && this.mode !== "logging" && this.mode !== "free" && !ORE_TARGETS[this.mode]) {
            if (this.cleanupPillar(dim)) return;
        }

        // AUTO-PROGRESSION MILESTONE + AUTO-COOK + AUTO-PULANG SETOR CHEST RUMAH (saat survival mandiri, bukan perintah khusus player):
        if (Main.currentTick - this.lastProgressCheckTick >= 200) {
            this.lastProgressCheckTick = Main.currentTick;
            const prog = this.getProgressionInfo();
            // Auto-masak daging/ikan mentah jadi steak/daging matang begitu terkumpul >= 6 dan ada furnace/cobble + fuel!
            if (prog.rawFoodStock >= 6) {
                this.tryAutoCookMeat(dim, bLoc, true);
            }
            if (!this.playerCommandActive && !this.haulConfig && !this.milestoneLoop?.active) {
                const inHomeTransit = this.mode === "go_home" || this.mode === "goto" || this.mode === "find_structure"
                    || this.mode === "recover_loot" || this.mode === "store_chest" || this.mode === "smelt_base"
                    || this.mode === "surface" || this.mode === "afk" || this.mode === "follow"
                    || this.mode === "guard_base" || this.mode === "bodyguard";
                const chestsFullCd = Main.currentTick < (this.baseChestsFullUntilTick || 0);
                if (!inHomeTransit && !chestsFullCd && this.homeLocation && prog.usedSlots >= 24) {
                    this.notify("§b[Pulang Setor!] §5" + this.getBotName() + " §ftas penuh (" + prog.usedSlots + "/36) → pulang sendiri ke Base setor chest (tetap simpan barang esensial)!");
                    this.recordEvent("tas penuh -> pulang setor Base");
                    this.startGoHome(this.targetPlayer);
                    return;
                }
                if (this.mode === "mining_iron" && prog.stage === "DIAMOND_AGE" && prog.ironStock >= 16) {
                    this.notify("§b[Naik Tahap!] §5" + this.getBotName() + " §fsudah Full Iron + stok Iron melimpah (" + prog.ironStock + ") → lanjut berburu §bDiamond (Y:-54)§f!");
                    this.recordEvent("lulus Iron -> cari Diamond");
                    this.setMode("mining_diamond", this.targetPlayer, 240, "all", false, false);
                } else if (this.mode === "free" && prog.stage === "FOOD_PREP") {
                    const foodTargets = ["cow", "pig", "sheep", "chicken"];
                    const pickFood = foodTargets[Math.floor(Math.random() * foodTargets.length)];
                    this.notify("§6[Bekal Makanan] §5" + this.getBotName() + " §fmakanan matang sedikit (" + prog.cookedFoodStock + ") → berburu §e" + pickFood + " §flalu masak!");
                    this.recordEvent("cari makanan (" + pickFood + ") -> masak");
                    this.setMode("hunt", this.targetPlayer, 150, pickFood, false, false);
                }
            }
        }

        if (this.mode === "build") {
            this.tickBuildMode(dim, bLoc);
            return;
        }

        if (this.mode === "replant") {
            this.tickReplantMode(dim, bLoc);
            return;
        }

        if (this.mode === "find_structure") {
            this.tickFindStructureMode(dim, bLoc);
            return;
        }

        if (this.mode === "goto") {
            this.tickGotoMode(dim, bLoc);
            return;
        }

        if (this.mode === "go_home") {
            this.tickGoHomeMode(dim, bLoc);
            return;
        }

        if (this.mode === "store_chest") {
            this.tickStoreChestMode(dim, bLoc);
            return;
        }

        if (this.mode === "fetch_chest") {
            this.tickFetchChestMode(dim, bLoc);
            return;
        }

        if (this.mode === "smelt_base") {
            this.tickSmeltBaseMode(dim, bLoc);
            return;
        }

        if (this.mode === "surface") {
            this.tickSurfaceMode(dim, bLoc);
            return;
        }

        if (this.mode === "bodyguard") {
            this.tickBodyguardMode(dim, bLoc);
            return;
        }

        if (this.mode === "guard_base") {
            this.tickGuardBaseMode(dim, bLoc);
            return;
        }

        if (this.mode === "farm") {
            this.tickFarmMode(dim, bLoc);
            return;
        }

        if (this.mode === "recover_loot") {
            this.tickRecoverLootMode(dim, bLoc);
            return;
        }

        // Jika Ahmad sedang di dalam ruangan Zona Aman & mendapat tugas LUAR RUANGAN (mining/logging/hunt/free) -> keluar dulu lewat PINTU rumah sebelum mencari target di luar!
        if (ORE_TARGETS[this.mode] || this.mode === "logging" || this.mode === "hunt" || this.mode === "free") {
            if (this.exitHouseThroughDoor(dim, bLoc)) return;
        }

        if (this.tryAutoManageBag(dim, bLoc)) return;

        if (!this.breakingLoc && this.pillarBlocks.length === 0 && this.mode !== "afk") {
            this.tryAutoReplant(dim, bLoc);
        }

        if (this.mode === "afk") {
            this.lastActionLabel = "afk";
            if (this.afkLocation && dist3(bLoc, this.afkLocation) > 3) {
                try { this.bot.navigateToLocation(this.afkLocation, 0.9); } catch {}
            } else {
                try { this.bot.stopMoving(); } catch {}
            }
            return;
        }

        if (this.mode === "follow") {
            this.lastActionLabel = "follow";
            const p = this.targetPlayer;
            if (!p?.isValid) {
                this.setMode("free", null, 0, "all", false);
                return;
            }
            if (p.dimension?.id && p.dimension.id !== dim.id) {
                this.teleportToPlayer(p);
                return;
            }
            const d = dist3(bLoc, p.location);
            const pRiding = !!p.getComponent("minecraft:riding");
            const hardTpDist = pRiding ? 90 : 65;
            if (d > hardTpDist) {
                this.teleportToPlayer(p);
                return;
            }
            // WINGMAN HAPPY GHAST & HORSE COMPANION (Follow): ikut naik Happy Ghast jika player terbang Elytra, atau berkuda sinkron jika player berkuda/lari jauh!
            if (p.isGliding && this.startGhastTravelTo(dim, bLoc, p.location.x, p.location.y, p.location.z, p.name, p, false, false)) {
                return;
            }
            if (!p.isGliding && (d >= 24 || (pRiding && d >= 6.5)) && this.startTravelHorseTo(dim, bLoc, p.location.x, p.location.z, p.name, p)) {
                return;
            }
            // CO-OP WORK ASSIST (Follow): saat player menebang kayu, menambang ore, panen, atau menggali di dekat bot -> ikut membantu otomatis!
            if (!pRiding && !p.isGliding && d <= 16.5 && this.tryCoopAssistWork(dim, bLoc, p)) {
                return;
            }
            if (d > 4.0) {
                // Jika player jauh di atas (>3 blok) dan ada air terjun dekat -> masuk ke air terjun untuk berenang naik!
                if (p.location.y - bLoc.y >= 3.0) {
                    const wf = this.findUpwardWaterColumn(dim, Math.floor(bLoc.x), Math.floor(bLoc.y), Math.floor(bLoc.z), 7);
                    if (wf && wf.topY >= Math.floor(bLoc.y) + 2) {
                        try {
                            this.bot.moveToLocation({ x: wf.x, y: bLoc.y, z: wf.z }, { speed: 1.0 });
                            this.lastActionLabel = "follow_waterfall";
                            return;
                        } catch {}
                    }
                }
                if (Main.currentTick - this.lastFollowNavTick >= 20) {
                    this.lastFollowNavTick = Main.currentTick;
                    try {
                        this.bot.navigateToEntity(p, 1.0);
                    } catch {}
                }
            } else {
                try {
                    this.bot.stopMoving();
                    this.bot.lookAtEntity(p);
                } catch {}
            }
            return;
        }

        if (this.mode === "logging") {
            const logArr = [...LOG_TYPES];
            const ok = this.workOnBlock(dim, (id) => LOG_TYPES.has(id), ["netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "wooden_axe"], 18, true, logArr);
            if (!ok) {
                const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
                const ref = this.haulConfig?.dropoff || this.homeLocation || null;
                const openSky = this.hasOpenSkyAbove(dim, fx, fy, fz, 96);
                // Jika jatuh ke gua / lubang saat sedang menebang kayu -> GALI TANGGA NAIK ke permukaan hutan dulu, jangan roaming di bawah tanah!
                if (!openSky || (ref && bLoc.y < ref.y - 5 && (this.ascentHeading >= 0 || this.hasTallWallAdjacent(dim, fx, fy, fz)))) {
                    if (this.digStaircaseUp(dim, bLoc, ref?.x ?? null, ref?.z ?? null, ref?.y ?? 64)) return;
                }
                this.roamExplore(bLoc, false);
            }
            return;
        }

        if (this.mode === "keep_player_loot") {
            this.tickPlayerLootKeeper(dim, bLoc);
            return;
        }

        if (this.mode === "find_item") {
            this.tickDynamicItemFind(dim, bLoc);
            return;
        }

        if (!ORE_TARGETS[this.mode]) {
            this.deepMiningActive = false;
        }

        if (ORE_TARGETS[this.mode]) {
            const reqTier = this.getRequiredPickaxeTierForMode(this.mode);
            const curTier = this.getPickaxeTier();

            if (curTier < reqTier) {
                if (curTier < 1) {
                    this.deepMiningActive = false;
                    if (Main.currentTick - this.lastPrereqAnnounceTick > 400) {
                        this.lastPrereqAnnounceTick = Main.currentTick;
                        this.notify("§7[" + this.getBotName() + "] Belum punya Pickaxe -> cari kayu dulu buat bikin §eWooden Pickaxe§7!");
                    }
                    const okWood = this.workOnBlock(dim, (id) => LOG_TYPES.has(id), ["netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "wooden_axe"], 18, true, [...LOG_TYPES]);
                    if (!okWood) this.roamExplore(bLoc, false);
                    return;
                }
                if (reqTier >= 2 && curTier < 2) {
                    if (Main.currentTick - this.lastPrereqAnnounceTick > 400) {
                        this.lastPrereqAnnounceTick = Main.currentTick;
                        this.notify("§7[" + this.getBotName() + "] Butuh §eStone Pickaxe §7untuk " + this.mode + " -> turun cari lapisan batu dulu pakai Wooden Pickaxe!");
                    }
                    const stoneSet = new Set(ORE_TARGETS.mining_stone);
                    const okStone = this.workOnBlock(dim, (id) => stoneSet.has(id), ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe", "stone_pickaxe", "wooden_pickaxe"], 17, false, ORE_TARGETS.mining_stone);
                    if (!okStone) {
                        if (this.digCleanEntryToStone(dim, bLoc)) return;
                        this.roamExplore(bLoc, false);
                    }
                    return;
                }
                if (reqTier >= 3 && curTier < 3) {
                    if (Main.currentTick - this.lastPrereqAnnounceTick > 400) {
                        this.lastPrereqAnnounceTick = Main.currentTick;
                        this.notify("§7[" + this.getBotName() + "] Butuh §eIron Pickaxe §7untuk " + this.mode + " -> cari Iron & Coal dulu!");
                    }
                    const needCoal = this.countItems((id) => id === "minecraft:coal" || id === "minecraft:charcoal") < 1;
                    const subMode = needCoal ? "mining_coal" : "mining_iron";
                    const subArr = ORE_TARGETS[subMode];
                    const subSet = new Set(subArr);
                    const okSub = this.workOnBlock(dim, (id) => subSet.has(id), ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe", "stone_pickaxe"], 17, false, subArr);
                    if (!okSub) {
                        if (!needCoal && this.tickDeepOreMining(dim, bLoc, "mining_iron")) return;
                        this.roamExplore(bLoc, true, true);
                    }
                    return;
                }
            }

            const allowedPicks = reqTier >= 3
                ? ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe"]
                : (reqTier >= 2
                    ? ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe", "stone_pickaxe"]
                    : ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe", "stone_pickaxe", "wooden_pickaxe"]);

            const targetArr = ORE_TARGETS[this.mode];
            const targets = new Set(targetArr);
            const wantDeepCave = this.mode !== "mining_stone";
            const ok = this.workOnBlock(dim, (id) => targets.has(id), allowedPicks, 17, false, targetArr);
            if (!ok) {
                // Jika mining_stone di dataran rumput datar -> turun rapi 1x2 lurus sampai menyentuh batu (TIDAK mengacak dirt permukaan melebar!)
                if (this.mode === "mining_stone" && this.noBlockTicks >= 60) {
                    if (this.digCleanEntryToStone(dim, bLoc)) return;
                }
        // Untuk ore bawah tanah (Iron, Lapis, Gold, Redstone, Diamond, atau Coal/Copper yang lama tak ketemu):
                // Persiapan bekal kayu/stick dulu sebelum turun ke kedalaman agar punya pickaxe cadangan & obor!
                const deepTargetY = ORE_TARGET_Y[this.mode];
                const shouldTunnelDeep = typeof deepTargetY === "number"
                    && (deepTargetY <= 20 || this.noBlockTicks >= 100);
                if (shouldTunnelDeep && deepTargetY <= 20 && !this.deepMiningActive && bLoc.y >= 46 && this.preMinePrepTicks < 300) {
                    const logCnt = this.countItems((id) => LOG_TYPES.has(id));
                    const plankCnt = this.countItems((id) => id.endsWith("_planks"));
                    const stickCnt = this.countItems((id) => id === "minecraft:stick");
                    const woodReserve = logCnt * 4 + plankCnt + Math.floor(stickCnt / 2);
                    if (woodReserve < 8) {
                        this.preMinePrepTicks += 10;
                        if (Main.currentTick - this.lastPreMineAnnounceTick >= 500) {
                            this.lastPreMineAnnounceTick = Main.currentTick;
                            this.notify("§7[Bekal Tambang] §5" + this.getBotName() + " §fambil sedikit kayu dulu sebelum turun ke §eY:" + deepTargetY + " §7(untuk pickaxe cadangan & obor)!");
                        }
                        const okPrepWood = this.workOnBlock(dim, (id) => LOG_TYPES.has(id), ["netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "wooden_axe"], 16, true, [...LOG_TYPES]);
                        if (okPrepWood) return;
                    }
                }
                if (shouldTunnelDeep && this.tickDeepOreMining(dim, bLoc, this.mode)) {
                    return;
                }
                this.roamExplore(bLoc, wantDeepCave, wantDeepCave);
            }
            return;
        }

        if (this.mode === "hunt") {
            const filter = (this.huntFilter || "all").toLowerCase().trim();
            const mappedList = ENTITY_FILTER_MAP[filter] || null;
            const wantsAquatic = filter === "fish" || filter === "ikan" || filter === "cod" || filter === "salmon"
                || filter === "squid" || filter === "cumi" || filter === "glow_squid" || filter === "drowned";
            const allEntities = dim.getEntities({ location: bLoc, maxDistance: 48 });
            let prey = null;
            let bestD = Infinity;
            let bestScore = Infinity;

            for (const e of allEntities) {
                if (!e?.isValid || e.id === this.bot.id) continue;
                if (this.isEntityBlacklisted(e.id)) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "minecraft:item") continue;
                if (Math.abs(e.location.y - bLoc.y) > 12) continue;
                let match = false;
                if (!filter || filter === "all" || filter === "semua") {
                    match = ANIMAL_TYPES.has(e.typeId);
                } else if (mappedList) {
                    match = mappedList.includes(e.typeId);
                } else {
                    match = e.typeId.toLowerCase().includes(filter);
                }
                if (!match) continue;
                const d = dist3(bLoc, e.location);
                // SOFT PRIORITY DRY LAND (0% takut air!): kecuali diminta cari ikan/cumi, beri penalti +35m untuk mob di air agar pilih sapi/domba darat dulu!
                const wetPenalty = (!wantsAquatic && (AQUATIC_TYPES.has(e.typeId) || e.isInWater)) ? 35.0 : 0;
                const sc = d + wetPenalty;
                if (sc < bestScore) { bestScore = sc; bestD = d; prey = e; }
            }

            if (this.tryPickupNearbyItem(dim, bLoc)) return;

            if (prey) {
                const isAquatic = wantsAquatic || AQUATIC_TYPES.has(prey.typeId);
                // Izinkan menyelam dalam di sungai/laut/gua air saat mengejar ikan/cumi/glow_squid (sampai ~8 detik sebelum naik ambil napas!)
                this.divingForPrey = isAquatic && bestD <= 24 && this.submergedTicks < 160;
                this.divePreyEntity = this.divingForPrey ? prey : null;
                if (this.divingForPrey) this.waterEscapeTarget = null;

                if (this.huntTargetId !== prey.id) {
                    this.huntTargetId = prey.id;
                    this.huntStartTick = Main.currentTick;
                    this.huntStartDist = bestD;
                } else if (Main.currentTick - this.huntStartTick > 140) {
                    if (bestD > 3.6 && bestD >= this.huntStartDist - 1.2) {
                        this.blacklistEntity(prey.id, 20);
                        this.huntTargetId = null;
                        this.divingForPrey = false;
                        this.divePreyEntity = null;
                        this.roamExplore(bLoc, isAquatic);
                        return;
                    }
                    this.huntStartTick = Main.currentTick;
                    this.huntStartDist = bestD;
                }

                this.lastActionLabel = (this.divingForPrey ? "dive_hunt:" : "hunt:") + prey.typeId.replace("minecraft:", "") + "(" + Math.round(bestD) + "m)";
                this.selectBestItem(["netherite_sword", "diamond_sword", "iron_sword", "stone_sword", "wooden_sword", "_axe"]);
                try {
                    this.bot.lookAtEntity(prey);
                    if (bestD <= 3.6) {
                        if (Main.currentTick - this.lastCombatTick >= 10) {
                            this.lastCombatTick = Main.currentTick;
                            this.bot.attackEntity(prey);
                        }
                    } else if (bestD <= 20) {
                        if (Main.currentTick - this.lastHuntNavTick >= 10) {
                            this.lastHuntNavTick = Main.currentTick;
                            if (isAquatic || this.bot.isInWater) {
                                if (this.bot.isInWater) {
                                    this.bot.swim();
                                    const dx = prey.location.x - bLoc.x;
                                    const dy = (prey.location.y + 0.3) - (bLoc.y + 0.5);
                                    const dz = prey.location.z - bLoc.z;
                                    const d3 = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
                                    this.pushSwim((dx / d3) * 0.30, Math.max(-0.28, Math.min(0.24, (dy / d3) * 0.30)), (dz / d3) * 0.30);
                                } else {
                                    this.bot.moveToLocation(prey.location, { speed: 1.0 });
                                }
                            } else {
                                this.bot.navigateToEntity(prey, 1.0);
                            }
                        }
                    } else {
                        if (Main.currentTick - this.lastHuntNavTick >= 35) {
                            this.lastHuntNavTick = Main.currentTick;
                            if (!this.navigateSmart(dim, prey.location.x, prey.location.z, bLoc.y, 1.0, isAquatic)) {
                                this.roamExplore(bLoc, isAquatic);
                            }
                        }
                    }
                } catch {}
            } else {
                this.divingForPrey = false;
                this.divePreyEntity = null;
                this.huntTargetId = null;
                // Surface animals do not spawn inside stone caves: climb back to open sky before roaming.
                const fxH = Math.floor(bLoc.x), fyH = Math.floor(bLoc.y), fzH = Math.floor(bLoc.z);
                if (!wantsAquatic && !this.hasOpenSkyAbove(dim, fxH, fyH, fzH, 64)) {
                    if (this.digStaircaseUp(dim, bLoc, this.homeLocation?.x ?? null, this.homeLocation?.z ?? null, 64)) return;
                }
                this.roamExplore(bLoc, wantsAquatic);
            }
            return;
        }
        this.divingForPrey = false;
        this.divePreyEntity = null;

        // Mode free: tebang pohon sekitar jika ada, kalau tidak jelajah santai!
        if (!this.workOnBlock(dim, (id) => LOG_TYPES.has(id), ["netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "wooden_axe"], 16, true, [...LOG_TYPES])) {
            this.roamExplore(bLoc, false);
        }
    }

    // =========================================================================
    // CO-OP SMART ASSIST (Follow & Bodyguard): bantu player menebang kayu, menambang ore, panen, atau menggali!
    // =========================================================================
    recordCoopWorkHint(typeId, loc, dimId) {
        if (!typeId || !loc) return;
        const now = Main.currentTick;
        const low = typeId.toLowerCase();
        const isLog = LOG_TYPES.has(typeId);
        const isOre = low.includes("_ore") || low === "minecraft:ancient_debris"
            || low === "minecraft:raw_iron_block" || low === "minecraft:raw_copper_block" || low === "minecraft:raw_gold_block";
        const isCrop = low === "minecraft:wheat" || low === "minecraft:carrots" || low === "minecraft:potatoes"
            || low === "minecraft:beetroot" || low === "minecraft:melon_block" || low === "minecraft:pumpkin" || low === "minecraft:reeds";
        const isDigBulk = low === "minecraft:stone" || low === "minecraft:deepslate" || low === "minecraft:cobblestone"
            || low === "minecraft:granite" || low === "minecraft:diorite" || low === "minecraft:andesite"
            || low === "minecraft:tuff" || low === "minecraft:netherrack" || low === "minecraft:dirt"
            || low === "minecraft:grass_block" || low === "minecraft:sand" || low === "minecraft:gravel" || low === "minecraft:clay";

        if (isLog) {
            this.coopWorkHint = { kind: "logging", typeId, loc: { x: loc.x, y: loc.y, z: loc.z }, dimId, untilTick: now + 340 };
            return;
        }
        if (isOre) {
            this.coopWorkHint = { kind: "ore", typeId, loc: { x: loc.x, y: loc.y, z: loc.z }, dimId, untilTick: now + 340 };
            return;
        }
        if (isCrop) {
            this.coopWorkHint = { kind: "crop", typeId, loc: { x: loc.x, y: loc.y, z: loc.z }, dimId, untilTick: now + 260 };
            return;
        }
        if (isDigBulk && !this.isPosInSafeZoneOnly(loc, dimId)) {
            if (now - (this.lastCoopDigTick || 0) <= 90) {
                this.coopDigStreak = (this.coopDigStreak || 0) + 1;
            } else {
                this.coopDigStreak = 1;
            }
            this.lastCoopDigTick = now;
            if (this.coopDigStreak >= 2) {
                this.coopWorkHint = { kind: "dig", typeId, loc: { x: loc.x, y: loc.y, z: loc.z }, dimId, untilTick: now + 220 };
            }
        }
    }

    cancelCoopBreakingIfNeeded() {
        if (!this.breakingLoc) return;
        this.breakingLoc = null;
        this.breakingTypeId = null;
        try { this.bot?.stopBreakingBlock(); } catch {}
    }

    tryCoopAssistWork(dim, bLoc, p) {
        if (!p?.isValid) { this.cancelCoopBreakingIfNeeded(); return false; }
        if (this.isAirCombatActive?.() || this.cavalryActive || this.travelGhastActive) {
            this.cancelCoopBreakingIfNeeded();
            return false;
        }
        const now = Main.currentTick;
        let hint = this.coopWorkHint;
        if (hint && (now > hint.untilTick || hint.dimId !== dim.id)) {
            this.coopWorkHint = null;
            hint = null;
        }

        // Deteksi pasif dari tool yang dipegang player (jika mode follow & di luar Zona Aman & jarak dekat <= 9m)
        if (!hint && this.mode === "follow" && dist3(bLoc, p.location) <= 9.5 && !this.isPosInSafeZoneOnly(p.location, dim.id)) {
            try {
                const eq = p.getComponent("minecraft:equippable");
                const handId = (eq?.getEquipment(EquipmentSlot.Mainhand)?.typeId || "").toLowerCase();
                if (handId.endsWith("_axe")) {
                    hint = { kind: "logging", typeId: "", loc: p.location, dimId: dim.id, untilTick: now + 60, passive: true };
                } else if (handId.endsWith("_pickaxe")) {
                    hint = { kind: "ore", typeId: "", loc: p.location, dimId: dim.id, untilTick: now + 60, passive: true };
                }
            } catch {}
        }
        if (!hint) { this.cancelCoopBreakingIfNeeded(); return false; }

        // Jaga jarak dari player: jangan pernah jauh-jauh dari lokasi player (> 15.5m)
        if (dist3(bLoc, p.location) > 15.5) {
            this.cancelCoopBreakingIfNeeded();
            return false;
        }

        const announceCoop = (label) => {
            if (!hint.passive && now - (this.lastCoopNotifyTick || 0) >= 500) {
                this.lastCoopNotifyTick = now;
                this.notify("§a[Co-Op] §5" + this.getBotName() + " §fikut bantu " + label + " bersamamu!");
            }
        };

        if (hint.kind === "logging") {
            const logArr = [...LOG_TYPES];
            const ok = this.workOnBlock(
                dim,
                (id) => LOG_TYPES.has(id),
                ["netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "wooden_axe"],
                hint.passive ? 7 : 10,
                true,
                logArr
            );
            if (ok) {
                this.lastActionLabel = "coop_logging";
                announceCoop("tebang kayu");
                return true;
            }
            return false;
        }

        if (hint.kind === "ore") {
            const allOreIds = [
                ...ORE_TARGETS.mining_coal,
                ...ORE_TARGETS.mining_copper,
                ...ORE_TARGETS.mining_iron,
                ...ORE_TARGETS.mining_gold,
                ...ORE_TARGETS.mining_diamond,
                ...ORE_TARGETS.mining_redstone,
                ...ORE_TARGETS.mining_lapis,
                ...ORE_TARGETS.mining_emerald,
                "minecraft:nether_quartz_ore",
                "minecraft:nether_gold_ore",
                "minecraft:ancient_debris"
            ];
            if (hint.typeId && !allOreIds.includes(hint.typeId)) allOreIds.push(hint.typeId);
            const oreSet = new Set(allOreIds);
            const ok = this.workOnBlock(
                dim,
                (id) => oreSet.has(id) || id.includes("_ore"),
                ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe", "stone_pickaxe", "wooden_pickaxe"],
                hint.passive ? 7 : 10,
                false,
                allOreIds
            );
            if (ok) {
                this.lastActionLabel = "coop_mining";
                announceCoop("tambang ore");
                return true;
            }
            return false;
        }

        if (hint.kind === "crop" && hint.typeId) {
            const ok = this.workOnBlock(
                dim,
                (id) => id === hint.typeId,
                ["netherite_hoe", "diamond_hoe", "iron_hoe"],
                8,
                false,
                [hint.typeId]
            );
            if (ok) {
                this.lastActionLabel = "coop_farm";
                announceCoop("panen");
                return true;
            }
            return false;
        }

        if (hint.kind === "dig" && hint.typeId && !this.isPosInSafeZoneOnly(bLoc, dim.id)) {
            const isShovelBlock = /dirt|grass|sand|gravel|clay/.test(hint.typeId);
            const tools = isShovelBlock
                ? ["netherite_shovel", "diamond_shovel", "iron_shovel", "stone_shovel", "wooden_shovel"]
                : ["netherite_pickaxe", "diamond_pickaxe", "iron_pickaxe", "stone_pickaxe", "wooden_pickaxe"];
            const ok = this.workOnBlock(
                dim,
                (id) => id === hint.typeId,
                tools,
                6,
                false,
                [hint.typeId]
            );
            if (ok) {
                this.lastActionLabel = "coop_dig";
                announceCoop("menggali");
                return true;
            }
        }
        return false;
    }
}

attachBotMixins(BotInstance);

export default BotInstance;

