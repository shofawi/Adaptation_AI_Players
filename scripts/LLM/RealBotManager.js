import { GameMode, system, world } from "@minecraft/server";
import * as gametest from "@minecraft/server-gametest";
import { FLEET_CONFIG, LOOP_INTERVALS, STORAGE_KEYS } from "Config";
import { BOT_NAME, initDynamicBlockRegistry } from "LLM/bot/BotConstants";
import BotInstance from "LLM/BotInstance";
import WarManager from "LLM/WarManager";

const ROSTER_PROP = STORAGE_KEYS.roster;
const MAX_BOTS = FLEET_CONFIG.maxBots;

class RealBotManager {
    static init(llmBridge) {
        if (this.initialized) return;
        this.initialized = true;
        this.bridge = llmBridge;
        this.bots = new Map();
        this.spawnedSimBots = new Set();
        this.selectedBotByPlayer = new Map();
        this.lastInteractTick = new Map();

        initDynamicBlockRegistry();
        WarManager.init(this);

        // 1. Muat Roster Multi-Bot dari Dynamic Property (default: bot_1 = Ahmad Raja Kegelapan)
        const roster = this.loadRoster();
        roster.forEach((cfg, idx) => {
            const inst = new BotInstance({ ...cfg, slotIndex: idx }, llmBridge, this);
            this.bots.set(inst.botId, inst);
        });

        // 2. Auto-GC RAM tiap 60 detik + sapu SimulatedPlayer duplikat/orphan lintas seluruh armada
        system.runInterval(() => {
            try {
                const now = Main.currentTick;
                const anyResyncing = this.getAllBots().some((b) => b.resyncInProgress);
                if (!anyResyncing) this.cleanupOrphanSimulatedBots();
                for (const inst of this.bots.values()) {
                    for (const [k, exp] of inst.failedBlocks.entries()) {
                        if (now >= exp) inst.failedBlocks.delete(k);
                    }
                    for (const [k, exp] of inst.failedEntities.entries()) {
                        if (now >= exp) inst.failedEntities.delete(k);
                    }
                    if (inst.pendingReplantSpots.length > 16) {
                        inst.pendingReplantSpots = inst.pendingReplantSpots.slice(-16);
                    }
                }
                if (this.lastInteractTick.size > 32) this.lastInteractTick.clear();
            } catch {}
        }, LOOP_INTERVALS.gcTick);

        // 3. Loop 20Hz (1-tick): penerbangan/aim presisi + STAGGERED 10-tick AI utama (anti lag spike multi-bot!)
        system.runInterval(() => {
            try {
                const tickNow = Main.currentTick;
                for (const inst of this.bots.values()) {
                    if (!inst.isOnline()) continue;
                    inst.tickFast20Hz();
                    if ((tickNow + inst.slotIndex * 2) % LOOP_INTERVALS.aiDecisionMod === 0) {
                        const tStart = Date.now();
                        try {
                            inst.tick();
                        } catch (err) {
                            console.error("[RealBotManager] tick error (" + inst.botId + "):", err, err?.stack || "");
                        } finally {
                            inst.lastTickCostMs = Date.now() - tStart;
                            if (inst.lastTickCostMs > 22) {
                                inst.lowPowerUntilTick = Math.max(inst.lowPowerUntilTick || 0, tickNow + 60);
                            }
                        }
                    }
                }
            } catch {}
        }, LOOP_INTERVALS.fastTick);

        // 4. Loop 5Hz Mothership Ally Drones (tiap 4 tick)
        system.runInterval(() => {
            try {
                for (const inst of this.bots.values()) {
                    if (inst.allyDrones && inst.allyDrones.length > 0) {
                        inst.tickAllyDrones4Tick();
                    }
                }
            } catch {}
        }, LOOP_INTERVALS.allyDroneTick);

        // 5. Loop 10Hz Renang, Kavaleri, Aquatic Trident & Cliff Guard (tiap 2 tick)
        system.runInterval(() => {
            try {
                for (const inst of this.bots.values()) {
                    if (inst.isOnline()) inst.tickMedium2Hz();
                }
            } catch {}
        }, LOOP_INTERVALS.mediumTick);

        // 6. Loop Magic Auto-Heal Creeper (tiap 3 tick, dikelola oleh bot utama)
        system.runInterval(() => {
            try {
                this.getPrimaryBot()?.tickMagicCreeperHeal?.();
            } catch {}
        }, LOOP_INTERVALS.creeperHealTick);

        // 7. Weather tracking
        try {
            world.afterEvents.weatherChange.subscribe((ev) => {
                try {
                    if (ev.dimension === "minecraft:overworld" || ev.dimension === "overworld") {
                        const w = ev.newWeather || (ev.lightning ? "Thunder" : (ev.raining ? "Rain" : "Clear"));
                        for (const inst of this.bots.values()) inst.currentWeather = w;
                    }
                } catch {}
            });
        } catch {}

        // 8. Projectile Hit Block & Entity (Magic projectiles)
        world.afterEvents.projectileHitBlock.subscribe((ev) => {
            try {
                const proj = ev.projectile;
                if (!proj?.isValid || !proj.hasTag("ahmad_magic_proj")) return;
                const ownerBot = this.getPrimaryBot();
                ownerBot?.handleProjectileHitBlock(ev);
            } catch {}
        });

        world.afterEvents.projectileHitEntity.subscribe((ev) => {
            try {
                const proj = ev.projectile;
                if (!proj?.isValid || !proj.hasTag("ahmad_magic_proj")) return;
                const ownerBot = this.getPrimaryBot();
                ownerBot?.handleProjectileHitEntity(ev);
            } catch {}
        });

        // 9. Entity Hurt -> dispatch ke setiap bot aktif
        world.afterEvents.entityHurt.subscribe((ev) => {
            try {
                for (const inst of this.bots.values()) {
                    if (inst.isOnline()) inst.handleEntityHurt(ev);
                }
            } catch {}
        });

        // 10. Entity Die -> WarManager (Duel & Team War scoreboard) + setiap bot aktif
        world.afterEvents.entityDie.subscribe((ev) => {
            try {
                WarManager.handleEntityDeath(ev.deadEntity, ev.damageSource?.damagingEntity);
            } catch {}
            try {
                for (const inst of this.bots.values()) {
                    inst.handleEntityDie(ev);
                }
            } catch {}
        });

        // 11. Explosion Shield (Zona Aman + War No-Break + Magic Auto-Heal)
        try {
            world.beforeEvents.explosion.subscribe((ev) => {
                try {
                    const primary = this.getPrimaryBot();
                    if (!primary) return;
                    const blocks = ev.getImpactedBlocks();
                    if (!blocks || blocks.length === 0) return;
                    const dimId = ev.dimension?.id || "minecraft:overworld";

                    // Jika Team War sedang aktif dengan Arena Aman (warNoBreak=true) -> lindungi 100% blok arena!
                    if (WarManager.isWarNoBreakActive()) {
                        ev.setImpactedBlocks([]);
                        return;
                    }

                    const allowedBlocks = [];
                    let protectedCount = 0;
                    for (const blk of blocks) {
                        if (primary.creeperZoneShield && primary.isPosInSafeZoneOnly(blk.location, dimId)) {
                            protectedCount++;
                        } else {
                            allowedBlocks.push(blk);
                        }
                    }

                    if (protectedCount > 0) {
                        const srcId = (ev.source?.typeId || "ledakan").replace("minecraft:", "");
                        ev.setImpactedBlocks(allowedBlocks);
                        system.run(() => {
                            primary.notify("§a[Zona Aman] §fPerisai rumah menahan ledakan §e" + srcId + " §f(§e" + protectedCount + " blok terlindungi§f)!");
                        });
                    }

                    if (primary.creeperAutoRepair && allowedBlocks.length > 0) {
                        const skipIds = new Set([
                            "minecraft:air", "minecraft:water", "minecraft:flowing_water",
                            "minecraft:lava", "minecraft:flowing_lava", "minecraft:fire",
                            "minecraft:tnt", "minecraft:chest", "minecraft:trapped_chest",
                            "minecraft:barrel", "minecraft:shulker_box"
                        ]);
                        const snaps = [];
                        for (const blk of allowedBlocks) {
                            try {
                                const id = (blk.typeId || "").toLowerCase();
                                if (!id || skipIds.has(id) || id.includes("shulker_box") || id.includes("leaves") || primary.isPassableBlock(blk)) continue;
                                snaps.push({
                                    x: blk.location.x,
                                    y: blk.location.y,
                                    z: blk.location.z,
                                    dimId,
                                    typeId: blk.typeId,
                                    perm: blk.permutation
                                });
                            } catch {}
                        }
                        if (snaps.length > 0) {
                            snaps.sort((a, b) => a.y - b.y);
                            const readyTick = Main.currentTick + 50;
                            system.run(() => {
                                try { primary.enqueueMagicCreeperHeal(snaps, readyTick); } catch {}
                            });
                        }
                    }
                } catch {}
            });
        } catch (err) {
            console.warn("[RealBotManager] explosion hook warn:", err?.message || err);
        }

        // 12. Sneak + Klik Kanan pada BOT MANA SAJA -> langsung pilih & buka menu bot itu!
        world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
            try {
                const inst = this.getBotByEntityId(ev.target?.id);
                if (!inst || !ev.player?.isSneaking) return;
                const last = this.lastInteractTick.get(ev.player.id) || 0;
                if (Main.currentTick - last < 10) return;
                this.lastInteractTick.set(ev.player.id, Main.currentTick);
                ev.cancel = true;
                this.setSelectedBotForPlayer(ev.player, inst.botId);
                system.run(() => inst.openQuickMenu(ev.player));
            } catch {}
        });

        // 12b. Co-Op Smart Assist: saat player menambang ore / menebang kayu / menggali -> bot dalam mode follow / bodyguard ikut membantu!
        if (world.afterEvents?.playerBreakBlock) {
            world.afterEvents.playerBreakBlock.subscribe((ev) => {
                try {
                    const p = ev.player;
                    if (!p?.isValid || this.isBotEntity(p) || this.isBotPlayerName(p.name)) return;
                    const brokenId = ev.brokenBlockPermutation?.type?.id || "";
                    const loc = ev.block?.location;
                    const dimId = ev.dimension?.id || p.dimension?.id || "minecraft:overworld";
                    if (!brokenId || !loc) return;
                    for (const inst of this.bots.values()) {
                        if (!inst.isOnline()) continue;
                        if (inst.mode !== "follow" && inst.mode !== "bodyguard") continue;
                        if (inst.targetPlayer?.id !== p.id) continue;
                        const bDim = inst.bot?.dimension?.id || "minecraft:overworld";
                        if (bDim !== dimId) continue;
                        const bLoc = inst.bot.location;
                        if (Math.hypot(bLoc.x - loc.x, bLoc.z - loc.z) <= 22) {
                            inst.recordCoopWorkHint(brokenId, loc, dimId);
                        }
                    }
                } catch {}
            });
        }

        // 13. Anti-Ghoib BDS 1.26: saat player manusia join, resync staggered semua bot yang online!
        world.afterEvents.playerSpawn.subscribe((ev) => {
            try {
                if (!ev.initialSpawn || !ev.player?.isValid) return;
                if (this.isBotPlayerName(ev.player.name)) return;
                const onlineList = this.getOnlineBots();
                onlineList.forEach((inst, idx) => {
                    const scheduleResync = (delayTicks, attempt = 0) => {
                        system.runTimeout(() => {
                            try {
                                if (!inst.isOnline() || inst.resyncInProgress) return;
                                if (Main.currentTick - (inst.lastVisualResyncTick || 0) < 200) return;
                                const busyMount = inst.isAirCombatActive() || inst.ghastTravelActive
                                    || inst.cavalryActive || inst.travelHorseActive || inst.rageMaceDiveActive || inst.steadyBlinkStrikeActive;
                                if (busyMount) {
                                    if (attempt < 3) scheduleResync(80, attempt + 1);
                                    return;
                                }
                                inst.refreshBotVisualInPlace(null, null, null, "player_join");
                            } catch {}
                        }, delayTicks);
                    };
                    scheduleResync(45 + idx * 25, 0);
                });
            } catch {}
        });

        // 14. Auto-restore seluruh bot di roster secara bertahap setelah server boot
        system.runTimeout(() => {
            try {
                initDynamicBlockRegistry();
                this.cleanupOrphanSimulatedBots();
                const all = this.getAllBots();
                all.forEach((inst, idx) => {
                    system.runTimeout(() => {
                        inst.autoRestoreFromSavedPos();
                    }, idx * 25);
                });
            } catch (err) {
                console.warn("[RealBotManager] boot restore warn:", err);
            }
        }, 60);

        // 15. Autosave posisi & inventory setiap 15 detik untuk SEMUA bot online
        system.runInterval(() => {
            try {
                for (const inst of this.bots.values()) {
                    if (inst.isOnline() && inst.invRestoredAfterBoot && !inst.bootRestorePending) {
                        const l = inst.bot.location;
                        const dimId = inst.bot.dimension?.id || "minecraft:overworld";
                        world.setDynamicProperty(inst.getAutosaveKey(), JSON.stringify({ x: l.x, y: l.y, z: l.z, dimId, mode: inst.mode }));
                        inst.saveInventorySnapshot();
                    }
                }
            } catch {}
        }, 300);

        const hasSpawnFn = typeof gametest.spawnSimulatedPlayer === "function";
        console.warn("[RealBotManager] Multi-Bot Fleet Ready (" + this.bots.size + " bots in roster, spawnSimulatedPlayer=" + hasSpawnFn + ")");
    }

    // =========================================================================
    // ROSTER & MULTI-BOT FLEET MANAGEMENT (TAHAP 1 & 2)
    // =========================================================================
    static loadRoster() {
        try {
            const raw = world.getDynamicProperty(ROSTER_PROP);
            if (typeof raw === "string" && raw.length > 2) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    const clean = parsed.filter((r) => r && r.id && r.name).slice(0, MAX_BOTS);
                    if (clean.length > 0) return clean;
                }
            }
        } catch {}
        return [{ id: "bot_1", name: BOT_NAME, team: 0, autoSpawn: true }];
    }

    static saveRoster() {
        try {
            const arr = this.getAllBots().map((b) => ({
                id: b.botId,
                name: b.getBotName(),
                team: WarManager.getBotTeam(b.botId),
                stance: b.combatStance || "steady",
                autoSpawn: true
            }));
            world.setDynamicProperty(ROSTER_PROP, JSON.stringify(arr));
        } catch {}
    }

    static getAllBots() {
        return this.bots ? [...this.bots.values()] : [];
    }

    static getOnlineBots() {
        return this.getAllBots().filter((b) => b.isOnline());
    }

    static getPrimaryBot() {
        if (!this.bots || this.bots.size === 0) return null;
        return this.bots.get("bot_1") || this.bots.values().next().value || null;
    }

    static getBotById(botId) {
        return this.bots?.get(botId) || null;
    }

    static getBotByEntityId(entityId) {
        if (!entityId || !this.bots) return null;
        for (const inst of this.bots.values()) {
            if (inst.bot?.isValid && inst.bot.id === entityId) return inst;
        }
        return null;
    }

    static getBotByName(query) {
        const q = String(query || "").trim().toLowerCase();
        if (!q || !this.bots) return null;
        const all = this.getAllBots();
        // 1. Exact match
        for (const b of all) {
            if (b.getBotName().toLowerCase() === q || b.botId.toLowerCase() === q) return b;
        }
        // 2. Prefix / first-word match
        for (const b of all) {
            const nm = b.getBotName().toLowerCase();
            const first = nm.split(/\s+/)[0];
            if (nm.startsWith(q) || (first.length >= 2 && (q === first || q.includes(first)))) return b;
        }
        // 3. Substring match
        for (const b of all) {
            if (b.getBotName().toLowerCase().includes(q)) return b;
        }
        return null;
    }

    static isBotEntity(entity) {
        return !!this.getBotByEntityId(entity?.id);
    }

    static isBotPlayerName(name) {
        const low = String(name || "").trim().toLowerCase();
        if (!low) return false;
        if (low === BOT_NAME.toLowerCase() || low.startsWith(BOT_NAME.toLowerCase() + "(")) return true;
        for (const b of this.getAllBots()) {
            const bn = b.getBotName().toLowerCase();
            if (low === bn || low.startsWith(bn + "(")) return true;
        }
        return false;
    }

    static getBotForPlayer(player) {
        if (player?.name && this.selectedBotByPlayer?.has(player.name)) {
            const inst = this.bots.get(this.selectedBotByPlayer.get(player.name));
            if (inst) return inst;
        }
        return this.getPrimaryBot();
    }

    static setSelectedBotForPlayer(player, botId) {
        if (!player?.name || !this.bots?.has(botId)) return false;
        this.selectedBotByPlayer.set(player.name, botId);
        return true;
    }

    static createBot(rawName, opts = {}, player = null) {
        if (this.bots.size >= MAX_BOTS) {
            player?.sendMessage("§c[Multi-Bot] Batas maksimal " + MAX_BOTS + " bot sudah tercapai (demi menjaga TPS server)!");
            return null;
        }
        const cleanName = String(rawName || "").replace(/§./g, "").trim().slice(0, 24);
        if (cleanName.length < 2) {
            player?.sendMessage("§c[Multi-Bot] Nama bot minimal 2 karakter!");
            return null;
        }
        for (const b of this.bots.values()) {
            if (b.getBotName().toLowerCase() === cleanName.toLowerCase()) {
                player?.sendMessage("§c[Multi-Bot] Nama bot '" + cleanName + "' sudah dipakai!");
                return null;
            }
        }
        let nextNum = 2;
        while (this.bots.has("bot_" + nextNum)) nextNum++;
        const botId = "bot_" + nextNum;
        const team = WarManager.clampTeamId(opts.team ?? 0);
        const stance = opts.stance || "steady";

        const inst = new BotInstance({ id: botId, name: cleanName, team, stance, slotIndex: this.bots.size }, this.bridge, this);
        this.bots.set(botId, inst);
        const primaryRef = this.getPrimaryBot();
        if (primaryRef) this.syncSharedZonesFrom(primaryRef);
        if (team >= 1) WarManager.setBotTeam(botId, team, null);
        this.saveRoster();

        if (player?.isValid) {
            this.setSelectedBotForPlayer(player, botId);
            inst.spawnAtPlayer(player);
        } else {
            const primary = this.getPrimaryBot();
            if (primary?.isOnline()) {
                const refDim = primary.bot.dimension || overworld;
                const refLoc = primary.bot.location;
                try {
                    const sp = { dimension: refDim, x: refLoc.x + 2, y: refLoc.y, z: refLoc.z + 2 };
                    inst.bot = gametest.spawnSimulatedPlayer(sp, inst.getBotName(), GameMode.Survival);
                    if (inst.bot) {
                        if (!inst.spawnedSimBots) inst.spawnedSimBots = new Set();
                        inst.spawnedSimBots.add(inst.bot);
                        this.spawnedSimBots.add(inst.bot);
                    }
                    inst.mode = "free";
                    inst.invRestoredAfterBoot = true;
                    inst.bootRestorePending = false;
                    world.setDynamicProperty(inst.getAutosaveKey(), JSON.stringify({ x: sp.x, y: sp.y, z: sp.z, dimId: refDim.id, mode: "free" }));
                    system.runTimeout(() => inst.ensureStarterGapple(true), 5);
                } catch (err) {
                    console.warn("[RealBotManager] createBot console spawn warn:", err);
                }
            }
        }
        world.sendMessage("§a➕ [Multi-Bot] §fBot baru §d" + cleanName + " §7(" + botId + ") " + WarManager.getTeamBadge(team) + " §fberhasil ditambahkan!");
        return inst;
    }

    static syncSharedZonesFrom(sourceInst) {
        if (!sourceInst || !this.bots) return;
        const clonedZones = (sourceInst.safeZones || []).map((z) => ({ ...z }));
        for (const inst of this.bots.values()) {
            if (inst.botId === sourceInst.botId) continue;
            inst.safeZones = clonedZones.map((z) => ({ ...z }));
            inst.noBreakMode = !!sourceInst.noBreakMode;
            inst.creeperZoneShield = !!sourceInst.creeperZoneShield;
            inst.creeperAutoRepair = !!sourceInst.creeperAutoRepair;
            if (!inst.homeLocation && sourceInst.homeLocation) {
                inst.homeLocation = { ...sourceInst.homeLocation };
            }
        }
    }

    static sendAllBotsToSafeZone(zone, player = null, instantTp = false) {
        if (!zone) return 0;
        const online = this.getOnlineBots();
        if (online.length === 0) {
            player?.sendMessage("§e[Zona] Belum ada bot yang aktif.");
            return 0;
        }
        const gx = Math.floor((zone.minX + zone.maxX) / 2);
        const gz = Math.floor((zone.minZ + zone.maxZ) / 2);
        const gy = typeof zone.y === "number" ? zone.y : 64;
        const targetDim = world.getDimension((zone.dimId || "minecraft:overworld").replace("minecraft:", ""));
        const selected = player ? this.getBotForPlayer(player) : this.getPrimaryBot();
        let moved = 0;

        online.forEach((inst, idx) => {
            if (instantTp) {
                try {
                    const ang = (idx / Math.max(1, online.length)) * Math.PI * 2;
                    const ox = idx === 0 ? 0 : Math.cos(ang) * 2.2;
                    const oz = idx === 0 ? 0 : Math.sin(ang) * 2.2;
                    inst.safeTeleport(targetDim, { x: gx + 0.5 + ox, y: gy + 1, z: gz + 0.5 + oz });
                    inst.setMode("free", player, 0, "all", false, false);
                    moved++;
                } catch {}
            } else {
                const isEscort = selected && inst.botId === selected.botId;
                if (inst.startGotoSafeZone(zone, isEscort ? player : null, isEscort)) moved++;
            }
        });

        if (instantTp) {
            world.sendMessage("§a[Zona] §f" + moved + " bot dipindahkan ke §e" + zone.name + " §7(X:" + gx + " Z:" + gz + ").");
        } else {
            world.sendMessage("§b[Zona] §f" + moved + " bot berangkat bersama ke §e" + zone.name + "§f.");
        }
        return moved;
    }

    static renameBot(botOrId, rawNewName, player = null) {
        const inst = typeof botOrId === "string" ? (this.getBotById(botOrId) || this.getBotByName(botOrId)) : botOrId;
        if (!inst) {
            player?.sendMessage("§c[Rename] Bot tidak ditemukan.");
            return false;
        }
        const cleanName = String(rawNewName || "").replace(/§./g, "").trim().slice(0, 24);
        if (cleanName.length < 2) {
            player?.sendMessage("§c[Rename] Nama baru minimal 2 karakter!");
            return false;
        }
        for (const b of this.bots.values()) {
            if (b.botId !== inst.botId && b.getBotName().toLowerCase() === cleanName.toLowerCase()) {
                player?.sendMessage("§c[Rename] Nama '" + cleanName + "' sudah dipakai bot lain!");
                return false;
            }
        }
        const oldName = inst.getBotName();
        inst.botName = cleanName;
        this.saveRoster();
        world.sendMessage("§b✏ [Rename Bot] §7" + oldName + " §f→ §d" + cleanName + "§f!");
        if (inst.isOnline()) {
            inst.refreshBotVisualInPlace(null, null, player, "rename");
        }
        return true;
    }

    static deleteBot(botOrId, player = null) {
        const inst = typeof botOrId === "string" ? (this.getBotById(botOrId) || this.getBotByName(botOrId)) : botOrId;
        if (!inst) {
            player?.sendMessage("§c[Multi-Bot] Bot tidak ditemukan.");
            return false;
        }
        if (inst.botId === "bot_1") {
            player?.sendMessage("§e[Multi-Bot] Bot utama (" + inst.getBotName() + ") tidak bisa dihapus. Gunakan Despawn atau Rename.");
            return false;
        }
        const nm = inst.getBotName();
        if (inst.isOnline()) inst.despawn(null);
        else inst.cleanupAllAllyDrones?.(overworld, "delete");
        try { world.setDynamicProperty(inst.getAutosaveKey(), ""); } catch {}
        this.bots.delete(inst.botId);
        // Re-index slotIndex agar stagger tetap rapi
        let idx = 0;
        for (const b of this.bots.values()) b.slotIndex = idx++;
        for (const [pName, selId] of this.selectedBotByPlayer.entries()) {
            if (selId === inst.botId) this.selectedBotByPlayer.set(pName, "bot_1");
        }
        this.saveRoster();
        world.sendMessage("§c🗑 [Multi-Bot] §fBot §7" + nm + " §ftelah dihapus dari daftar.");
        return true;
    }

    static cleanupOrphanSimulatedBots(extraKeepId = null) {
        let cleaned = 0;
        const activeIds = new Set();
        if (extraKeepId) activeIds.add(extraKeepId);
        for (const inst of this.bots.values()) {
            if (inst.bot?.isValid) activeIds.add(inst.bot.id);
        }

        const primary = this.getPrimaryBot();
        const disconnectFn = (obj) => {
            if (primary?.disconnectBotInstance) return primary.disconnectBotInstance(obj);
            try { if (typeof obj?.disconnect === "function") { obj.disconnect(); return true; } } catch {}
            return false;
        };

        if (this.spawnedSimBots) {
            for (const b of [...this.spawnedSimBots]) {
                try {
                    if (!b?.isValid) {
                        this.spawnedSimBots.delete(b);
                        continue;
                    }
                    if (activeIds.has(b.id)) continue;
                    if (disconnectFn(b)) cleaned++;
                    this.spawnedSimBots.delete(b);
                } catch {
                    this.spawnedSimBots.delete(b);
                }
            }
        }

        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid) continue;
                if (activeIds.has(p.id)) continue;
                if (!this.isBotPlayerName(p.name)) continue;
                if (disconnectFn(p)) cleaned++;
            }
        } catch {}

        if (cleaned > 0) {
            console.warn("[RealBotManager] Cleaned up " + cleaned + " orphan/duplicate SimulatedPlayer(s) across fleet!");
        }
        return cleaned;
    }

    static formatBotsListReport() {
        const all = this.getAllBots();
        const lines = ["§d[Armada Multi-Bot AAIP] §7(" + this.getOnlineBots().length + "/" + all.length + " online, maks " + MAX_BOTS + ")"];
        for (const b of all) {
            const online = b.isOnline();
            const hp = online ? Math.round(b.bot.getComponent("minecraft:health")?.currentValue ?? 20) : 0;
            const st = online ? ("§aON §cHP:" + hp) : "§7OFF";
            const badge = WarManager.getTeamBadge(WarManager.getBotTeam(b.botId));
            lines.push("§f- §d" + b.getBotName() + " §7(" + b.botId + ") | " + st + " §7| §e" + (b.combatStance || "steady").toUpperCase() + " §7| " + badge);
        }
        return lines.join("\n");
    }

    // =========================================================================
    // BACKWARD-COMPATIBILITY PROXIES (100% kompatibel dengan modul lama!)
    // =========================================================================
    static get bot() { return this.getPrimaryBot()?.bot || null; }
    static get mode() { return this.getPrimaryBot()?.mode || "free"; }
    static get lastActionLabel() { return this.getPrimaryBot()?.lastActionLabel || "idle"; }
    static get playerCommandActive() { return !!this.getPrimaryBot()?.playerCommandActive; }
    static get milestoneLoop() { return this.getPrimaryBot()?.milestoneLoop || null; }
    static get planQueue() { return this.getPrimaryBot()?.planQueue || []; }
    static get verboseChatEnabled() { return !!this.getPrimaryBot()?.verboseChatEnabled; }
    static set urgentThinkCallback(cb) {
        const p = this.getPrimaryBot();
        if (p) p.urgentThinkCallback = cb;
    }

    static isOnline() { return !!this.getPrimaryBot()?.isOnline(); }
    static isAirCombatActive() { return !!this.getPrimaryBot()?.isAirCombatActive(); }
    static getBotName() { return this.getPrimaryBot()?.getBotName() || BOT_NAME; }
    static openQuickMenu(player) { return this.getBotForPlayer(player)?.openQuickMenu(player); }
    static spawnAtPlayer(player) { return this.getBotForPlayer(player)?.spawnAtPlayer(player); }
    static despawn(player) { return this.getBotForPlayer(player)?.despawn(player); }
    static dropLoot(player, filter = "all") { return this.getBotForPlayer(player)?.dropLoot(player, filter); }
    static setMode(...args) { return this.getPrimaryBot()?.setMode(...args); }
    static setPlan(...args) { return this.getPrimaryBot()?.setPlan(...args); }
    static setAssistTarget(entity) {
        for (const inst of this.getOnlineBots()) {
            if (!entity?.isValid || inst.isFriendlyEntity?.(entity)) continue;
            if (inst.bot?.dimension?.id === entity.dimension?.id) {
                inst.setAssistTarget(entity);
            }
        }
    }

    static teleportAllBotsTo(targetEntity, actor = null) {
        if (!targetEntity?.isValid) {
            actor?.sendMessage("§c[TP All] Target tujuan tidak valid.");
            return 0;
        }
        const tDim = targetEntity.dimension || overworld;
        const tLoc = targetEntity.location;
        const online = this.getOnlineBots();
        let moved = 0;
        online.forEach((inst, idx) => {
            if (inst.bot?.id === targetEntity.id) return;
            const ang = (idx / Math.max(1, online.length)) * Math.PI * 2;
            const dest = { x: tLoc.x + Math.cos(ang) * 2.6, y: tLoc.y, z: tLoc.z + Math.sin(ang) * 2.6 };
            try {
                if (inst.destrGhastActive) inst.stopDestructiveGhast(0, "tp_all");
                if (inst.skyRiderGhastActive || inst.skyRiderMaceDiveActive) inst.stopSkyRiderGhast(0, "tp_all");
                if (inst.ghastTravelActive) inst.stopGhastTravel(0, "tp_all");
                if (inst.cavalryActive) inst.abortCavalryImmediate(0, "tp_all");
                if (inst.travelHorseActive) inst.stopTravelHorse(0, "tp_all");
                if (inst.safeTeleport(tDim, dest, { allowUnloaded: true, airborneCushion: true })) moved++;
            } catch {}
        });
        const destName = targetEntity.name || targetEntity.typeId;
        world.sendMessage("§a✦ [TP Semua Bot] §fMemindahkan §e" + moved + " bot §fke dekat §a" + destName + "§f!");
        return moved;
    }

    static spawnAllOfflineBotsAt(targetEntity, actor = null) {
        if (!targetEntity?.isValid) return 0;
        let count = 0;
        for (const inst of this.getAllBots()) {
            if (!inst.isOnline()) {
                if (inst.spawnAtPlayer(targetEntity)) count++;
            }
        }
        if (actor?.isValid) actor.sendMessage("§a[Multi-Bot] §fMen-spawn §e" + count + " bot §fyang sebelumnya offline.");
        return count;
    }

    static despawnAllBots(actor = null) {
        let count = 0;
        for (const inst of this.getOnlineBots()) {
            inst.despawn(null);
            count++;
        }
        world.sendMessage("§c[Multi-Bot] §fSemua bot (§e" + count + "§f) telah di-despawn.");
        return count;
    }

    static setAllBotsStance(stance, actor = null) {
        const all = this.getAllBots();
        for (const inst of all) {
            inst.setCombatStance(stance, null);
        }
        this.saveRoster();
        world.sendMessage("§e[Semua Bot] §fMode tempur seluruh armada (§d" + all.length + " bot§f) diubah ke §b" + String(stance).toUpperCase() + "§f!");
        return all.length;
    }

    static setAllBotsMode(action, player = null, durationSeconds = 240, itemFilter = "all") {
        let count = 0;
        for (const inst of this.getOnlineBots()) {
            if (inst.setMode(action, player, durationSeconds, itemFilter, false, !!player)) count++;
        }
        world.sendMessage("§b[Semua Bot] §fMemerintahkan §e" + count + " bot §f→ mode §e" + action + "§f!");
        return count;
    }
    static refreshBotVisualInPlace(...args) {
        let any = false;
        for (const inst of this.getOnlineBots()) {
            if (inst.refreshBotVisualInPlace(...args)) any = true;
        }
        return any;
    }
    static getInventorySummary() { return this.getPrimaryBot()?.getInventorySummary() || "kosong"; }
    static getEnvironmentPerception() { return this.getPrimaryBot()?.getEnvironmentPerception() || ""; }
    static getSpatialMemorySummary(maxItems = 8) { return this.getPrimaryBot()?.getSpatialMemorySummary(maxItems) || ""; }
    static formatSpatialMemoryChatReport() { return this.getPrimaryBot()?.formatSpatialMemoryChatReport() || ""; }
    static getFailsafeStatusSummary() { return this.getPrimaryBot()?.getFailsafeStatusSummary() || ""; }
    static startDynamicItemFind(...args) { return this.getPrimaryBot()?.startDynamicItemFind(...args); }
    static rememberCustomPoi(...args) { return this.getPrimaryBot()?.rememberCustomPoi(...args); }
    static forgetMemoryByName(...args) { return this.getPrimaryBot()?.forgetMemoryByName(...args); }
    static goToNamedMemory(...args) { return this.getPrimaryBot()?.goToNamedMemory(...args); }
    static startPlayerLootKeeper(...args) { return this.getPrimaryBot()?.startPlayerLootKeeper(...args); }
    static toggleOperatorHud(player) { return this.getBotForPlayer(player)?.toggleOperatorHud(player); }
    static isLowPowerMode() { return !!this.getPrimaryBot()?.isLowPowerMode(); }
    static isSubsystemTripped(name) { return !!this.getPrimaryBot()?.isSubsystemTripped(name); }
    static recordSubsystemFailure(name, reason) { return this.getPrimaryBot()?.recordSubsystemFailure(name, reason); }
    static recordSubsystemSuccess(name) { return this.getPrimaryBot()?.recordSubsystemSuccess(name); }
}

RealBotManager.initialized = false;
export default RealBotManager;
