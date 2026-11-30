import { TicksPerSecond, world } from "@minecraft/server";
import { dist3 } from "LLM/bot/BotConstants";

const LOOT_KEEPER_PROP = "ahmad_loot_keeper_enabled";
const HUD_SUBSCRIBERS_PROP = "aaip_hud_players";

export const PlayerCompanion = {
    initPlayerCompanion() {
        this.keptLootJob = null;
        this.lastFocusPingTick = 0;
        this.lastFocusTargetId = "";
        this.hudSubscribers = new Set();
        try {
            const savedLk = world.getDynamicProperty(LOOT_KEEPER_PROP);
            this.lootKeeperEnabled = typeof savedLk === "boolean" ? savedLk : true;
        } catch {
            this.lootKeeperEnabled = true;
        }
        try {
            const rawHud = world.getDynamicProperty(HUD_SUBSCRIBERS_PROP);
            if (typeof rawHud === "string" && rawHud.length > 2) {
                const arr = JSON.parse(rawHud);
                if (Array.isArray(arr)) {
                    for (const nm of arr) if (nm) this.hudSubscribers.add(String(nm));
                }
            }
        } catch {}
    },

    setLootKeeperEnabled(enabled, player = null) {
        this.lootKeeperEnabled = !!enabled;
        try { world.setDynamicProperty(LOOT_KEEPER_PROP, this.lootKeeperEnabled); } catch {}
        this.sendFeedback(
            "§6[Loot-Keeper] §fAmankan barang player yang mati otomatis: " + (this.lootKeeperEnabled ? "§a[ON]" : "§c[OFF]"),
            player
        );
        return this.lootKeeperEnabled;
    },

    toggleOperatorHud(player) {
        if (!player?.isValid) return false;
        if (!this.hudSubscribers) this.hudSubscribers = new Set();
        const nm = player.name;
        let nowOn = false;
        if (this.hudSubscribers.has(nm)) {
            this.hudSubscribers.delete(nm);
            nowOn = false;
            try { player.onScreenDisplay.setActionBar(""); } catch {}
        } else {
            this.hudSubscribers.add(nm);
            nowOn = true;
        }
        try {
            world.setDynamicProperty(HUD_SUBSCRIBERS_PROP, JSON.stringify([...this.hudSubscribers].slice(-12)));
        } catch {}
        player.sendMessage("§b[Live HUD] §fMonitor ActionBar Ahmad: " + (nowOn ? "§a[ON]" : "§c[OFF]"));
        return nowOn;
    },

    tickOperatorHud() {
        if (!this.hudSubscribers || this.hudSubscribers.size === 0) return;
        let line = "§5Ahmad §7| §cOFFLINE";
        if (this.isOnline()) {
            const hp = Math.round(this.bot.getComponent("minecraft:health")?.currentValue ?? 20);
            const tps = typeof this.estimatedTps === "number" ? this.estimatedTps.toFixed(1) : "20.0";
            const tpsCol = Number(tps) >= 17 ? "§a" : (Number(tps) >= 14 ? "§e" : "§c");
            const drones = Array.isArray(this.allyDrones) ? this.allyDrones.length : 0;
            const airLbl = this.destrGhastActive
                ? "§4Dreadnought"
                : (this.skyRiderGhastActive ? "§bSky-Rider" : (this.cavalryActive ? "§6Cavalry" : ("§f" + (this.mode || "free"))));
            const act = String(this.lastActionLabel || "idle").slice(0, 22);
            line = "§5Ahmad §7| §cHP " + hp + " §7| " + airLbl
                + " §7| §dDrone:" + drones
                + " §7| " + tpsCol + "TPS:" + tps
                + " §7| §e" + act;
        }
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || !this.hudSubscribers.has(p.name)) continue;
                try { p.onScreenDisplay.setActionBar(line); } catch {}
            }
        } catch {}
    },

    // FOCUS-FIRE SQUAD PING: saat player yang dikawal memukul/memanah mob -> Ahmad & Drone langsung kunci target yang sama!
    onHumanPlayerHitTarget(attacker, victim) {
        if (!this.isOnline() || !attacker?.isValid || !victim?.isValid) return;
        if (this.combatStance === "peace") return;
        if (attacker.name === this.getBotName() || victim.id === this.bot.id) return;
        if (victim.typeId === "minecraft:player" || victim.typeId === "gm1_sky:aip") return;
        if (victim.hasTag?.("ahmad_ally_drone") || victim.hasTag?.("ahmad_skyrider_ghast")
            || victim.hasTag?.("ahmad_destr_ghast") || victim.hasTag?.("ahmad_travel_ghast")) return;

        const dim = this.bot.dimension || overworld;
        if ((attacker.dimension?.id || "minecraft:overworld") !== (dim.id || "minecraft:overworld")) return;
        const dPlayer = dist3(this.bot.location, attacker.location);
        const isEscort = (this.mode === "bodyguard" || this.mode === "follow")
            && (this.bodyguardOwnerName === attacker.name || this.targetPlayer?.name === attacker.name);
        if (!isEscort && dPlayer > 28) return;
        if (dist3(this.bot.location, victim.location) > 42) return;

        this.assistTarget = victim;
        this.assistUntilTick = Main.currentTick + 240;
        this.guardPriorityThreat = victim;
        this.guardPriorityUntilTick = Main.currentTick + 240;
        this.failedEntities?.delete?.(victim.id);

        // Arahkan semua Mothership Ally Drone untuk Focus-Fire target yang sama!
        if (typeof this.notifyDronesWindLift === "function") {
            this.notifyDronesWindLift([victim]);
        }

        if (Main.currentTick - (this.lastFocusPingTick || 0) >= 120 || this.lastFocusTargetId !== victim.id) {
            this.lastFocusPingTick = Main.currentTick;
            this.lastFocusTargetId = victim.id;
            const mobName = victim.typeId.replace("minecraft:", "");
            this.notify("§e🎯 [Focus-Fire] §5" + this.getBotName() + " §f& Drone mengunci §c" + mobName + " §ftarget §a" + attacker.name + "§f!");
        }
    },

    // PLAYER DEATH LOOT-KEEPER: amankan barang drop player yang mati sebelum despawn 5 menit!
    onHumanPlayerDied(deadPlayer, cause = "") {
        if (!deadPlayer?.isValid || deadPlayer.name === this.getBotName()) return;
        if (this.terminatorTargetPlayerName && this.terminatorTargetPlayerName.toLowerCase() === deadPlayer.name.toLowerCase()) return;

        const dDim = deadPlayer.dimension || overworld;
        const dLoc = deadPlayer.location;
        if (!dLoc) return;
        const ix = Math.floor(dLoc.x), iy = Math.floor(dLoc.y), iz = Math.floor(dLoc.z);

        // 1. Rekam ke Spatial World Memory v2
        try {
            this.recordPlayerDeathMemory?.(deadPlayer.name, dDim.id, dLoc, cause);
        } catch {}

        if (!this.isOnline()) return;
        const botDimId = this.bot.dimension?.id || "minecraft:overworld";
        const sameDim = (dDim.id || "minecraft:overworld") === botDimId;
        const dist = sameDim ? dist3(this.bot.location, dLoc) : 999;

        if (!this.lootKeeperEnabled || cause === "void" || !sameDim || dist > 180) {
            this.notify("§6🧠 [Memori Kematian] §5" + this.getBotName() + " §fmencatat TKP §e" + deadPlayer.name + " §fdi §aX:" + ix + " Y:" + iy + " Z:" + iz + "§f.");
            return;
        }

        const autoDispatch = this.mode === "bodyguard" || this.mode === "follow" || this.mode === "free";
        if (autoDispatch) {
            this.startPlayerLootKeeper(deadPlayer.name, dDim.id, { x: ix, y: iy, z: iz }, this.mode);
        } else {
            this.notify("§6🛡 [Loot-Keeper] §fTKP §e" + deadPlayer.name + " §fdicatat di §aX:" + ix + " Y:" + iy + " Z:" + iz + "§f. Ketik §e!amankan §funtuk suruh Ahmad ambilkan barangmu!");
        }
    },

    startPlayerLootKeeper(ownerName, dimId = null, pos = null, returnMode = null) {
        if (!this.isOnline()) return false;
        let targetPos = pos;
        let targetDimId = dimId || this.bot.dimension?.id || "minecraft:overworld";

        if (!targetPos && this.playerMemory && this.playerMemory[ownerName]?.lastDeath) {
            const ld = this.playerMemory[ownerName].lastDeath;
            targetPos = { x: ld.x, y: ld.y, z: ld.z };
            targetDimId = ld.d === "ne" ? "minecraft:nether" : (ld.d === "en" ? "minecraft:the_end" : "minecraft:overworld");
        }
        if (!targetPos) {
            this.notify("§7[Loot-Keeper] Belum ada catatan lokasi kematian untuk §e" + ownerName + "§7.");
            return false;
        }

        // Rekam snapshot jumlah item tas Ahmad SEBELUM memungut barang player agar cuma mengembalikan barang baru!
        const beforeCounts = {};
        try {
            const c = this.bot.getComponent("minecraft:inventory")?.container;
            if (c) {
                for (let i = 0; i < c.size; i++) {
                    const it = c.getItem(i);
                    if (!it) continue;
                    beforeCounts[it.typeId] = (beforeCounts[it.typeId] || 0) + (it.amount || 1);
                }
            }
        } catch {}

        this.keptLootJob = {
            ownerName,
            dimId: targetDimId,
            pos: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
            phase: "goto_death",
            arrivedTick: 0,
            startedTick: Main.currentTick,
            beforeCounts,
            returnMode: returnMode || (this.mode === "keep_player_loot" ? "free" : this.mode)
        };
        this.mode = "keep_player_loot";
        this.modeExpiresTick = Main.currentTick + 360 * TicksPerSecond;
        this.notify("§6🛡 [Loot-Keeper] §5" + this.getBotName() + " §fmeluncur mengamankan barang §e" + ownerName + " §fdi §aX:" + targetPos.x + " Y:" + targetPos.y + " Z:" + targetPos.z + "§f!");
        return true;
    },

    tickPlayerLootKeeper(dim, bLoc) {
        const job = this.keptLootJob;
        if (!job) {
            this.setMode("free", this.targetPlayer, 0, "all", false, false);
            return true;
        }
        if (Main.currentTick - job.startedTick > 300 * TicksPerSecond) {
            this.keptLootJob = null;
            this.setMode(job.returnMode || "free", this.targetPlayer, 0, "all", false, false);
            return true;
        }

        // FASE 1: MENUJU TKP KEMATIAN PLAYER & PUNGUT SEMUA DROP!
        if (job.phase === "goto_death") {
            const dSpot = Math.hypot(bLoc.x - job.pos.x, bLoc.z - job.pos.z);
            this.lastActionLabel = "loot_keep:" + Math.round(dSpot) + "m";
            if (dSpot > 12) {
                if (dSpot > 38 && this.hasOpenSkyAbove(dim, Math.floor(bLoc.x), Math.floor(bLoc.y) + 1, Math.floor(bLoc.z), 12)) {
                    if (this.startGhastTravelTo(dim, bLoc, job.pos.x, job.pos.y + 8, job.pos.z, "TKP " + job.ownerName, null, false, false)) {
                        return true;
                    }
                }
                this.navigateSmart(dim, job.pos.x, job.pos.z, job.pos.y, 1.0, false);
                return true;
            }
            job.phase = "collect";
            job.arrivedTick = Main.currentTick;
        }

        // FASE 2: PUNGUT SEMUA ITEM DROP DI TKP (maks 12 detik setelah bersih)
        if (job.phase === "collect") {
            this.lastActionLabel = "loot_collect";
            let nearestDrop = null;
            let bestD = Infinity;
            try {
                for (const ent of dim.getEntities({ type: "minecraft:item", location: bLoc, maxDistance: 20 })) {
                    if (!ent?.isValid) continue;
                    const d = dist3(bLoc, ent.location);
                    if (d < bestD) { bestD = d; nearestDrop = ent; }
                }
            } catch {}
            if (nearestDrop && Main.currentTick - job.arrivedTick < 320) {
                try { this.bot.moveToLocation(nearestDrop.location, { speed: 1.0 }); } catch {}
                return true;
            }
            job.phase = "return_to_owner";
            this.notify("§a🎒 [Loot-Keeper] §5" + this.getBotName() + " §fselesai mengamankan drop di TKP — membawa balik ke §e" + job.ownerName + "§f!");
        }

        // FASE 3: ANTAR & SERAHKAN BARANG BARU KE PLAYER SETELAH RESPAWN!
        if (job.phase === "return_to_owner") {
            const owner = this.findOnlineHumanPlayer(job.ownerName);
            if (!owner?.isValid) {
                this.lastActionLabel = "loot_wait_owner";
                return true;
            }
            const oHp = owner.getComponent("minecraft:health")?.currentValue ?? 20;
            if (oHp <= 0) return true;
            if ((owner.dimension?.id || "minecraft:overworld") !== (dim.id || "minecraft:overworld")) {
                this.lastActionLabel = "loot_wait_dim";
                return true;
            }
            const dOwn = dist3(bLoc, owner.location);
            this.lastActionLabel = "loot_return:" + Math.round(dOwn) + "m";
            if (dOwn > 4.5) {
                if (dOwn > 45 && this.hasOpenSkyAbove(dim, Math.floor(bLoc.x), Math.floor(bLoc.y) + 1, Math.floor(bLoc.z), 12)) {
                    if (this.startGhastTravelTo(dim, bLoc, owner.location.x, owner.location.y + 8, owner.location.z, owner.name, owner, false, false)) {
                        return true;
                    }
                }
                this.navigateSmart(dim, owner.location.x, owner.location.z, owner.location.y, 1.0, false);
                return true;
            }

            // Serahkan selisih barang yang tadi dipungut di TKP ke kaki player!
            let returnedStacks = 0;
            try {
                const c = this.bot.getComponent("minecraft:inventory")?.container;
                const before = job.beforeCounts || {};
                const curTotals = {};
                if (c) {
                    for (let i = 0; i < c.size; i++) {
                        const it = c.getItem(i);
                        if (!it) continue;
                        curTotals[it.typeId] = (curTotals[it.typeId] || 0) + (it.amount || 1);
                    }
                    const toGive = {};
                    for (const [tid, amt] of Object.entries(curTotals)) {
                        const extra = amt - (before[tid] || 0);
                        if (extra > 0) toGive[tid] = extra;
                    }
                    for (let i = 0; i < c.size; i++) {
                        const it = c.getItem(i);
                        if (!it) continue;
                        const need = toGive[it.typeId] || 0;
                        if (need <= 0) continue;
                        const take = Math.min(it.amount, need);
                        toGive[it.typeId] -= take;
                        try {
                            const dropStack = it.clone();
                            dropStack.amount = take;
                            dim.spawnItem(dropStack, { x: owner.location.x, y: owner.location.y + 0.6, z: owner.location.z });
                            if (take >= it.amount) c.setItem(i, undefined);
                            else { it.amount -= take; c.setItem(i, it); }
                            returnedStacks++;
                        } catch {}
                    }
                }
            } catch {}

            this.notify("§a✅ [Loot-Keeper] §5" + this.getBotName() + " §fmengembalikan §e" + returnedStacks + " stack barang §fmilik §a" + owner.name + "§f!");
            const nextMode = job.returnMode || "free";
            this.keptLootJob = null;
            this.setMode(nextMode, owner, 0, "all", false, nextMode === "bodyguard" || nextMode === "follow");
            return true;
        }
        return true;
    }
};
