import { system, world } from "@minecraft/server";

const FACTIONS_PROP = "aaip_factions_v1";

const DEFAULT_FACTION_COLORS = {
    0: "§7",
    1: "§c",
    2: "§9",
    3: "§a",
    4: "§e",
    5: "§5",
    6: "§b",
    7: "§6",
    8: "§d",
    9: "§2",
    10: "§8"
};

const DEFAULT_FACTION_NAMES = {
    0: "Netral",
    1: "Fraksi 1 (Merah)",
    2: "Fraksi 2 (Biru)",
    3: "Fraksi 3 (Hijau)",
    4: "Fraksi 4 (Kuning)",
    5: "Fraksi 5 (Ungu)",
    6: "Fraksi 6 (Cyan)",
    7: "Fraksi 7 (Emas)",
    8: "Fraksi 8 (Pink)",
    9: "Fraksi 9 (Hutan)",
    10: "Fraksi 10 (Bayangan)"
};

class WarManager {
    static init(fleetManager) {
        if (this.initialized) return;
        this.initialized = true;
        this.fleet = fleetManager;
        this.factionNames = { ...DEFAULT_FACTION_NAMES };
        this.playerTeams = {}; // playerName -> 0..10
        this.botTeams = {};    // botId -> 0..10

        // Active 1v1 Bot-vs-Bot Duel
        this.activeDuel = null; // { botAId, botBId, fighting, startedTick }
        // Active Multi-Faction Team War (Team 1..10)
        this.warActive = false;
        this.warKillGoal = 10;
        this.warNoBreak = true;
        this.warScores = {}; // teamId -> kills
        this.warStartedTick = 0;

        this.loadData();

        // Live War Scoreboard ActionBar (tiap 10 tick saat perang aktif)
        system.runInterval(() => {
            try {
                if (this.warActive) {
                    this.tickWarScoreboardHud();
                }
            } catch {}
        }, 10);
    }

    static loadData() {
        try {
            const raw = world.getDynamicProperty(FACTIONS_PROP);
            if (typeof raw === "string" && raw.length > 2) {
                const d = JSON.parse(raw);
                if (d?.factionNames && typeof d.factionNames === "object") {
                    this.factionNames = { ...DEFAULT_FACTION_NAMES, ...d.factionNames };
                }
                if (d?.playerTeams && typeof d.playerTeams === "object") {
                    this.playerTeams = d.playerTeams;
                }
                if (d?.botTeams && typeof d.botTeams === "object") {
                    this.botTeams = d.botTeams;
                }
            }
        } catch {}
    }

    static saveData() {
        try {
            const payload = JSON.stringify({
                factionNames: this.factionNames,
                playerTeams: this.playerTeams,
                botTeams: this.botTeams
            });
            if (payload.length <= 24000) {
                world.setDynamicProperty(FACTIONS_PROP, payload);
            }
        } catch {}
    }

    static clampTeamId(raw) {
        const n = parseInt(String(raw ?? "0"), 10);
        if (!Number.isFinite(n) || n < 0 || n > 10) return 0;
        return n;
    }

    static getTeamColor(teamId) {
        return DEFAULT_FACTION_COLORS[this.clampTeamId(teamId)] || "§7";
    }

    static getTeamName(teamId) {
        const t = this.clampTeamId(teamId);
        return this.factionNames[String(t)] || DEFAULT_FACTION_NAMES[t] || ("Fraksi " + t);
    }

    static getTeamBadge(teamId) {
        const t = this.clampTeamId(teamId);
        if (t === 0) return "§7[Netral]";
        return this.getTeamColor(t) + "[T" + t + ":" + this.getTeamName(t) + "]";
    }

