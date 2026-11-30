import RealBotManager from "LLM/RealBotManager";
import { system, WeatherType, world } from "@minecraft/server";
import EnemyData from "Data/EnemyData";

class QoLManager {
    static getOverworld() {
        try {
            return globalThis.overworld || world.getDimension("overworld");
        } catch {
            return null;
        }
    }

    static init() {
        if (this.initialized) return;
        this.initialized = true;
        this.lastSleepSkipTick = -200;

        system.runTimeout(() => {
            try {
                this.getOverworld()?.runCommand("gamerule playerssleepingpercentage 1");
            } catch {}
        }, 40);

        // 1. Attack Assist: saat player memukul mob -> bot ikut bantu serang!
        world.afterEvents.entityHurt.subscribe((ev) => {
            try {
                const attacker = ev.damageSource?.damagingEntity;
                const victim = ev.hurtEntity;
                if (!attacker?.isValid || attacker.typeId !== "minecraft:player") return;
                if (!victim?.isValid || victim.typeId === "minecraft:player") return;
                if (RealBotManager.isBotEntity(attacker) || RealBotManager.isBotPlayerName(attacker.name)) return;

                if (!victim.hasTag(EnemyData.EnemyTag)) {
                    victim.addTag(EnemyData.EnemyTag);
                }
                RealBotManager.setAssistTarget(victim);
            } catch (err) {
                console.error("[QoLManager] attack assist error:", err);
            }
        });

        // 2. Koordinat Mati Otomatis untuk Player
        world.afterEvents.entityDie.subscribe((ev) => {
            try {
                const dead = ev.deadEntity;
                if (!dead || dead.typeId !== "minecraft:player") return;
                const loc = dead.location;
                const x = Math.floor(loc.x);
                const y = Math.floor(loc.y);
                const z = Math.floor(loc.z);
                const dim = (dead.dimension?.id || "overworld").replace("minecraft:", "");
                world.sendMessage("§c[MATI] §f" + dead.name + " §7di §eX:" + x + " Y:" + y + " Z:" + z + " §7(" + dim + ")");
            } catch (err) {
                console.error("[QoLManager] death coords error:", err);
            }
        });

        // 3. One-Player Sleep (abaikan SimulatedPlayer!)
        system.runInterval(() => {
            try {
                if (Main.currentTick - this.lastSleepSkipTick < 200) return;
                const players = world.getAllPlayers();
                if (players.length === 0) return;
                const sleeper = players.find((p) => p.isValid && !RealBotManager.isBotEntity(p) && !RealBotManager.isBotPlayerName(p.name) && p.isSleeping);
                if (!sleeper) return;

                const timeOfDay = world.getTimeOfDay();
                const isNight = timeOfDay >= 12541 && timeOfDay <= 23460;
                if (!isNight) return;

                this.lastSleepSkipTick = Main.currentTick;
                system.runTimeout(() => {
                    if (!sleeper.isValid || !sleeper.isSleeping) return;
                    const t = world.getTimeOfDay();
                    if (t >= 12541 && t <= 23460) {
                        world.setTimeOfDay(0);
                        try { this.getOverworld()?.setWeather(WeatherType.Clear); } catch {}
                        world.sendMessage("§e[PAGI] §b" + sleeper.name + " §ftidur, pagi tiba!");
                    }
                }, 60);
            } catch (err) {
                console.error("[QoLManager] sleep error:", err);
            }
        }, 20);

        console.warn("[QoLManager] Active: Attack Assist + Death Coords + One-Player Sleep");
    }

    static getKeepAliveBase() {
        try {
            const raw = world.getDynamicProperty("ai_keepalive_base");
            if (typeof raw !== "string" || !raw) return null;
            return JSON.parse(raw);
        } catch {
            return null;
        }
    }

    static enableKeepAliveBase(player) {
        if (!player?.isValid) return;
        const loc = player.location;
        const x = Math.floor(loc.x);
        const y = Math.floor(loc.y);
        const z = Math.floor(loc.z);
        try {
            const ow = this.getOverworld();
            if (!ow) throw new Error("Overworld belum siap.");
            try { ow.runCommand("tickingarea remove ai_base"); } catch {}
            ow.runCommand("tickingarea add circle " + x + " " + y + " " + z + " 4 ai_base true");
            world.setDynamicProperty("ai_keepalive_base", JSON.stringify({ x, y, z }));
            world.sendMessage("§a[24/7 Mode] §fBase 24/7 aktif di §eX:" + x + " Y:" + y + " Z:" + z);
        } catch (err) {
            player.sendMessage("§c[24/7 Mode] Gagal membuat tickingarea: " + (err.message || err));
        }
    }

    static disableKeepAliveBase(player) {
        try { this.getOverworld()?.runCommand("tickingarea remove ai_base"); } catch {}
        world.setDynamicProperty("ai_keepalive_base", "");
        world.sendMessage("§e[24/7 Mode] §fDimatikan.");
    }
}

QoLManager.initialized = false;
export default QoLManager;
