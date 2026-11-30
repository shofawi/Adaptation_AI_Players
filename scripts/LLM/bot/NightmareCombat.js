// NightmareCombat: Nightmare Dreadnought Happy Ghast, Wither spear joust, Dead Boom crash, and Freefall Mace Meteor.
import { GameMode, system, world } from "@minecraft/server";
import { HOSTILE_TYPES, NEUTRAL_UNPROVOKED, dist3 } from "LLM/bot/BotConstants";

const DESTR_GHAST_TAG = "ahmad_destr_ghast";

export const NightmareCombat = {
    cleanupStrayDestrGhasts(dim = null) {
        const dUse = dim || this.bot?.dimension || overworld;
        const myTag = this.getEntityTag("destr_ghast");
        try {
            for (const e of dUse.getEntities({ tags: [myTag] })) {
                if (!e?.isValid) continue;
                if (this.destrGhastActive && this.destrGhast?.isValid && e.id === this.destrGhast.id) continue;
                try { e.getComponent("minecraft:rideable")?.ejectRiders(); } catch {}
                try { e.remove(); } catch {}
            }
        } catch {}
    },

    stopDestructiveGhast(cooldownTicks = 80, reason = "done") {
        if (!this.destrGhastActive && !this.destrGhast && !this.destrFreefallMaceActive) return;
        const dim = this.bot?.dimension || overworld;
        const ghast = this.destrGhast;
        const trackedHumans = this.destrTrackedHumans;
        this.destrGhastActive = false;
        this.destrGhast = null;
        this.destrGhastPhase = null;
        this.destrTarget = null;
        this.destrTrackedHumans = null;
        this.destrFreefallMaceActive = false;
        this.destrMaceDropTarget = null;
        this.destrGhastCooldownUntilTick = Main.currentTick + cooldownTicks;
        this.elytraDestructiveMode = false;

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
                    for (const r of (rideable?.getRiders?.() || [])) {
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
        this.cleanupRageMace();
        try {
            const curRot = this.bot?.getRotation?.();
            if (curRot) this.bot.setRotation({ x: 0, y: curRot.y || 0 });
        } catch {}
        try { this.bot?.addEffect("slow_falling", 60, { amplifier: 0, showParticles: false }); } catch {}
        try { this.bot?.stopMoving(); } catch {}
    },

    setDestructiveModeEnabled(enabled, commander = null) {
        this.destructiveModeEnabled = !!enabled;
        try { world.setDynamicProperty("ahmad_destructive_mode", this.destructiveModeEnabled); } catch {}
        if (this.destructiveModeEnabled) {
            if (commander?.isValid && !this.terminatorDuelMode) {
                this.destructiveCommanderName = commander.name;
            }
            if (this.isAirCombatActive() && !this.elytraDestructiveMode) {
                this.abortElytraImmediate(10);
            }
            this.sendFeedback(
                "§c[MODE: NIGHTMARE] §f" + this.getBotName() + " §cAKTIF (DREADNOUGHT HAPPY GHAST)! "
                + "§7Netral ke player lain kecuali menyerang Ahmad / yang dilindungi"
                + (this.destructiveCommanderName ? (" §a| Melindungi: " + this.destructiveCommanderName) : ""),
                commander
            );
        } else {
            this.terminatorTargetPlayerName = "";
            this.terminatorDuelMode = false;
            this.destructiveCommanderName = "";
            this.rescuePlayerName = "";
            if (this.destrGhastActive) {
                this.destrGhastPhase = "destr_landing";
                this.destrGhastPhaseStartTick = Main.currentTick;
            }
            if (this.isAirCombatActive() && this.elytraDestructiveMode) {
                this.beginElytraLanding("destructive_off");
            }
            this.sendFeedback("§e[MODE: NIGHTMARE] §f" + this.getBotName() + " dimatikan.", commander);
        }
        return this.destructiveModeEnabled;
    },

    setSafePlayerMode(enabled, player = null) {
        this.safePlayerMode = !!enabled;
        try { world.setDynamicProperty("ahmad_safe_player", this.safePlayerMode); } catch {}
        this.sendFeedback(
            "§a[SAFE PLAYER] §5" + this.getBotName() + " §fmode Anti-Friendly-Fire Player: "
            + (this.safePlayerMode ? "§aAKTIF (ON — aman untuk semua player)" : "§cNONAKTIF (OFF — bebas serang player non-commander)"),
            player
        );
        return this.safePlayerMode;
    },

    stopTerminatorDuel(player = null) {
        const hadTarget = !!this.terminatorTargetPlayerName || this.terminatorDuelMode;
        this.terminatorTargetPlayerName = "";
        this.terminatorDuelMode = false;
        this.rescuePlayerName = "";
        if (this.destrGhastActive) {
            this.destrGhastPhase = "destr_landing";
            this.destrGhastPhaseStartTick = Main.currentTick;
        }
        if (this.isAirCombatActive() && this.elytraDestructiveMode) {
            this.beginElytraLanding("duel_stop");
        }
        if (hadTarget || player) {
            this.sendFeedback("§a[DAMAI] §5" + this.getBotName() + " §fmenghentikan perburuan & duel!", player);
        }
        return true;
    },

    isPlayerCreativeOrSpectator(p) {
        if (!p?.isValid) return true;
        try {
            const gm = p.getGameMode();
            return gm === GameMode.Creative || gm === GameMode.Spectator;
        } catch {
            return false;
        }
    },

    findOnlineHumanPlayer(query) {
        const q = String(query || "").trim().toLowerCase();
        const players = [];
        try {
            for (const p of world.getAllPlayers()) {
                if (!p?.isValid || p.id === this.bot?.id) continue;
                players.push(p);
            }
        } catch {}
        if (!q) return null;
        for (const p of players) {
            if (p.name.toLowerCase() === q) return p;
        }
        for (const p of players) {
            if (p.name.toLowerCase().includes(q)) return p;
        }
        return null;
    },

    isCommanderProtected(entity) {
        if (!entity?.isValid || entity.typeId !== "minecraft:player") return false;
        if (entity.name === this.terminatorTargetPlayerName) return false;
        if (this.terminatorDuelMode) return false;
        // NIGHTMARE RULE: HANYA player pemberi perintah / yang sedang dikawal yang dilindungi mutlak!
        if (this.rescuePlayerName && entity.name === this.rescuePlayerName) return true;
        if (this.destructiveCommanderName && entity.name === this.destructiveCommanderName) return true;
        if (this.bodyguardOwnerName && entity.name === this.bodyguardOwnerName) return true;
        if (this.safePlayerMode && this.combatStance !== "nightmare") return true;
        return false;
    },

    // Cek apakah ada player yang HARUS dilindungi dekat lokasi ledakan (commander, player yg ditolong, atau semua player jika Safe Player ON!)
    isAnyProtectedPlayerNear(dim, pos, minDist = 8.5) {
        try {
            for (const p of dim.getEntities({ type: "minecraft:player", location: pos, maxDistance: minDist })) {
                if (!p?.isValid || p.id === this.bot?.id) continue;
                if (this.isCommanderProtected(p)) return true;
            }
        } catch {}
        return false;
    },

    // HEROIC RESCUE ("ahmad tolong aku" / "ahmad bantu aku"):
    // Muncul heroik dari atas langit (Sky-TP Jet Entry) jika openSky -> langsung bombardir semua ancaman di sekitar player sambil 100% melindungi player!
    startHeroicRescue(player) {
        if (!this.isOnline() || !player?.isValid) return false;
        const pDim = player.dimension || overworld;
        const pLoc = player.location;

        this.rescuePlayerName = player.name;
        this.destructiveCommanderName = player.name;
        this.terminatorTargetPlayerName = "";
        this.terminatorDuelMode = false;
        this.targetPlayer = player;
        this.playerCommandActive = true;
        this.playerCommandOwner = player.name;
        this.elytraCooldownUntilTick = 0;

        // Cari ancaman paling berbahaya di sekitar player yang minta tolong (radius 34m: Warden/Wither/Ravager/Creeper/Zombie/dll.)
        let bestThreat = null;
        let bestScore = Infinity;
        let threatCount = 0;
        try {
            const ents = pDim.getEntities({ location: pLoc, maxDistance: 34 });
            for (const e of ents) {
                if (!e?.isValid || e.id === this.bot.id || e.id === player.id) continue;
                if (e.typeId === "minecraft:player" || e.typeId === "gm1_sky:aip") continue;
                const isBoss = e.typeId === "minecraft:warden" || e.typeId === "minecraft:wither";
                if (!isBoss && !HOSTILE_TYPES.has(e.typeId)) continue;
                if (NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                threatCount++;
                const dP = dist3(pLoc, e.location);
                const prio = isBoss ? -16 : (e.typeId === "minecraft:creeper" || e.typeId === "minecraft:ravager" ? -6 : 0);
                const sc = dP + prio;
                if (sc < bestScore) { bestScore = sc; bestThreat = e; }
            }
        } catch {}

        const px = Math.floor(pLoc.x), py = Math.floor(pLoc.y), pz = Math.floor(pLoc.z);
        const openSky = this.hasOpenSkyAbove(pDim, px, py + 1, pz, 15) || this.getCeilingClearanceAbove(pDim, px, py + 1, pz, 20) >= 14;

        if (bestThreat) {
            const isBossThreat = bestThreat.typeId === "minecraft:warden" || bestThreat.typeId === "minecraft:wither";
            const useDestrJet = !!this.destructiveModeEnabled;
            const useNormalElytra = !useDestrJet && openSky && (this.elytraCombatEnabled || (isBossThreat && this.wardenEmergencyFlight));

            this.sendFeedback(
                "§6[HEROIC RESCUE!] §5" + this.getBotName() + " §fdatang menyelamatkan §a" + player.name
                + " §fdari §c" + threatCount + " ancaman§f!"
                + (useDestrJet ? " §4(Dreadnought Ghast)" : (useNormalElytra ? " §b(Sky-Rider Ghast)" : " §e(Darat/Kavaleri)")),
                player
            );
            this.setMode("bodyguard", player, 300, "all", false, true);
            this.destructiveCommanderName = player.name;
            this.rescuePlayerName = player.name;

            // 1. HANYA jalankan Dreadnought jika Mode Destructive BENAR-BENAR ON!
            if (useDestrJet && openSky) {
                if (this.launchDestructiveJetOnTarget(bestThreat, true)) {
                    return true;
                }
            }

            // 2. Jika Mode Destructive OFF tapi Sky-Rider / Darurat Boss ON & openSky -> Sky-TP Heroic pakai Sky-Rider Happy Ghast (0% TNT/ledakan blok!)
            if (useNormalElytra) {
                const skySpot = this.findSkyJetEntrySpot(pDim, bestThreat.location);
                try {
                    try { this.bot.addEffect("slow_falling", 50, { amplifier: 0, showParticles: false }); } catch {}
                    try { this.bot.addEffect("resistance", 60, { amplifier: 4, showParticles: false }); } catch {}
                    this.safeTeleport(pDim, skySpot, { allowMidAir: true, allowUnloaded: true });
                    try { pDim.playSound("ambient.weather.thunder", skySpot); } catch {}
                    try { pDim.playSound("breeze_wind_charge.burst", skySpot); } catch {}
                } catch {}
                const okFly = this.startSkyRiderCombat(pDim, this.bot.location, bestThreat, isBossThreat);
                if (okFly) {
                    return true;
                }
            }

            // 3. Jika Destructive & Elytra sama-sama OFF (atau gua/bawah atap) -> hadir heroik di darat dekat player & lawan pakai Kavaleri/Spear/Pedang/Busur!
            const spot = this.findTacticalPerimeterSpot(pDim, pLoc, 5) || { x: pLoc.x + 2, y: pLoc.y, z: pLoc.z + 2 };
            try {
                this.bot.teleport(spot, { dimension: pDim });
                try { pDim.playSound("ambient.weather.thunder", spot); } catch {}
                try { pDim.spawnParticle("minecraft:totem_particle", { x: spot.x, y: spot.y + 1, z: spot.z }); } catch {}
            } catch {}
            this.setAssistTarget(bestThreat);
            return true;
        }

        // Tidak ada monster sekitar -> tetap datang heroik meluncur dari langit (100% kebal fall damage!) mendampingi player!
        this.sendFeedback("§6[HEROIC RESCUE!] §5" + this.getBotName() + " §fhadir di sisi §a" + player.name + "§f! Area aman — siap mengawal ketat!", player);
        this.setMode("bodyguard", player, 300, "all", false, true);
        this.destructiveCommanderName = player.name;
        this.rescuePlayerName = player.name;
        if (openSky && dist3(this.bot.location, pLoc) > 16) {
            const skySpot = this.findSkyJetEntrySpot(pDim, pLoc);
            try {
                try { this.bot.addEffect("slow_falling", 140, { amplifier: 0, showParticles: false }); } catch {}
                try { this.bot.addEffect("resistance", 80, { amplifier: 4, showParticles: false }); } catch {}
                this.safeTeleport(pDim, skySpot, { allowMidAir: true, allowUnloaded: true });
                try { pDim.playSound("ambient.weather.thunder", skySpot); } catch {}
                try { pDim.spawnParticle("minecraft:totem_particle", skySpot); } catch {}
            } catch {}
            this.ghastCooldownUntilTick = 0;
            this.startGhastTravelTo(pDim, this.bot.location, pLoc.x, pLoc.y, pLoc.z, player.name, player, false, true);
        } else {
            this.teleportToPlayer(player);
        }
        return true;
    },

    // Perintah chat/menu: "bunuh <player>" atau "ayo kita duel"
    startTerminatorKillPlayer(targetQuery, commander = null, isDuel = false) {
        if (!this.isOnline()) return false;
        let targetP = isDuel ? commander : this.findOnlineHumanPlayer(targetQuery);
        if (!targetP?.isValid) {
            world.sendMessage("§e[Destructive] §5" + this.getBotName() + " §ftidak menemukan player §c" + (targetQuery || "?") + " §fyang sedang online.");
            return false;
        }
        if (targetP.id === this.bot.id) {
            world.sendMessage("§5<" + this.getBotName() + "> §fMasa aku disuruh meledakkan diriku sendiri?!");
            return false;
        }
        if (this.isPlayerCreativeOrSpectator(targetP)) {
            world.sendMessage("§5<" + this.getBotName() + "> §fHalah, §e" + targetP.name + " §flagi §bCreative Mode§f, males ah gak mempan diledakin! Suruh ganti Survival dulu baru lawan aku!");
            return false;
        }

        const isNightmareStance = this.combatStance === "nightmare";
        this.terminatorTargetPlayerName = targetP.name;
        this.terminatorDuelMode = !!isDuel;
        this.destructiveCommanderName = isDuel ? "" : (commander?.name || "");
        this.rescuePlayerName = "";
        this.elytraCooldownUntilTick = 0;

        // Only activate Dreadnought Happy Ghast if the bot is actually in NIGHTMARE stance!
        // In STEADY / AGRESIF / PEACE, duel 1v1 using normal combat skills without leaking destructiveModeEnabled!
        if (!isNightmareStance) {
            this.destructiveModeEnabled = false;
            try { world.setDynamicProperty("ahmad_destructive_mode", false); } catch {}
            this.assistTarget = targetP;
            this.assistUntilTick = Main.currentTick + 2400;
            this.failedEntities.delete(targetP.id);
            const stanceTag = (this.combatStance || "steady").toUpperCase();
            if (isDuel) {
                this.sendFeedback("§e[DUEL " + stanceTag + "!] §5" + this.getBotName() + " §fmenerima tantangan duel §a" + targetP.name + " §fdengan skill combat biasa (tanpa Dreadnought)!", commander);
            } else {
                this.sendFeedback("§e[BURU " + stanceTag + "!] §5" + this.getBotName() + " §fmengejar §c" + targetP.name + " §fdengan skill combat " + stanceTag + "!", commander);
            }
            return true;
        }

        this.destructiveModeEnabled = true;
        try { world.setDynamicProperty("ahmad_destructive_mode", true); } catch {}

        if (isDuel) {
            this.sendFeedback("§4[DUEL NIGHTMARE!] §5" + this.getBotName() + " §cMENERIMA TANTANGAN DUEL §e" + targetP.name + "§c! Bersiaplah dari langit!", commander);
        } else {
            this.sendFeedback(
                "§4[TARGET DIKUNCI!] §5" + this.getBotName() + " §cmemburu §e" + targetP.name + " §cdengan Mode NIGHTMARE Dreadnought Happy Ghast!"
                + (this.destructiveCommanderName ? (" §a(Melindungi " + this.destructiveCommanderName + ")") : ""),
                commander
            );
        }
        this.launchDestructiveJetOnTarget(targetP, true);
        return true;
    },

    // Mode basmi semua mob (melindungi player pemberi perintah!)
    startDestructiveMobPurge(commander = null) {
        if (!this.isOnline()) return false;
        this.terminatorTargetPlayerName = "";
        this.terminatorDuelMode = false;
        this.destructiveCommanderName = commander?.name || "";
        this.rescuePlayerName = commander?.name || "";
        this.destructiveModeEnabled = true;
        try { world.setDynamicProperty("ahmad_destructive_mode", true); } catch {}
        this.elytraCooldownUntilTick = 0;
        this.sendFeedback(
            "§4[BASMI MOB NIGHTMARE!] §5" + this.getBotName() + " §cmengaktifkan Dreadnought Happy Ghast untuk menyapu semua mob!"
            + (this.destructiveCommanderName ? (" §a(Melindungi " + this.destructiveCommanderName + ")") : ""),
            commander
        );
        const dim = this.bot.dimension || overworld;
        const t = this.pickDestructiveTarget(dim, this.bot.location, true);
        if (t) this.launchDestructiveJetOnTarget(t, true);
        return true;
    },

    // Pilih target destruktif: 1) Locked player target -> 2) Non-creative non-protected player -> 3) Semua mob musuh & boss!
    pickDestructiveTarget(dim, bLoc, mobsOnly = false) {
        if (!mobsOnly && this.terminatorTargetPlayerName) {
            const locked = this.findOnlineHumanPlayer(this.terminatorTargetPlayerName);
            if (!locked?.isValid) {
                this.notify("§a[Destructive] §fTarget §e" + this.terminatorTargetPlayerName + " §fsudah offline/hilang.");
                this.terminatorTargetPlayerName = "";
                this.terminatorDuelMode = false;
            } else if (this.isPlayerCreativeOrSpectator(locked)) {
                world.sendMessage("§5<" + this.getBotName() + "> §fHalah §e" + locked.name + " §fpindah ke §bCreative Mode§f, males ah! Perburuan dihentikan.");
                this.terminatorTargetPlayerName = "";
                this.terminatorDuelMode = false;
                if (this.isAirCombatActive() && this.elytraDestructiveMode) {
                    this.beginElytraLanding("creative_skip");
                }
                return null;
            } else {
                const hp = locked.getComponent("minecraft:health")?.currentValue ?? 20;
                if (hp > 0) return locked;
            }
        }

        const rescueActive = !!this.rescuePlayerName;
        if (!this.destructiveModeEnabled && !rescueActive) return null;

        // Jika sedang Heroic Rescue -> fokuskan scan ancaman di sekitar player yang ditolong dulu!
        let scanCenter = bLoc;
        if (rescueActive) {
            const rp = this.findOnlineHumanPlayer(this.rescuePlayerName);
            if (rp?.isValid && (rp.dimension?.id || "minecraft:overworld") === (dim.id || "minecraft:overworld")) {
                scanCenter = rp.location;
            }
        }

        // 2. NIGHTMARE RULE: NETRAL ke player lain selama tidak menyerang Ahmad / player yang dilindungi!
        // Player hanya diburu jika sudah terkunci di terminatorTargetPlayerName (karena memukul Ahmad/player yang dilindungi, atau Duel/Buru eksplisit).

        // 3. THE END PRIORITY: destroy all End Crystals first, then lock onto the Ender Dragon!
        if (dim?.id === "minecraft:the_end") {
            let bestCrystal = null;
            let bestCD = Infinity;
            for (const cType of ["minecraft:ender_crystal", "minecraft:end_crystal"]) {
                try {
                    for (const cr of dim.getEntities({ type: cType, location: scanCenter, maxDistance: 85 })) {
                        if (!cr?.isValid) continue;
                        const dc = dist3(scanCenter, cr.location);
                        if (dc < bestCD) { bestCD = dc; bestCrystal = cr; }
                    }
                } catch {}
            }
            if (bestCrystal) return bestCrystal;
            try {
                for (const dr of dim.getEntities({ type: "minecraft:ender_dragon", location: scanCenter, maxDistance: 96 })) {
                    if (dr?.isValid) return dr;
                }
            } catch {}
        }

        // 4. Cari semua mob musuh & boss dalam radius 38m (WAJIB selantai |dy| <= 12 & terlihat/open-sky -> 0% TP ke gua bawah tanah!)
        let bestM = null;
        let bestScore = Infinity;
        try {
            const ents = dim.getEntities({ location: scanCenter, maxDistance: 38 });
            for (const e of ents) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (this.isFriendlyEntity?.(e)) continue;
                const isRival = !!this.isEnemyEntity?.(e);
                if (e.typeId === "minecraft:player") {
                    if (!isRival || this.isPlayerCreativeOrSpectator(e)) continue;
                } else if (e.typeId === "gm1_sky:aip") {
                    continue;
                }
                const isBoss = this.isDynamicBossEntity(e);
                if (!isRival && !isBoss && !this.isDynamicHostileEntity(e, true)) continue;
                if (!isRival && NEUTRAL_UNPROVOKED.has(e.typeId) && e.id !== this.assistTarget?.id) continue;
                if (this.isEntityBlacklisted(e.id)) continue;
                const dy = Math.abs(e.location.y - scanCenter.y);
                const d = dist3(scanCenter, e.location);
                if (dy > 12 && !isBoss && !isRival) continue;
                const ex = Math.floor(e.location.x), ey = Math.floor(e.location.y), ez = Math.floor(e.location.z);
                const visibleOrSky = isRival || d <= 5.0 || this.hasLineOfSightToEntity(dim, scanCenter, e) || this.hasOpenSkyAbove(dim, ex, ey + 1, ez, 12);
                if (!visibleOrSky) continue;
                const prio = isRival ? -22 : (isBoss ? -14 : (e.typeId === "minecraft:ravager" || e.typeId === "minecraft:creeper" ? -5 : 0));
                const sc = d + dy * 0.5 + prio;
                if (sc < bestScore) { bestScore = sc; bestM = e; }
            }
        } catch {}
        return bestM;
    },

    // Cari titik Sky-TP Jet Tempur: 16-19 blok serong dari target & +18 blok di ATAS langit (bukan di dekat muka musuh!)
    findSkyJetEntrySpot(dim, tLoc) {
        const angles = [0, 0.9, 1.8, 2.7, 3.6, 4.5, 5.4];
        const startIdx = Math.floor(Math.random() * angles.length);
        for (let i = 0; i < angles.length; i++) {
            const ang = angles[(startIdx + i) % angles.length];
            const distH = 17.0;
            const sx = Math.floor(tLoc.x + Math.cos(ang) * distH) + 0.5;
            const sz = Math.floor(tLoc.z + Math.sin(ang) * distH) + 0.5;
            const sy = Math.min(235, Math.max(tLoc.y + 18, this.getGroundYAt(dim, sx, sz, tLoc.y) + 16));
            try {
                const b0 = dim.getBlock({ x: Math.floor(sx), y: Math.floor(sy), z: Math.floor(sz) });
                const b1 = dim.getBlock({ x: Math.floor(sx), y: Math.floor(sy) + 1, z: Math.floor(sz) });
                if ((!b0 || b0.isAir) && (!b1 || b1.isAir)) {
                    return { x: sx, y: sy, z: sz };
                }
            } catch {}
        }
        return { x: tLoc.x + 16, y: Math.min(235, tLoc.y + 18), z: tLoc.z };
    },

    // Cari titik darat taktis di sekitar target (radius default 12m; untuk rescue gua 5m)
    findTacticalPerimeterSpot(dim, tLoc, radius = 12) {
        for (let a = 0; a < 8; a++) {
            const ang = (a * Math.PI) / 4;
            const rx = Math.floor(tLoc.x + Math.cos(ang) * radius);
            const rz = Math.floor(tLoc.z + Math.sin(ang) * radius);
            const gy = this.findGroundY(dim, rx, rz, Math.floor(tLoc.y), false);
            if (gy !== null && Math.abs(gy - tLoc.y) <= 6) {
                return { x: rx + 0.5, y: gy, z: rz + 0.5 };
            }
        }
        return null;
    },

    // Lepas landas DREADNOUGHT HAPPY GHAST (Open Sky & Gua Raksasa Ancient City; Indoor gua sempit otomatis pakai Mode Adaptif Darat!)
    launchDestructiveJetOnTarget(target, allowSkyTp = false) {
        if (!this.isOnline() || !target?.isValid) return false;
        if (this.destrGhastActive || this.destrFreefallMaceActive) return true;
        if (Main.currentTick < (this.destrGhastCooldownUntilTick || 0)) return false;
        const tDim = target.dimension || overworld;
        const tLoc = target.location;
        const sameDim = (this.bot.dimension?.id || "minecraft:overworld") === (tDim.id || "minecraft:overworld");
        const curDist = sameDim ? dist3(this.bot.location, tLoc) : 999;

        // Deep underwater targets/bot: stay in aggressive Underwater Combat instead of trying to spawn a Happy Ghast on the ocean floor.
        if ((sameDim && this.bot.isInWater && this.isDeepUnderwater(tDim, this.bot.location))
            || (target.isInWater && this.isDeepUnderwater(tDim, tLoc))) {
            return false;
        }

        const targetArena = this.classifyCombatArena3D(tDim, tLoc);
        const bCur = this.bot.location;
        const myArena = sameDim ? this.classifyCombatArena3D(tDim, bCur) : { canFly: true, ceilClear: 26 };
        const myCanTakeoff = !sameDim || myArena.canFly || curDist > 45;
        const canFlyOver = targetArena.canFly && myCanTakeoff;

        if (!canFlyOver) {
            // Gua sempit (indoor, plafon < 18): JANGAN panggil Happy Ghast -> pakai Mode Adaptif Indoor!
            if (allowSkyTp && (!sameDim || (target.typeId === "minecraft:player" && curDist > 45))) {
                const spot = this.findTacticalPerimeterSpot(tDim, tLoc, 10);
                if (spot) {
                    try {
                        this.bot.teleport(spot, { dimension: tDim });
                        try { tDim.playSound("mob.endermen.portal", spot); } catch {}
                    } catch {}
                }
            }
            return false;
        }

        if (this.ghastTravelActive) this.stopGhastTravel(0, "destr_override");
        if (this.travelHorseActive) this.stopTravelHorse(20, "destr_override");
        if (this.cavalryActive) this.abortCavalryImmediate(20, "destr_override");
        if (this.isAirCombatActive()) this.abortElytraImmediate(10);

        this.cancelRangedDraw();
        this.setShieldBlocking(false);
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        try { this.bot.removeEffect("slow_falling"); } catch {}
        try { this.bot.addEffect("resistance", 80, { amplifier: 3, showParticles: false }); } catch {}

        const didSkyTp = allowSkyTp && (!sameDim || curDist > 45);
        if (didSkyTp) {
            const skySpot = this.findSkyJetEntrySpot(tDim, tLoc);
            try {
                this.bot.teleport(skySpot, { dimension: tDim });
                try { tDim.playSound("ambient.weather.thunder", skySpot); } catch {}
                try { tDim.spawnParticle("minecraft:huge_explosion_emitter", skySpot); } catch {}
            } catch {}
        }

        const bNow = this.bot.location;
        // Verify bot's own takeoff space when launching locally (prevents launch/fail loop when bot is indoors while target is outdoors).
        if (!didSkyTp) {
            const myArena = this.classifyCombatArena3D(tDim, bNow);
            if (!myArena.canFly) {
                this.destrGhastCooldownUntilTick = Main.currentTick + 80;
                return false;
            }
        }

        this.destrGhastActive = true;
        this.destrGhast = null;
        this.destrTarget = target;
        this.destrTrackedHumans = new Map();
        this.destrArenaInfo = targetArena;
        this.destrOrbitAngle = Math.atan2(bNow.z - tLoc.z, bNow.x - tLoc.x);
        this.destrOrbitDir = 1;
        this.destrJetSubMode = "orbit";
        this.destrSubModeStartTick = Main.currentTick;
        this.destrGhastPhaseStartTick = Main.currentTick;
        this.destrLastSkullTick = 0;
        this.destrLastGatlingTick = 0;
        this.destrGatlingBurstLeft = 6;
        this.destrLastTntTick = 0;
        this.destrTntDroppedInRun = 0;
        this.destrNextBombRunTick = Main.currentTick + 75;
        this.destrNextMaceDropTick = Main.currentTick + 240;
        this.destrEvasiveUntilTick = 0;
        this.ghastKinVel = null;
        this.ghastLastYaw = this.normalizeYawDeg(Math.atan2(-(tLoc.x - bNow.x), tLoc.z - bNow.z) * (180 / Math.PI));

        if (didSkyTp) {
            const gSpawn = { x: bNow.x, y: Math.min(305, Math.max(-50, bNow.y - 1.2)), z: bNow.z };
            const ghast = this.spawnHarnessedHappyGhast(tDim, gSpawn, {
                tag: this.getEntityTag("destr_ghast"),
                baseTag: DESTR_GHAST_TAG,
                harnessId: "minecraft:red_harness",
                nameTag: "§cDreadnought " + this.getBotName(),
                combatVulnerable: true
            });
            if (!ghast) {
                this.destrGhastActive = false;
                this.destrGhastCooldownUntilTick = Main.currentTick + 120;
                return false;
            }
            this.destrGhast = ghast;
            this.destrGhastPhase = "destr_mounting";
            this.lastActionLabel = "dreadnought_sky_entry";
            return true;
        }

        // Lepas landas sinematik: Lompat + Wind Charge Burst ke atas -> Summon Dreadnought Happy Ghast (Red Harness)!
        this.destrGhastPhase = "destr_launch";
        this.lastActionLabel = "dreadnought_launch";
        try {
            this.bot.jump();
            this.bot.applyKnockback({ x: 0, z: 0 }, 0.78);
            try { tDim.playSound("breeze_wind_charge.burst", bNow); } catch {
                try { tDim.playSound("wind_charge.burst", bNow); } catch {}
            }
            try { tDim.spawnParticle("minecraft:wind_explosion_emitter", { x: bNow.x, y: bNow.y + 0.2, z: bNow.z }); } catch {}
        } catch {}
        return true;
    },

    // SKY COUNTERMEASURE: manuver geser tajam + Wind Charge Flare saat Ghast / Ahmad terkena serangan udara/panah/Sonic Boom!
    triggerDestrSkyCountermeasure(dim, pos) {
        if (!this.destrGhastActive || !dim || !pos) return;
        const now = Main.currentTick;
        if (now - (this.lastDestrCounterTick || 0) < 30) return;
        this.lastDestrCounterTick = now;
        this.destrOrbitDir = (this.destrOrbitDir || 1) * -1;
        this.destrEvasiveUntilTick = now + 24;
        try {
            try { dim.playSound("breeze_wind_charge.burst", pos); } catch {
                try { dim.playSound("wind_charge.burst", pos); } catch {}
            }
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", pos); } catch {}
            try { dim.spawnParticle("minecraft:basic_flame_particle", pos); } catch {}
        } catch {}
    },

    // DEAD BOOM GHAST + FREEFALL MACE METEOR: saat Dreadnought Happy Ghast tertembak jatuh / mati!
    // 1) Penumpang manusia dapat Slow Falling 6s + Resistance IV (0% mati jatuh)
    // 2) Ghast meledak jatuh ke bawah (3 muatan bom api jatuh deras, 0% rusak Zona Aman / player dilindungi)
    // 3) Ahmad mencabut Gada Mace Rage & terjun melesat bebas menghantam musuh di bawah -> Mode Rage!
    triggerDeadBoomGhastAndMaceDrop(dim, crashLoc) {
        if (!dim || !crashLoc) return;
        const trackedHumans = this.destrTrackedHumans;
        const lastTarget = this.destrTarget?.isValid ? this.destrTarget : this.pickDestructiveTarget(dim, crashLoc, false);

        this.destrGhastActive = false;
        this.destrGhast = null;
        this.destrGhastPhase = null;
        this.destrTrackedHumans = null;
        this.destrGhastCooldownUntilTick = Main.currentTick + 240; // cooldown 12 detik sebelum bisa panggil Dreadnought baru
        this.cleanupTempHarness();

        // 1. Selamatkan SEMUA player penumpang (0% mati jatuh!)
        if (trackedHumans) {
            for (const hp of trackedHumans.values()) {
                if (!hp?.isValid) continue;
                try { hp.addEffect("slow_falling", 120, { amplifier: 0, showParticles: false }); } catch {}
                try { hp.addEffect("resistance", 60, { amplifier: 3, showParticles: false }); } catch {}
            }
        }

        // 2. DEAD BOOM GHAST MELEDAK KE BAWAH!
        try { dim.playSound("mob.ghast.death", crashLoc); } catch {}
        try { dim.playSound("random.explode", crashLoc); } catch {}
        try { dim.spawnParticle("minecraft:huge_explosion_emitter", crashLoc); } catch {}
        try { dim.spawnParticle("minecraft:basic_flame_particle", crashLoc); } catch {}
        this.notify("§c💥 [DEAD BOOM!] §5Dreadnought Ghast §cmeledak jatuh ke bawah — §5" + this.getBotName() + " §cmelesat terjun bebas membawa §eMACE METEOR§c!");

        const inSafe = this.isPosInSafeZoneOnly(crashLoc, dim?.id) || this.noBreakMode;
        const nearProt = this.isAnyProtectedPlayerNear(dim, crashLoc, 10.5);
        if (!inSafe && !nearProt) {
            const offsets = [
                { vx: 0.0, vz: 0.0 },
                { vx: 0.24, vz: 0.18 },
                { vx: -0.24, vz: -0.18 }
            ];
            for (const o of offsets) {
                try {
                    const tnt = dim.spawnEntity("minecraft:tnt", { x: crashLoc.x, y: Math.max(-50, crashLoc.y - 1.5), z: crashLoc.z });
                    try { tnt.applyImpulse({ x: o.vx, y: -0.95, z: o.vz }); } catch {}
                } catch {}
            }
        } else {
            // Aman di dekat Zona Aman / player yang dilindungi: ledakan sihir tanpa merusak blok!
            const gY = this.getGroundYAt(dim, crashLoc.x, crashLoc.z, crashLoc.y - 10);
            const gPt = { x: crashLoc.x, y: gY + 0.5, z: crashLoc.z };
            try { dim.spawnParticle("minecraft:huge_explosion_emitter", gPt); } catch {}
            try {
                for (const e of dim.getEntities({ location: gPt, maxDistance: 6.5 })) {
                    if (!e?.isValid || e.id === this.bot?.id) continue;
                    if (e.typeId === "minecraft:player") {
                        if (this.isCommanderProtected(e) || this.isPlayerCreativeOrSpectator(e)) continue;
                    } else if (!HOSTILE_TYPES.has(e.typeId) && e.typeId !== "minecraft:warden") continue;
                    try { e.applyDamage(16, { cause: "magic", damagingEntity: this.bot || undefined }); } catch {}
                }
            } catch {}
        }

        // 3. AHMAD TERJUN BEBAS MELESAT PAKAI MACE METEOR!
        if (this.isOnline()) {
            this.startDestrFreefallMaceDrop(dim, lastTarget, false);
        }
    },

    // Mulai fase terjun bebas Mace Meteor (dipakai baik oleh Dead Boom Ghast maupun Finisher sukarela!)
    startDestrFreefallMaceDrop(dim, target = null, remountAfter = false) {
        if (!this.isOnline()) return;
        const bLoc = this.bot.location;
        this.destrFreefallMaceActive = true;
        this.destrFreefallStartTick = Main.currentTick;
        this.destrFreefallStartY = bLoc.y;
        this.destrMaceDropTarget = target?.isValid ? target : null;
        this.destrMaceRemountAfter = !!remountAfter;
        this.rageMaceDiveActive = true;
        this.lastActionLabel = "mace_meteor_freefall";

        try { this.bot.removeEffect("slow_falling"); } catch {}
        try { this.bot.addEffect("resistance", 120, { amplifier: 4, showParticles: false }); } catch {}
        // FAILSAFE LAVA saat Dead Boom / Freefall Mace Meteor: jika di bawah ada lava -> aktifkan Fire Resistance 8 detik!
        try {
            const gBelow = this.getGroundYAt(dim, bLoc.x, bLoc.z, bLoc.y - 6);
            const dropPt = { x: bLoc.x, y: gBelow, z: bLoc.z };
            if (this.hasAdjacentLava(dim, dropPt) || this.isInLavaNow(dim, bLoc)) {
                this.bot.addEffect("fire_resistance", 160, { amplifier: 0, showParticles: false });
            }
        } catch {}
        if (!this.eatingFoodId) this.ensureRageMaceSlot();
        try {
            const tPos = this.destrMaceDropTarget?.isValid ? this.destrMaceDropTarget.location : bLoc;
            const dx = tPos.x - bLoc.x, dz = tPos.z - bLoc.z;
            const h = Math.hypot(dx, dz) || 1;
            const hPush = Math.min(0.65, h * 0.08);
            this.bot.applyKnockback({ x: (dx / h) * hPush, z: (dz / h) * hPush }, -0.65);
            try { dim.playSound("wind_charge.burst", bLoc); } catch {}
            try { dim.spawnParticle("minecraft:wind_explosion_emitter", bLoc); } catch {}
        } catch {}
    },

    // Loop 20Hz terjun bebas Mace Meteor -> hantam keras saat mendarat / dekat musuh!
    tickDestrFreefallMace1Tick(dim, bLoc) {
        if (!this.destrFreefallMaceActive || !this.isOnline()) return;
        const elapsed = Main.currentTick - (this.destrFreefallStartTick || Main.currentTick);
        const agl = this.getHeightAboveGround(dim, bLoc);
        const target = this.destrMaceDropTarget?.isValid ? this.destrMaceDropTarget : null;
        const dTarget = target ? dist3(bLoc, target.location) : 999;

        this.lastActionLabel = "mace_meteor(" + Math.round(agl) + "m)";
        try { this.bot.removeEffect("slow_falling"); } catch {}
        if (elapsed % 2 === 0) {
            try { dim.spawnParticle("minecraft:basic_flame_particle", { x: bLoc.x, y: bLoc.y + 0.4, z: bLoc.z }); } catch {}
            // Homing tajam ke target di bawah saat terjun melesat bebas!
            if (target && dTarget > 3.5) {
                const tLoc = target.location;
                const dx = tLoc.x - bLoc.x, dz = tLoc.z - bLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                const steerH = Math.min(0.75, Math.max(0.18, h * 0.14));
                try { this.bot.lookAtEntity(target); } catch {}
                try { this.bot.applyKnockback({ x: (dx / h) * steerH, z: (dz / h) * steerH }, -0.95); } catch {}
            } else {
                try { this.bot.applyKnockback({ x: 0, z: 0 }, -0.98); } catch {}
            }
        }

        // FAILSAFE END VOID & LAVA saat terjun bebas Mace Meteor!
        if (dim?.id === "minecraft:the_end" && bLoc.y < 12) {
            this.destrFreefallMaceActive = false;
            this.rageMaceDiveActive = false;
            this.cleanupRageMace();
            const safeEnd = this.lastSafeEndSpot || { x: 0, y: 66, z: 0 };
            try {
                this.bot.addEffect("slow_falling", 60, { amplifier: 0, showParticles: false });
                this.bot.addEffect("resistance", 40, { amplifier: 4, showParticles: false });
                this.bot.teleport(safeEnd, { dimension: dim });
            } catch {}
            return;
        }
        if (this.isInLavaNow(dim, bLoc)) {
            try { this.bot.addEffect("fire_resistance", 160, { amplifier: 0, showParticles: false }); } catch {}
        }

        const hitImpact = this.bot.isOnGround || agl <= 2.0 || dTarget <= 4.4 || elapsed >= 50 || this.bot.isInWater;
        if (!hitImpact) return;

        // IMPACT METEOR MACE SMASH!!
        const fallH = Math.max(4.0, (this.destrFreefallStartY || bLoc.y) - bLoc.y);
        const center = (target && dTarget <= 6.0) ? target.location : bLoc;
        this.destrFreefallMaceActive = false;
        this.rageMaceDiveActive = false;
        try { this.bot.addEffect("resistance", 40, { amplifier: 4, showParticles: false }); } catch {}
        try { dim.playSound("mace.heavy_smash_ground", center); } catch {
            try { dim.playSound("random.anvil_land", center); } catch {}
        }
        try { dim.spawnParticle("minecraft:wind_explosion_emitter", { x: center.x, y: center.y + 0.5, z: center.z }); } catch {}
        try { dim.spawnParticle("minecraft:huge_explosion_emitter", { x: center.x, y: center.y + 0.6, z: center.z }); } catch {}
        try { dim.spawnParticle("minecraft:knockback_roar_particle", { x: center.x, y: center.y + 0.6, z: center.z }); } catch {}

        const directDmg = Math.min(42, Math.round(14 + fallH * 1.9));
        if (target?.isValid && dist3(bLoc, target.location) <= 6.2) {
            try { this.bot.lookAtEntity(target); } catch {}
            try { this.bot.attackEntity(target); } catch {}
            try { target.applyDamage(directDmg, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
        }
        try {
            for (const e of dim.getEntities({ location: center, maxDistance: 5.8 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player") {
                    if (this.isCommanderProtected(e) || this.isPlayerCreativeOrSpectator(e)) continue;
                } else if (!HOSTILE_TYPES.has(e.typeId) && e.typeId !== "minecraft:warden") continue;
                if (!target?.isValid || e.id !== target.id) {
                    try { e.applyDamage(14, { cause: "entityAttack", damagingEntity: this.bot }); } catch {}
                }
                const dx = e.location.x - center.x, dz = e.location.z - center.z;
                const h = Math.hypot(dx, dz) || 1;
                try { e.applyKnockback({ x: (dx / h) * 1.25, z: (dz / h) * 1.25 }, 0.55); } catch {}
            }
        } catch {}

        this.notify("§e⚡ [MACE METEOR!] §5" + this.getBotName() + " §fmenghantam tanah dari tinggi §c" + Math.round(fallH) + " blok §7(" + directDmg + " dmg)!");

        const wantRemount = this.destrMaceRemountAfter && this.destrGhastActive && this.destrGhast?.isValid;
        this.destrMaceRemountAfter = false;
        this.destrMaceDropTarget = null;
        this.cleanupRageMace();

        if (wantRemount) {
            // Finisher sukarela -> Wind Charge melesat naik balik duduk ke Dreadnought Happy Ghast!
            try {
                const gLoc = this.destrGhast.location;
                this.bot.teleport({ x: gLoc.x, y: gLoc.y + 1.0, z: gLoc.z }, { dimension: dim });
                this.destrGhast.getComponent("minecraft:rideable")?.addRider(this.bot);
                try { dim.playSound("wind_charge.burst", gLoc); } catch {}
                this.destrJetSubMode = "orbit";
                this.destrNextMaceDropTick = Main.currentTick + 260;
            } catch {}
        } else if (this.adaptiveCombatEnabled && !this.rageModeActive) {
            // Pasca Dead Boom Ghast -> langsung mengamuk Mode Rage Close Combat di darat selama cooldown Ghast!
            this.startRageMode(dim, bLoc, "Dead Boom Crash");
        }
    },

    // SENJATA 1: Salvo 3 Rudal Wither Berkecepatan Tinggi (coba wither_skull dulu; jika vanilla blokir is_summonable -> otomatis pakai 3 Rudal Wither-Missile kecepatan 4.2 + ledakan besar + efek Wither II!)
    fireDestructiveWitherSalvo(dim, bLoc, target) {
        if (!target?.isValid) return false;
        const eye = { x: bLoc.x, y: bLoc.y + 1.1, z: bLoc.z };
        const tLoc = target.location;
        const dist = dist3(eye, tLoc);
        const speed = 4.2;
        const tFlight = Math.min(12, dist / speed);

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
        const aimY = tLoc.y + 0.9 + vy * tFlight * 0.25 + (0.025 * tFlight * tFlight);
        const dx = aimX - eye.x, dy = aimY - eye.y, dz = aimZ - eye.z;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const ux = dx / len, uy = dy / len, uz = dz / len;
        const rx = -uz, rz = ux;
        const rLen = Math.hypot(rx, rz) || 1;
        const rnx = rx / rLen, rnz = rz / rLen;

        const targetInSafe = this.isPosProtected(tLoc, dim?.id);
        const spreads = [
            { off: 0, dangerous: !targetInSafe },
            { off: 0.10, dangerous: false },
            { off: -0.10, dangerous: false }
        ];
        let fired = 0;
        for (const sp of spreads) {
            const sx = ux + rnx * sp.off;
            const sy = uy;
            const sz = uz + rnz * sp.off;
            const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
            const nx = sx / sl, ny = sy / sl, nz = sz / sl;
            const spawnPos = { x: eye.x + nx * 1.6, y: eye.y + ny * 1.6, z: eye.z + nz * 1.6 };

            let ent = null;
            let isHeavyArrow = false;
            if (!this.witherSkullSpawnBlocked) {
                try {
                    const entId = sp.dangerous ? "minecraft:wither_skull_dangerous" : "minecraft:wither_skull";
                    ent = dim.spawnEntity(entId, spawnPos);
                } catch {
                    this.witherSkullSpawnBlocked = true;
                    ent = null;
                }
            }
            if (!ent) {
                try {
                    ent = dim.spawnEntity("minecraft:arrow", spawnPos);
                    isHeavyArrow = true;
                } catch {
                    continue;
                }
            }

            try {
                if (isHeavyArrow) {
                    ent.addTag("ahmad_magic_proj");
                    ent.addTag("ahmad_destr_heavy");
                }
                const proj = ent.getComponent("minecraft:projectile");
                if (proj) {
                    proj.owner = this.bot;
                    proj.shoot({ x: nx * speed, y: ny * speed, z: nz * speed });
                    fired++;
                    try { dim.spawnParticle("minecraft:campfire_smoke_particle", spawnPos); } catch {}
                    try { dim.spawnParticle("minecraft:basic_flame_particle", spawnPos); } catch {}
                    system.runTimeout(() => {
                        try { if (ent?.isValid) ent.remove(); } catch {}
                    }, 60);
                } else {
                    if (!isHeavyArrow) this.witherSkullSpawnBlocked = true;
                    try { ent.remove(); } catch {}
                }
            } catch {
                try { if (ent?.isValid) ent.remove(); } catch {}
            }
        }
        if (fired > 0) {
            try { dim.playSound("mob.wither.shoot", bLoc); } catch {}
            return true;
        }
        return false;
    },

    // Ledakan Rudal Wither Berkecepatan Tinggi (kawah besar 3.4 + efek Wither II 6 detik; 100% aman bagi Zona Aman & Safe Player!)
    triggerDestructiveHeavyBlast(dim, pos) {
        if (!dim || !pos) return;
        const inSafe = this.isPosProtected(pos, dim?.id);
        const nearProt = this.isAnyProtectedPlayerNear(dim, pos, 8.5);
        try { dim.spawnParticle("minecraft:huge_explosion_emitter", { x: pos.x, y: pos.y + 0.5, z: pos.z }); } catch {}
        try { dim.playSound("mob.wither.break_block", pos); } catch {}

        // Efek Wither II + damage sihir ke semua musuh di radius 5m (0% kena player yang dilindungi!)
        try {
            for (const e of dim.getEntities({ location: pos, maxDistance: 5.0 })) {
                if (!e?.isValid || e.id === this.bot?.id) continue;
                if (e.typeId === "minecraft:player") {
                    if (this.isCommanderProtected(e) || this.isPlayerCreativeOrSpectator(e)) continue;
                } else if (!HOSTILE_TYPES.has(e.typeId) && e.typeId !== "minecraft:warden") {
                    continue;
                }
                try { e.addEffect("wither", 120, { amplifier: 1, showParticles: true }); } catch {}
                if (nearProt) {
                    try { e.applyDamage(18, { cause: "magic", damagingEntity: this.bot || undefined }); } catch {}
                }
            }
        } catch {}

        if (nearProt) {
            // Ada player yang dilindungi dekat ledakan -> 0% friendly-fire & 0% rusak blok di dekat player!
            try { dim.playSound("random.explode", pos); } catch {}
            return;
        }
        try {
            dim.createExplosion(pos, 3.3, {
                breaksBlocks: !inSafe,
                causesFire: !inSafe,
                allowUnderwater: true,
                source: this.bot || undefined
            });
        } catch {
            this.triggerFireworkAoE(dim, pos, true);
        }
    },

    // SENJATA 2: Hujan Panah Ledak A-10 Gatling ("BRRRT!") — 100% independen & tembak sangat cepat!
    fireDestructiveGatlingArrow(dim, bLoc, target) {
        if (!target?.isValid) return false;
        const eye = { x: bLoc.x, y: bLoc.y + 1.1, z: bLoc.z };
        const tLoc = target.location;
        const speed = 3.8;
        const horiz = Math.hypot(tLoc.x - eye.x, tLoc.z - eye.z) || 1;
        const tFlight = Math.min(14, horiz / (speed * 0.92));

        let vx = 0, vy = 0, vz = 0;
        try {
            const vel = target.getVelocity();
            if (vel) {
                vx = Number.isFinite(vel.x) ? vel.x : 0;
                vy = Number.isFinite(vel.y) ? vel.y : 0;
                vz = Number.isFinite(vel.z) ? vel.z : 0;
            }
        } catch {}

        const jitterX = (Math.random() - 0.5) * 2.4;
        const jitterZ = (Math.random() - 0.5) * 2.4;
        const aimX = tLoc.x + vx * tFlight * 0.72 + jitterX;
        const aimZ = tLoc.z + vz * tFlight * 0.72 + jitterZ;
        const aimY = tLoc.y + 0.8 + vy * tFlight * 0.25 + (0.025 * tFlight * tFlight);
        const dx = aimX - eye.x, dy = aimY - eye.y, dz = aimZ - eye.z;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const ux = dx / len, uy = dy / len, uz = dz / len;
        const spawnPos = { x: eye.x + ux * 1.4, y: eye.y + uy * 1.4, z: eye.z + uz * 1.4 };

        try {
            const arrow = dim.spawnEntity("minecraft:arrow", spawnPos);
            arrow.addTag("ahmad_magic_proj");
            arrow.addTag("ahmad_destr_arrow");
            const proj = arrow.getComponent("minecraft:projectile");
            if (proj) {
                proj.owner = this.bot;
                proj.shoot({ x: ux * speed, y: uy * speed, z: uz * speed });
                try { dim.playSound("random.bow", bLoc); } catch {}
                try { dim.spawnParticle("minecraft:basic_flame_particle", spawnPos); } catch {}
                system.runTimeout(() => {
                    try { if (arrow?.isValid) arrow.remove(); } catch {}
                }, 50);
                return true;
            }
            try { arrow.remove(); } catch {}
        } catch {}
        return false;
    },

    // Ledakan Panah Gatling (otomatis hormati Zona Aman & Safe Player!)
    triggerDestructiveArrowBlast(dim, pos) {
        if (!dim || !pos) return;
        const inSafe = this.isPosProtected(pos, dim?.id);
        const nearProt = this.isAnyProtectedPlayerNear(dim, pos, 8.0);
        if (nearProt) {
            this.triggerFireworkAoE(dim, pos, false);
            return;
        }
        try {
            dim.createExplosion(pos, 2.3, {
                breaksBlocks: !inSafe,
                causesFire: !inSafe,
                allowUnderwater: true,
                source: this.bot || undefined
            });
        } catch {
            this.triggerFireworkAoE(dim, pos, false);
        }
    },

    // SENJATA 3: Karpet Bom TNT dijatuhkan dari bawah perut Jet Tempur saat melintas di atas target!
    dropDestructiveCarpetTnt(dim, bLoc, target) {
        if (!target?.isValid) return false;
        const tLoc = target.location;
        if (this.isPosProtected(tLoc, dim?.id) || this.isPosProtected(bLoc, dim?.id)) return false;
        if (this.isAnyProtectedPlayerNear(dim, tLoc, 10.5)) return false;

        try {
            const dropPos = { x: bLoc.x, y: bLoc.y - 1.5, z: bLoc.z };
            const tnt = dim.spawnEntity("minecraft:tnt", dropPos);
            try {
                const dx = tLoc.x - bLoc.x;
                const dz = tLoc.z - bLoc.z;
                const h = Math.hypot(dx, dz) || 1;
                tnt.applyImpulse({ x: (dx / h) * 0.25, y: -0.45, z: (dz / h) * 0.25 });
            } catch {}
            try { dim.playSound("random.fuse", bLoc); } catch {}
            return true;
        } catch {
            return false;
        }
    },

    // Loop 20Hz khusus DREADNOUGHT HAPPY GHAST NIGHTMARE (Orbit Barrage + Carpet Bomb TNT + Wither P2 Spear Joust + Warden Out-of-Sonic Orbit + Meteor Mace Drop + Co-op Gunship!)
    tickDestructiveGhast1Tick() {
        if (!this.isOnline()) {
            this.stopDestructiveGhast(40, "offline");
            return;
        }
        const dim = this.bot.dimension || overworld;
        const bLoc = this.bot.location;

        // Jika Ahmad sedang dalam fase terjun bebas Mace Meteor -> jalankan homing dive 20Hz dulu!
        if (this.destrFreefallMaceActive) {
            this.touchSubsystemHeartbeat?.("destrFreefallMaceActive", 220);
            this.tickDestrFreefallMace1Tick(dim, bLoc);
            if (!this.destrGhastActive) return;
        }
        if (!this.destrGhastActive) return;
        this.touchSubsystemHeartbeat?.("destrGhastActive", 3200);

        const now = Main.currentTick;
        const phaseTicks = now - (this.destrGhastPhaseStartTick || now);

        // FASE 1: LAUNCH (Wind Charge naik -> Summon Red Dreadnought Happy Ghast!)
        if (this.destrGhastPhase === "destr_launch") {
            this.lastActionLabel = "dreadnought_launch";
            const agl = this.getHeightAboveGround(dim, bLoc);
            if (phaseTicks >= 4 || agl >= 2.0) {
                const gGround = this.getGroundYAt(dim, bLoc.x, bLoc.z, bLoc.y - 2);
                const gSpawn = { x: bLoc.x, y: Math.min(305, Math.max(-50, Math.max(gGround + 1.2, bLoc.y - 1.4))), z: bLoc.z };
                const ghast = this.spawnHarnessedHappyGhast(dim, gSpawn, {
                    tag: this.getEntityTag("destr_ghast"),
                    baseTag: DESTR_GHAST_TAG,
                    harnessId: "minecraft:red_harness",
                    nameTag: "§cDreadnought " + this.getBotName(),
                    combatVulnerable: true
                });
                if (!ghast) {
                    this.stopDestructiveGhast(120, "spawn_fail");
                    return;
                }
                this.destrGhast = ghast;
                this.destrGhastPhase = "destr_mounting";
                this.destrGhastPhaseStartTick = now;
            }
            return;
        }

        const ghast = this.destrGhast;
        if (!ghast?.isValid) {
            this.triggerDeadBoomGhastAndMaceDrop(dim, bLoc);
            return;
        }
        const gLoc = ghast.location;

        // FASE 1B: MOUNTING (jeda 1-10 tick agar interactWithEntity(red_harness) mengaktifkan rideable 4 kursi!)
        if (this.destrGhastPhase === "destr_mounting") {
            this.lastActionLabel = "dreadnought_mounting";
            try {
                ghast.teleport({ x: bLoc.x, y: Math.min(305, Math.max(-50, bLoc.y - 1.3)), z: bLoc.z }, { dimension: dim, rotation: { x: 0, y: this.ghastLastYaw || 0 }, keepVelocity: true, checkForBlocks: false });
            } catch {}
            let mounted = false;
            try {
                const rideable = ghast.getComponent("minecraft:rideable");
                if (rideable) mounted = !!rideable.addRider(this.bot);
            } catch {}
            if (!mounted) {
                try { if (this.bot.getComponent("minecraft:riding")?.entityRidingOn?.id === ghast.id) mounted = true; } catch {}
            }
            if (mounted) {
                this.cleanupTempHarness();
                this.syncMountedGhastHead(this.ghastLastYaw || 0, true);
                this.destrGhastPhase = "destr_combat";
                this.destrGhastPhaseStartTick = now;
                try { dim.playSound("mob.ghast.scream", gLoc); } catch {}
                return;
            }
            if (phaseTicks === 1 || phaseTicks === 3 || phaseTicks === 5) {
                const hSlot = this.ensureTempHarnessSlot("minecraft:red_harness");
                if (hSlot >= 0) {
                    try { if (this.bot.selectedSlotIndex !== hSlot) this.bot.selectedSlotIndex = hSlot; } catch {}
                    try { this.bot.interactWithEntity(ghast); } catch {}
                }
                if (phaseTicks >= 3) {
                    const myDestrTag = this.getEntityTag("destr_ghast");
                    try { dim.runCommand("replaceitem entity @e[tag=" + myDestrTag + ",c=1] slot.armor.body 0 red_harness 1"); } catch {}
                    try { ghast.triggerEvent("minecraft:on_harnessed"); } catch {}
                    try { dim.runCommand("ride \"" + this.getBotName() + "\" start_riding @e[tag=" + myDestrTag + ",c=1] teleport_rider"); } catch {}
                }
            }
            if (phaseTicks >= 10) {
                this.stopDestructiveGhast(120, "mount_timeout");
            }
            return;
        }

        // Lacak penumpang manusia Co-op Gunship + cek Ahmad duduk (kecuali saat sedang voluntary Mace Meteor Drop!)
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
        if (this.destrTrackedHumans) {
            for (const [hid, hp] of this.destrTrackedHumans.entries()) {
                if (!curHumans.has(hid) && hp?.isValid && this.getHeightAboveGround(dim, hp.location) >= 3.5) {
                    try { hp.addEffect("slow_falling", 120, { amplifier: 0, showParticles: false }); } catch {}
                }
            }
        }
        this.destrTrackedHumans = curHumans;

        // Jika Ahmad sedang voluntary Mace Meteor Drop -> Ghast tetap melayang tenang di atas menunggu Ahmad melesat balik!
        if (this.destrFreefallMaceActive) {
            try { ghast.teleport(gLoc, { dimension: dim, rotation: { x: 0, y: this.ghastLastYaw || 0 }, keepVelocity: true, checkForBlocks: false }); } catch {}
            return;
        }
        if (!botSeated) {
            if (phaseTicks <= 4) {
                try { ghast.getComponent("minecraft:rideable")?.addRider(this.bot); } catch {}
                return;
            }
            this.stopDestructiveGhast(80, "unseated");
            return;
        }

        // EFEK MAYDAY (HP Dreadnought < 40%): asap hitam & percikan api dari badan Ghast!
        try {
            const gHp = ghast.getComponent("minecraft:health");
            if (gHp && gHp.effectiveMax > 0 && (gHp.currentValue / gHp.effectiveMax) < 0.40 && now % 4 === 0) {
                try { dim.spawnParticle("minecraft:campfire_smoke_particle", { x: gLoc.x, y: gLoc.y + 1.5, z: gLoc.z }); } catch {}
                try { dim.spawnParticle("minecraft:basic_flame_particle", { x: gLoc.x, y: gLoc.y + 1.0, z: gLoc.z }); } catch {}
            }
        } catch {}

        // FASE LANDING: turun lembut (dan tunggu jika ada penumpang manusia)
        if (this.destrGhastPhase === "destr_landing") {
            const gAgl = this.getHeightAboveGround(dim, gLoc);
            const landYaw = this.normalizeYawDeg(this.ghastLastYaw || 0);
            this.lastActionLabel = "dreadnought_land(" + Math.round(gAgl) + "m)";
            if (gAgl <= 2.4 || phaseTicks >= 60) {
                if (curHumans.size > 0 && phaseTicks < 240) {
                    try { ghast.teleport(gLoc, { dimension: dim, rotation: { x: 0, y: landYaw }, keepVelocity: true, checkForBlocks: false }); } catch {}
                    this.syncMountedGhastHead(landYaw, false);
                    return;
                }
                this.stopDestructiveGhast(50, "landed");
                return;
            }
            const downStep = Math.min(0.55, Math.max(0.22, (gAgl - 1.5) * 0.16));
            try { ghast.teleport({ x: gLoc.x, y: Math.max(-50, gLoc.y - downStep), z: gLoc.z }, { dimension: dim, rotation: { x: 0, y: landYaw }, keepVelocity: true, checkForBlocks: false }); } catch {}
            this.syncMountedGhastHead(landYaw, false);
            return;
        }

        // Validasi target tempur NIGHTMARE
        let target = this.destrTarget;
        const isTargetAlive = () => {
            if (!target?.isValid) return false;
            const hp = target.getComponent("minecraft:health")?.currentValue ?? 1;
            if (hp <= 0) return false;
            if (target.typeId === "minecraft:player") {
                if (this.isPlayerCreativeOrSpectator(target) || this.isCommanderProtected(target)) return false;
            }
            return true;
        };
        if (!isTargetAlive()) {
            if (target?.typeId === "minecraft:player" && target.name === this.terminatorTargetPlayerName) {
                if (this.isPlayerCreativeOrSpectator(target)) {
                    this.notify("§5<" + this.getBotName() + "> §fHalah §e" + target.name + " §fpindah Creative, males ah!");
                } else {
                    this.notify("§4[TERMINATED!] §5" + this.getBotName() + " §fberhasil melumpuhkan §c" + target.name + "§f!");
                }
                this.terminatorTargetPlayerName = "";
                this.terminatorDuelMode = false;
                this.destructiveModeEnabled = (this.combatStance === "nightmare");
                try { world.setDynamicProperty("ahmad_destructive_mode", this.destructiveModeEnabled); } catch {}
            }
            target = this.pickDestructiveTarget(dim, gLoc, false);
            this.destrTarget = target;
            if (!target) {
                if (this.rescuePlayerName) {
                    this.notify("§a[RESCUE SELESAI] §5" + this.getBotName() + " §fsemua ancaman di sekitar §a" + this.rescuePlayerName + " §fsudah dibersihkan!");
                    this.rescuePlayerName = "";
                }
                this.destructiveModeEnabled = (this.combatStance === "nightmare");
                try { world.setDynamicProperty("ahmad_destructive_mode", this.destructiveModeEnabled); } catch {}
                this.destrGhastPhase = "destr_landing";
                this.destrGhastPhaseStartTick = now;
                return;
            }
        }

        const tDim = target.dimension || dim;
        const tLoc = target.location;
        const sameDim = (dim.id || "minecraft:overworld") === (tDim.id || "minecraft:overworld");
        const dNow = sameDim ? dist3(gLoc, tLoc) : 999;

        if ((dNow > 58 || !sameDim) && target.typeId === "minecraft:player") {
            const tArena = this.classifyCombatArena3D(tDim, tLoc);
            if (tArena.canFly) {
                this.stopDestructiveGhast(0, "re_entry");
                this.launchDestructiveJetOnTarget(target, true);
                return;
            }
            this.destrGhastPhase = "destr_landing";
            this.destrGhastPhaseStartTick = now;
            return;
        }
        if (dNow > 68) {
            this.destrGhastPhase = "destr_landing";
            this.destrGhastPhaseStartTick = now;
            return;
        }
        if (phaseTicks % 20 === 0) {
            const liveArena = this.classifyCombatArena3D(dim, tLoc);
            this.destrArenaInfo = liveArena;
            if (!liveArena.canFly) {
                this.destrGhastPhase = "destr_landing";
                this.destrGhastPhaseStartTick = now;
                return;
            }
        }

        const isWarden = target.typeId === "minecraft:warden";
        const isWither = target.typeId === "minecraft:wither";
        const wState = isWither ? this.getWitherCombatState(target) : null;

        // MOTHERSHIP DREADNOUGHT FLEET: lepas 3x Striker + 2x Kamikaze Drone dari sisi Happy Ghast merah!
        if (phaseTicks % 20 === 0 && typeof this.trySummonAllyDrones === "function") {
            this.trySummonAllyDrones(dim, gLoc, target, "nightmare");
        }
        const witherArmor = !!(wState && wState.phase2Armor);
        const witherExploding = !!(wState && (wState.spawning || wState.dying || wState.phase2Blast));

        const groundBelow = this.getGroundYAt(dim, tLoc.x, tLoc.z, tLoc.y);
        const ceilCap = (this.destrArenaInfo?.arena === "mega_cavern")
            ? (tLoc.y + Math.max(10, (this.destrArenaInfo.ceilClear || 18) - 4))
            : 235;
        const desiredJetY = Math.min(ceilCap, Math.max(groundBelow + (isWarden ? 16.0 : 14.0), tLoc.y + (isWither ? 6.5 : 14.5)));

        // WITHER MAU MELEDAK (Spawn / 50% / Mati): orbit menjauh 22m tanpa menembak!
        if (isWither && witherExploding) {
            this.destrOrbitAngle = (this.destrOrbitAngle || 0) + 0.068 * (this.destrOrbitDir || 1);
            const gx = tLoc.x + Math.cos(this.destrOrbitAngle) * 22.5;
            const gz = tLoc.z + Math.sin(this.destrOrbitAngle) * 22.5;
            this.lastActionLabel = "dreadnought_wither_dodge";
            this.stepKinematicGhastFlight(dim, ghast, { x: gx, y: desiredJetY, z: gz }, 1.35, 1.65, false, null);
            return;
        }

        // WITHER FASE 2 (KEBAL PROYEKTIL!): GHAST SPEAR JOUST — melesat menyerempet Wither -> tusuk Diamond Spear tembus armor!
        if (isWither && witherArmor) {
            if (!this.eatingFoodId) this.ensureModeTawonSpearSlot();
            const hDist = Math.hypot(gLoc.x - tLoc.x, gLoc.z - tLoc.z);
            if (this.destrJetSubMode !== "spear_joust" && this.destrJetSubMode !== "spear_pull") {
                this.destrJetSubMode = "spear_joust";
                this.destrSubModeStartTick = now;
            }
            if (this.destrJetSubMode === "spear_joust") {
                this.lastActionLabel = "ghast_spear_joust(" + Math.round(hDist) + "m)";
                this.stepKinematicGhastFlight(dim, ghast, { x: tLoc.x, y: tLoc.y + 1.0, z: tLoc.z }, 1.48, 1.75, false, null);
                if (dist3(bLoc, tLoc) <= 6.2) {
                    this.executeElytraSpearStrike(dim, target, true);
                    this.destrJetSubMode = "spear_pull";
                    this.destrSubModeStartTick = now;
                    this.destrOrbitAngle = Math.atan2(gLoc.z - tLoc.z, gLoc.x - tLoc.x);
                } else if (now - (this.destrSubModeStartTick || now) >= 45) {
                    this.destrJetSubMode = "spear_pull";
                    this.destrSubModeStartTick = now;
                }
                return;
            }
            // Pull-out menjauh 15m sebelum joust berikutnya
            this.lastActionLabel = "ghast_spear_pull";
            this.destrOrbitAngle = (this.destrOrbitAngle || 0) + 0.08 * (this.destrOrbitDir || 1);
            const px = tLoc.x + Math.cos(this.destrOrbitAngle) * 15.5;
            const pz = tLoc.z + Math.sin(this.destrOrbitAngle) * 15.5;
            this.stepKinematicGhastFlight(dim, ghast, { x: px, y: Math.min(ceilCap, tLoc.y + 7.0), z: pz }, 1.30, 1.55, false, null);
            if (now - (this.destrSubModeStartTick || now) >= 24) {
                this.destrJetSubMode = "spear_joust";
                this.destrSubModeStartTick = now;
            }
            return;
        }

        // SUB-MODE CARPET BOMB RUN (Lintas atas cepat 1.45 blok/tick + jatuhkan 3 TNT aktif + raungan Ghast!)
        const targetInSafe = this.isPosProtected(tLoc, dim?.id);
        const protNearTarget = this.isAnyProtectedPlayerNear(dim, tLoc, 10.5);
        if (this.destrJetSubMode !== "bomb_run" && now >= (this.destrNextBombRunTick || 0) && !targetInSafe && !protNearTarget && !isWither) {
            this.destrJetSubMode = "bomb_run";
            this.destrSubModeStartTick = now;
            this.destrTntDroppedInRun = 0;
            const hdx = tLoc.x - gLoc.x, hdz = tLoc.z - gLoc.z;
            const hl = Math.hypot(hdx, hdz) || 1;
            this.destrBombDir = { x: hdx / hl, z: hdz / hl };
            try { dim.playSound("mob.ghast.scream", gLoc); } catch {}
        }

        if (this.destrJetSubMode === "bomb_run") {
            const runTicks = now - (this.destrSubModeStartTick || now);
            const hDist = Math.hypot(gLoc.x - tLoc.x, gLoc.z - tLoc.z);
            this.lastActionLabel = "dreadnought_tnt_run(" + Math.round(hDist) + "m)";
            const dir = this.destrBombDir || { x: 1, z: 0 };
            const leadPt = { x: tLoc.x + dir.x * 16, y: desiredJetY, z: tLoc.z + dir.z * 16 };
            this.stepKinematicGhastFlight(dim, ghast, leadPt, 1.45, 1.70, false, null);

            if (hDist <= 12.5 && (this.destrTntDroppedInRun || 0) < 3 && now - (this.destrLastTntTick || 0) >= 5) {
                if (this.dropDestructiveCarpetTnt(dim, gLoc, target)) {
                    this.destrLastTntTick = now;
                    this.destrTntDroppedInRun = (this.destrTntDroppedInRun || 0) + 1;
                }
            }
            if ((this.destrTntDroppedInRun || 0) >= 3 || runTicks >= 42) {
                this.destrJetSubMode = "orbit";
                this.destrSubModeStartTick = now;
                this.destrNextBombRunTick = now + 95;
                this.destrOrbitAngle = Math.atan2(gLoc.z - tLoc.z, gLoc.x - tLoc.x);
            }
            return;
        }

        // FINISHER SUKARELA: SKY-DROP MACE METEOR (tiap ~13 detik saat gerombolan padat / target berat di darat, aman dari lava/void & tidak sedang makan/bawa penumpang!)
        if (!this.eatingFoodId && now >= (this.destrNextMaceDropTick || 0) && curHumans.size === 0 && !isWarden && !isWither && !targetInSafe
            && target.isOnGround && Math.hypot(gLoc.x - tLoc.x, gLoc.z - tLoc.z) <= 18.0 && (gLoc.y - tLoc.y) >= 8.0
            && !this.hasAdjacentLava(dim, tLoc) && !this.isWaterAtOrBelow(dim, tLoc) && !(dim?.id === "minecraft:the_end" && tLoc.y < 12)) {
            const packCnt = this.countCloseCrowdHostiles(dim, tLoc, 6.0).count;
            if (packCnt >= 3 || target.typeId === "minecraft:ravager" || target.typeId === "minecraft:player") {
                this.destrNextMaceDropTick = now + 260;
                try { ghast.getComponent("minecraft:rideable")?.ejectRiders(); } catch {}
                this.startDestrFreefallMaceDrop(dim, target, true);
                return;
            }
        }

        // SUB-MODE ORBIT BARRAGE 20Hz: Warden jaga jarak 21.5m (di luar Sonic Boom 20m!), lainnya 16.5m!
        const hDist = Math.hypot(gLoc.x - tLoc.x, gLoc.z - tLoc.z);
        this.lastActionLabel = "dreadnought_barrage:" + (target.name || target.typeId.replace("minecraft:", "")) + "(" + Math.round(hDist) + "m)";
        const evasiveBoost = now < (this.destrEvasiveUntilTick || 0) ? 1.55 : 1.0;
        const angStep = (isWarden ? 0.056 : 0.066) * evasiveBoost * (this.destrOrbitDir || 1);
        this.destrOrbitAngle = (this.destrOrbitAngle || 0) + angStep;
        const orbitR = isWarden ? 21.5 : (this.destrArenaInfo?.arena === "mega_cavern" ? Math.min(16.0, this.destrArenaInfo.safeOrbitR || 15.0) : 16.5);
        let goalX = tLoc.x + Math.cos(this.destrOrbitAngle) * orbitR;
        let goalZ = tLoc.z + Math.sin(this.destrOrbitAngle) * orbitR;
        // Clamp Dreadnought flight inside the main End island (r <= 54m from 0,0) so it never drifts over the End Void!
        if (dim?.id === "minecraft:the_end") {
            const radEnd = Math.hypot(goalX, goalZ);
            if (radEnd > 54.0) {
                goalX = (goalX / radEnd) * 54.0;
                goalZ = (goalZ / radEnd) * 54.0;
            }
        }

        this.stepKinematicGhastFlight(dim, ghast, { x: goalX, y: desiredJetY, z: goalZ }, 1.15 * evasiveBoost, 1.75, false, null);

        // 1. Salvo 3 Rudal Wither tiap ~26 tick (+ isi ulang 6 panah Gatling)
        const shootFrom = { x: gLoc.x, y: gLoc.y + 3.2, z: gLoc.z };
        if (now - (this.destrLastSkullTick || 0) >= 26) {
            this.destrLastSkullTick = now;
            this.fireDestructiveWitherSalvo(dim, shootFrom, target);
            this.destrGatlingBurstLeft = 6;
            this.destrLastGatlingTick = now + 2;
            return;
        }
        // 2. Gatling Panah Ledak "BRRRT!" tiap 3 tick
        if ((this.destrGatlingBurstLeft || 0) > 0 && now - (this.destrLastGatlingTick || 0) >= 3) {
            this.destrLastGatlingTick = now;
            this.fireDestructiveGatlingArrow(dim, shootFrom, target);
            this.destrGatlingBurstLeft--;
        }
    },

    // Legacy hook fallback (tetap aman jika pernah dipanggil dari tickElytraCombat1Tick)
    tickDestructiveJet1Tick(dim, bLoc) {
        this.tickDestructiveGhast1Tick();
    },

    // Loop utama 10-tick Mode Destructive (HANYA jalan jika Mode Destructive ON atau ada target Terminator)
    tryDestructiveTick(dim, bLoc) {
        if (!this.destructiveModeEnabled && !this.terminatorTargetPlayerName) return false;
        if (this.mode === "afk" || this.isAirCombatActive() || this.skyRiderGhastActive || this.skyRiderMaceDiveActive || this.destrGhastActive || this.destrFreefallMaceActive) return false;

        const target = this.pickDestructiveTarget(dim, bLoc, false);
        if (!target) return false;

        const tDim = target.dimension || dim;
        const sameDim = (dim.id || "minecraft:overworld") === (tDim.id || "minecraft:overworld");
        const d = sameDim ? dist3(bLoc, target.location) : 999;

        if (Main.currentTick >= (this.destrGhastCooldownUntilTick || 0)) {
            if (this.launchDestructiveJetOnTarget(target, !sameDim || d > 45)) {
                return true;
            }
        }

        if (!sameDim) return false;
        // Jika target adalah mob biasa di dalam gua/indoor (tidak bisa terbang) -> serahkan ke sistem jalan & tempur darat alami (tryAutoCombat)!
        if (target.typeId !== "minecraft:player") {
            this.setAssistTarget(target);
            return false;
        }

        this.idleTicks = 0;
        this.lastActionLabel = "nightmare_ground:" + (target.name || "player");
        try { this.bot.lookAtEntity(target); } catch {}

        if (d >= 5.5 && d <= 24) {
            const now = Main.currentTick;
            if (now - (this.destrLastSkullTick || 0) >= 24) {
                this.destrLastSkullTick = now;
                this.fireDestructiveWitherSalvo(dim, bLoc, target);
            } else if (now - (this.destrLastGatlingTick || 0) >= 8) {
                this.destrLastGatlingTick = now;
                this.fireDestructiveGatlingArrow(dim, bLoc, target);
            }
        }
        if (d <= 4.0) {
            try {
                this.ensureTempElytraSwordSlot();
                this.bot.lookAtEntity(target);
                if (Main.currentTick - this.lastCombatTick >= 10) {
                    this.lastCombatTick = Main.currentTick;
                    this.bot.attackEntity(target);
                    this.triggerDiveSweepingShockwave(dim, target.location, target, true);
                }
            } catch {}
        } else if (Main.currentTick - this.lastCombatNavTick >= 14) {
            this.lastCombatNavTick = Main.currentTick;
            try { this.bot.navigateToEntity(target, 1.0); } catch {}
        }
        return true;
    }
};