    static setTeamName(teamId, newName, player = null) {
        const t = this.clampTeamId(teamId);
        if (t < 1 || t > 10) {
            player?.sendMessage("§c[Fraksi] Pilih nomor tim 1 sampai 10.");
            return false;
        }
        const clean = String(newName || "").trim().slice(0, 24);
        if (!clean) return false;
        this.factionNames[String(t)] = clean;
        this.saveData();
        world.sendMessage("§e[Fraksi] §fNama Team " + t + " diubah menjadi " + this.getTeamColor(t) + clean + "§f!");
        return true;
    }

    static setBotTeam(botId, teamId, actor = null) {
        const t = this.clampTeamId(teamId);
        const inst = this.fleet?.getBotById?.(botId);
        if (!inst) return false;
        this.botTeams[botId] = t;
        inst.teamId = t;
        this.saveData();
        this.fleet?.saveRoster?.();
        const msg = "§e[Fraksi] §fBot §d" + inst.getBotName() + " §fmasuk ke " + this.getTeamBadge(t);
        if (actor?.isValid) actor.sendMessage(msg);
        else world.sendMessage(msg);
        return true;
    }

    static setPlayerTeam(playerName, teamId, actor = null) {
        const t = this.clampTeamId(teamId);
        const clean = String(playerName || "").trim();
        if (!clean) return false;
        this.playerTeams[clean] = t;
        this.saveData();
        const msg = "§e[Fraksi] §fPlayer §a" + clean + " §fmasuk ke " + this.getTeamBadge(t);
        if (actor?.isValid) actor.sendMessage(msg);
        else world.sendMessage(msg);
        return true;
    }

    static getBotTeam(botId) {
        return this.clampTeamId(this.botTeams?.[botId] ?? 0);
    }

    static getPlayerTeam(playerName) {
        return this.clampTeamId(this.playerTeams?.[playerName] ?? 0);
    }

    // Resolve team 0..10 untuk entity apa pun (BotInstance, Human Player, Mount, atau Ally Drone!)
    static getEntityTeam(entity) {
        if (!entity?.isValid) return 0;
        // 1. Cek apakah entity ini adalah salah satu BotInstance
        const botInst = this.fleet?.getBotByEntityId?.(entity.id);
        if (botInst) return this.clampTeamId(botInst.teamId ?? this.botTeams[botInst.botId] ?? 0);

        // 2. Cek apakah entity ini adalah mount / Ally Drone milik salah satu bot (tag aaip_owner_<botId>)
        try {
            const tags = entity.getTags?.() || [];
            for (const tg of tags) {
                if (tg.startsWith("aaip_owner_")) {
                    const ownerId = tg.slice("aaip_owner_".length);
                    return this.getBotTeam(ownerId);
                }
            }
        } catch {}

        // 3. Human player
        if (entity.typeId === "minecraft:player" && entity.name) {
            return this.getPlayerTeam(entity.name);
        }
        return 0;
    }

    static getEntityOwnerBotId(entity) {
        if (!entity?.isValid) return null;
        const botInst = this.fleet?.getBotByEntityId?.(entity.id);
        if (botInst) return botInst.botId;
        try {
            const tags = entity.getTags?.() || [];
            for (const tg of tags) {
                if (tg.startsWith("aaip_owner_")) return tg.slice("aaip_owner_".length);
            }
        } catch {}
        return null;
    }

    static areAllies(entA, entB) {
        if (!entA?.isValid || !entB?.isValid) return false;
        if (entA.id === entB.id) return true;
        const ownA = this.getEntityOwnerBotId(entA);
        const ownB = this.getEntityOwnerBotId(entB);
        if (ownA && ownB && ownA === ownB) return true;
        // Selama duel 1v1 antar 2 bot ini, mereka MUSUH meski satu tim!
        if (this.isDuelPair(ownA, ownB)) return false;
        const tA = this.getEntityTeam(entA);
        const tB = this.getEntityTeam(entB);
        return tA >= 1 && tA === tB;
    }

    static isDuelPair(botIdA, botIdB) {
        if (!this.activeDuel || !this.activeDuel.fighting || !botIdA || !botIdB) return false;
        return (this.activeDuel.botAId === botIdA && this.activeDuel.botBId === botIdB)
            || (this.activeDuel.botAId === botIdB && this.activeDuel.botBId === botIdA);
    }

    static getDuelOpponentBot(botId) {
        if (!this.activeDuel || !this.activeDuel.fighting || !botId) return null;
        if (this.activeDuel.botAId === botId) return this.fleet?.getBotById?.(this.activeDuel.botBId) || null;
        if (this.activeDuel.botBId === botId) return this.fleet?.getBotById?.(this.activeDuel.botAId) || null;
        return null;
    }

    static areEnemies(entA, entB) {
        if (!entA?.isValid || !entB?.isValid || entA.id === entB.id) return false;
        const ownA = this.getEntityOwnerBotId(entA);
        const ownB = this.getEntityOwnerBotId(entB);
        if (ownA && ownB && ownA === ownB) return false;

        // 1. Bot-vs-Bot 1v1 Duel aktif!
        if (this.isDuelPair(ownA, ownB)) return true;

        // 2. Multi-Faction Team War aktif (Team 1..10 saling lawan beda fraksi!)
        if (this.warActive) {
            const tA = this.getEntityTeam(entA);
            const tB = this.getEntityTeam(entB);
            if (tA >= 1 && tB >= 1 && tA !== tB) return true;
        }
        return false;
    }

    static isWarNoBreakActive() {
        return !!(this.warActive && this.warNoBreak);
    }

    static isBotInActiveWarOrDuel(botId) {
        if (!botId) return false;
        if (this.activeDuel && this.activeDuel.fighting && (this.activeDuel.botAId === botId || this.activeDuel.botBId === botId)) {
            return true;
        }
        if (this.warActive && this.getBotTeam(botId) >= 1) return true;
        return false;
    }

    static findNearestWarEnemyForBot(inst, maxDist = 110) {
        if (!inst?.isOnline?.() || !this.isBotInActiveWarOrDuel(inst.botId)) return null;
        const dim = inst.bot.dimension || overworld;
        const bLoc = inst.bot.location;

        // 1. Jika Duel 1v1 aktif -> langsung kunci lawan duel!
        const duelOpp = this.getDuelOpponentBot(inst.botId);
        if (duelOpp?.isOnline?.() && duelOpp.bot.dimension?.id === dim.id) {
            const hp = duelOpp.bot.getComponent("minecraft:health")?.currentValue ?? 20;
            if (hp > 0) return duelOpp.bot;
        }

        // 2. Jika Team War aktif -> scan SEMUA rival bot & rival player manusia dalam radius 110m (abaikan halangan pohon!)
        if (!this.warActive) return null;
        let best = null;
        let bestD = maxDist;
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || p.id === inst.bot.id) continue;
                if ((p.dimension?.id || "minecraft:overworld") !== (dim.id || "minecraft:overworld")) continue;
                if (!this.areEnemies(inst.bot, p)) continue;
                if (inst.isPlayerCreativeOrSpectator?.(p)) continue;
                const hp = p.getComponent("minecraft:health")?.currentValue ?? 20;
                if (hp <= 0) continue;
                const d = Math.hypot(p.location.x - bLoc.x, p.location.y - bLoc.y, p.location.z - bLoc.z);
                if (d < bestD) { bestD = d; best = p; }
            }
        } catch {}
        return best;
    }

    // =========================================================================
    // 1v1 BOT-VS-BOT DUEL
    // =========================================================================
    static startBotDuel(botA, botB, initiator = null) {
        if (!botA?.isOnline?.() || !botB?.isOnline?.()) {
            initiator?.sendMessage("§c[Duel Bot] Kedua bot harus sedang online/spawn!");
            return false;
        }
        if (botA.botId === botB.botId) {
            initiator?.sendMessage("§c[Duel Bot] Pilih 2 bot yang berbeda!");
            return false;
        }
        if (this.warActive) {
            this.stopTeamWar("Beralih ke Duel 1v1 Bot");
        }

        // Pastikan keduanya siap tempur (jika sedang Peace, naikkan ke Agresif sementara untuk duel)
        if (botA.combatStance === "peace") botA.setCombatStance("agresif", null);
        if (botB.combatStance === "peace") botB.setCombatStance("agresif", null);

        // Dekatkan ke arena jika terlalu jauh (> 35 blok atau beda dimensi)
        const dimA = botA.bot.dimension || overworld;
        const locA = botA.bot.location;
        const dimB = botB.bot.dimension || overworld;
        const locB = botB.bot.location;
        if (dimA.id !== dimB.id || Math.hypot(locA.x - locB.x, locA.z - locB.z) > 35) {
            botB.safeTeleport(dimA, { x: locA.x + 12, y: locA.y, z: locA.z }, { airborneCushion: true, allowUnloaded: true });
        }

        botA.setMode("free", null, 0, "all", false, false);
        botB.setMode("free", null, 0, "all", false, false);
        botA.ensureWarCombatKit?.();
        botB.ensureWarCombatKit?.();
        botA.cleanupAllAllyDrones?.(dimA, "duel_start");
        botB.cleanupAllAllyDrones?.(dimA, "duel_start");

        this.activeDuel = {
            botAId: botA.botId,
            botBId: botB.botId,
            fighting: false,
            startedTick: Main.currentTick
        };

        const nmA = botA.getBotName();
        const nmB = botB.getBotName();
        world.sendMessage("§6⚔ [BOT DUEL 1v1] §d" + nmA + " §f(" + botA.combatStance.toUpperCase() + ") §eVS §b" + nmB + " §f(" + botB.combatStance.toUpperCase() + ")!");
        world.sendMessage("§eDuel dimulai dalam 3... 2... 1...");

        system.runTimeout(() => {
            if (!this.activeDuel || this.activeDuel.botAId !== botA.botId || this.activeDuel.botBId !== botB.botId) return;
            this.activeDuel.fighting = true;
            if (botA.isOnline() && botB.isOnline()) {
                botA.assistTarget = botB.bot;
                botA.assistUntilTick = Main.currentTick + 6000;
                botB.assistTarget = botA.bot;
                botB.assistUntilTick = Main.currentTick + 6000;
                try { (botA.bot.dimension || overworld).playSound("mob.enderdragon.growl", botA.bot.location); } catch {}
                world.sendMessage("§c🔥 [FIGHT!] §d" + nmA + " §fvs §b" + nmB + " §fdimulai!");
            }
        }, 60);
        return true;
    }

    static stopBotDuel(reason = "Dihentikan") {
        if (!this.activeDuel) return false;
        const a = this.fleet?.getBotById?.(this.activeDuel.botAId);
        const b = this.fleet?.getBotById?.(this.activeDuel.botBId);
        this.activeDuel = null;
        for (const inst of [a, b]) {
            if (!inst) continue;
            inst.assistTarget = null;
            inst.assistUntilTick = 0;
            inst.cleanupAllAllyDrones?.(inst.bot?.dimension || overworld, "duel_end");
            if (inst.skyRiderGhastActive) inst.beginSkyRiderLanding("duel_end");
            if (inst.destrGhastActive) inst.stopDestructiveGhast(40, "duel_end");
        }
        world.sendMessage("§e⚔ [BOT DUEL SELESAI] §f" + reason);
        return true;
    }

    // =========================================================================
    // MULTI-FACTION TEAM WAR (TEAM 1 .. TEAM 10)
    // =========================================================================
    static getActiveTeamsSummary() {
        const membersByTeam = {};
        for (const inst of (this.fleet?.getOnlineBots?.() || [])) {
            const t = this.getBotTeam(inst.botId);
            if (t >= 1) {
                if (!membersByTeam[t]) membersByTeam[t] = [];
                membersByTeam[t].push(inst.getBotName() + "(Bot)");
            }
        }
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || this.fleet?.isBotEntity?.(p)) continue;
                const t = this.getPlayerTeam(p.name);
                if (t >= 1) {
                    if (!membersByTeam[t]) membersByTeam[t] = [];
                    membersByTeam[t].push(p.name);
                }
            }
        } catch {}
        return membersByTeam;
    }

    static startTeamWar(killGoal = 10, noBreak = true, initiator = null) {
        const active = this.getActiveTeamsSummary();
        const teamIds = Object.keys(active).map((k) => Number(k)).sort((a, b) => a - b);
        if (teamIds.length < 2) {
            const msg = "§c[Team War] Minimal harus ada 2 Fraksi berbeda (Team 1–10) yang punya anggota online! Gunakan !team <nama> <1-10> dulu.";
            if (initiator?.isValid) initiator.sendMessage(msg);
            else world.sendMessage(msg);
            return false;
        }
        if (this.activeDuel) this.stopBotDuel("Beralih ke Team War");

        this.warActive = true;
        this.warKillGoal = Math.max(0, Math.min(100, Number(killGoal) || 10));
        this.warNoBreak = !!noBreak;
        this.warScores = {};
        this.warStartedTick = Main.currentTick;
        for (const t of teamIds) this.warScores[t] = 0;

        for (const inst of (this.fleet?.getOnlineBots?.() || [])) {
            const t = this.getBotTeam(inst.botId);
            if (t >= 1) {
                if (inst.combatStance === "peace") inst.setCombatStance("agresif", null);
                inst.haulConfig = null;
                if (inst.milestoneLoop?.active) inst.milestoneLoop = null;
                inst.setMode("free", null, 0, "all", false, false);
                inst.ensureWarCombatKit?.();
            }
        }

        const lineup = teamIds.map((t) => this.getTeamBadge(t) + "§7(" + active[t].length + ")").join(" §fVS ");
        const goalStr = this.warKillGoal > 0 ? ("Target " + this.warKillGoal + " Kill") : "Tanpa Batas";
        const blkStr = this.warNoBreak ? "§aArena Aman" : "§cDestroy ON";
        world.sendMessage("§4⚔ [FACTION TEAM WAR DIMULAI!] §f" + lineup + "\n§7Aturan: §e" + goalStr + " §7| " + blkStr);
        return true;
    }

    static stopTeamWar(reason = "Perang dihentikan.") {
        if (!this.warActive) return false;
        const ranked = Object.entries(this.warScores || {})
            .map(([t, sc]) => ({ t: Number(t), sc: Number(sc) || 0 }))
            .sort((a, b) => b.sc - a.sc);
        this.warActive = false;

        for (const inst of (this.fleet?.getOnlineBots?.() || [])) {
            inst.assistTarget = null;
            inst.assistUntilTick = 0;
            inst.cleanupAllAllyDrones?.(inst.bot?.dimension || overworld, "war_end");
            if (inst.skyRiderGhastActive) inst.beginSkyRiderLanding("war_end");
            if (inst.destrGhastActive) inst.stopDestructiveGhast(40, "war_end");
        }
        try {
            for (const p of world.getAllPlayers()) {
                if (p?.isValid && !this.fleet?.isBotEntity?.(p)) {
                    try { p.onScreenDisplay.setActionBar(""); } catch {}
                }
            }
        } catch {}

        const board = ranked.length > 0
            ? ranked.map((r, i) => "#" + (i + 1) + " " + this.getTeamBadge(r.t) + " §e" + r.sc + " kill").join(" §7| ")
            : "0 kill";
        world.sendMessage("§6🏆 [TEAM WAR SELESAI] §f" + reason + "\n§fKlasemen: " + board);
        return true;
    }

    static handleEntityDeath(deadEntity, killerEntity) {
        if (!deadEntity?.isValid) return;

        // 1. Cek Bot-vs-Bot 1v1 Duel
        if (this.activeDuel && this.activeDuel.fighting) {
            const deadBot = this.fleet?.getBotByEntityId?.(deadEntity.id);
            if (deadBot && (deadBot.botId === this.activeDuel.botAId || deadBot.botId === this.activeDuel.botBId)) {
                const winnerId = deadBot.botId === this.activeDuel.botAId ? this.activeDuel.botBId : this.activeDuel.botAId;
                const winner = this.fleet?.getBotById?.(winnerId);
                const winName = winner ? winner.getBotName() : winnerId;
                this.stopBotDuel("§aPemenang: §d" + winName + " §f(menumbangkan §c" + deadBot.getBotName() + "§f)!");
                return;
            }
        }

        // 2. Cek Multi-Faction Team War
        if (this.warActive && deadEntity.typeId === "minecraft:player") {
            const deadTeam = this.getEntityTeam(deadEntity);
            const killerTeam = killerEntity?.isValid ? this.getEntityTeam(killerEntity) : 0;
            if (deadTeam >= 1 && killerTeam >= 1 && killerTeam !== deadTeam) {
                this.warScores[killerTeam] = (this.warScores[killerTeam] || 0) + 1;
                const sc = this.warScores[killerTeam];
                const kName = killerEntity.name || (this.fleet?.getBotById?.(this.getEntityOwnerBotId(killerEntity))?.getBotName?.()) || "Pejuang";
                const vName = deadEntity.name || "Target";
                const goalTag = this.warKillGoal > 0 ? ("/" + this.warKillGoal) : "";
                world.sendMessage(
                    "§4⚔ [WAR] " + this.getTeamColor(killerTeam) + "[T" + killerTeam + "] " + kName
                    + " §fmenumbangkan " + this.getTeamColor(deadTeam) + "[T" + deadTeam + "] " + vName
                    + " §7(Skor T" + killerTeam + ": §e" + sc + goalTag + "§7)"
                );
                if (this.warKillGoal > 0 && sc >= this.warKillGoal) {
                    this.stopTeamWar("§aJUARA: " + this.getTeamBadge(killerTeam) + " §fmencapai §e" + sc + " Kill§f!");
                }
            }
        }
    }

    static tickWarScoreboardHud() {
        const ranked = Object.entries(this.warScores || {})
            .map(([t, sc]) => ({ t: Number(t), sc: Number(sc) || 0 }))
            .sort((a, b) => b.sc - a.sc)
            .slice(0, 5);
        const goalStr = this.warKillGoal > 0 ? (" §7(Goal:" + this.warKillGoal + ")") : "";
        const line = "§4⚔ WAR §7| "
            + ranked.map((r) => this.getTeamColor(r.t) + "T" + r.t + ":" + r.sc).join(" §7vs ")
            + goalStr;
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || this.fleet?.isBotEntity?.(p)) continue;
                try { p.onScreenDisplay.setActionBar(line); } catch {}
            }
        } catch {}
    }

    static formatTeamsChatReport() {
        const active = this.getActiveTeamsSummary();
        const lines = ["§6[Daftar Fraksi Team 1–10]" + (this.warActive ? " §4[WAR AKTIF!]" : " §7[Damai]")];
        let any = false;
        for (let t = 1; t <= 10; t++) {
            const list = active[t];
            if (list && list.length > 0) {
                any = true;
                const sc = this.warActive ? (" §e(" + (this.warScores[t] || 0) + " kill)") : "";
                lines.push(this.getTeamBadge(t) + sc + "§7: §f" + list.join(", "));
            }
        }
        if (!any) {
            lines.push("§7Belum ada anggota di Fraksi 1–10. Gunakan: §e!team <1-10> §7atau §e!team <nama_bot> <1-10>");
        }
        return lines.join("\n");
    }
}

WarManager.initialized = false;
export default WarManager;
