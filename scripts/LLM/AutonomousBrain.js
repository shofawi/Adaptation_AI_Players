import { system, TicksPerSecond, world } from "@minecraft/server";
import RealBotManager from "LLM/RealBotManager";

const AHMAD_THINK_WITH_PLAYERS = 65 * TicksPerSecond; // ~1 menit saat ada player
const AHMAD_THINK_EMPTY = 180 * TicksPerSecond;       // 3 menit saat 0 player asli

const ALLOWED_AUTO_ACTIONS = new Set([
    "logging", "replant", "mining_stone", "mining_coal", "mining_copper",
    "mining_iron", "mining_gold", "mining_diamond", "mining_redstone", "mining_lapis", "mining_emerald",
    "hunt", "craft", "store_chest", "smelt_base", "farm", "guard_base", "surface", "drop_junk", "go_home", "home", "free"
]);

class AutonomousBrain {
    static init(llmBridge) {
        if (this.initialized) return;
        this.initialized = true;
        this.bridge = llmBridge;
        this.lastAhmadThinkTick = 0;
        this.thinking = false;
        RealBotManager.urgentThinkCallback = (reason) => this.requestUrgentThink(reason);

        if (world.getDynamicProperty("ai_autonomous_brain") === undefined) {
            world.setDynamicProperty("ai_autonomous_brain", true);
        }

        system.runInterval(() => {
            try {
                if (!this.isEnabled() || this.thinking) return;
                if (!RealBotManager.isOnline()) return;
                const realPlayers = world.getAllPlayers().filter(
                    (p) => p.isValid && !RealBotManager.isBotEntity(p) && !RealBotManager.isBotPlayerName(p.name)
                );
                const ahmadInterval = realPlayers.length > 0 ? AHMAD_THINK_WITH_PLAYERS : AHMAD_THINK_EMPTY;
                if (Main.currentTick - this.lastAhmadThinkTick >= ahmadInterval) {
                    const busyMode = RealBotManager.mode !== "free" || RealBotManager.playerCommandActive
                        || !!RealBotManager.milestoneLoop?.active
                        || (RealBotManager.planQueue && RealBotManager.planQueue.length > 0);
                    if (!busyMode) {
                        this.lastAhmadThinkTick = Main.currentTick;
                        this.thinkForAhmad(realPlayers);
                    }
                }
            } catch (err) {
                console.error("[AutonomousBrain] tick error:", err);
            }
        }, 100);

        console.warn("[AutonomousBrain] Ready (AAIP Standalone, enabled=" + this.isEnabled() + ")");
    }

    static isEnabled() {
        return world.getDynamicProperty("ai_autonomous_brain") !== false;
    }

    static toggle() {
        const next = !this.isEnabled();
        world.setDynamicProperty("ai_autonomous_brain", next);
        world.sendMessage("§e[AAIP Brain] §fOtak mandiri AI: " + (next ? "§a[ON]" : "§c[OFF]"));
        return next;
    }

    static getTimeLabel() {
        const t = world.getTimeOfDay();
        if (t < 6000) return "Pagi";
        if (t < 12000) return "Siang/Sore";
        if (t < 13500) return "Senja";
        return "Malam";
    }

    static requestUrgentThink(reason) {
        if (!this.isEnabled() || this.thinking || !RealBotManager.isOnline()) return;
        if (RealBotManager.mode !== "free" || RealBotManager.playerCommandActive || RealBotManager.milestoneLoop?.active) return;
        this.lastAhmadThinkTick = Main.currentTick;
        const realPlayers = world.getAllPlayers().filter((p) => p.isValid && !RealBotManager.isBotEntity(p) && !RealBotManager.isBotPlayerName(p.name));
        this.thinkForAhmad(realPlayers, reason);
    }

    static async thinkForAhmad(realPlayers, triggerReason = "") {
        if (!RealBotManager.isOnline()) return;
        if (RealBotManager.isLowPowerMode?.() || RealBotManager.isSubsystemTripped?.("llm")) return;
        this.thinking = true;
        try {
            const b = RealBotManager.bot;
            const name = RealBotManager.getBotName();
            const inv = RealBotManager.getInventorySummary();
            const hp = Math.round(b.getComponent("minecraft:health")?.currentValue ?? 20);
            const hunger = Math.round(b.getComponent("minecraft:player.hunger")?.currentValue ?? 20);
            const loc = b.location;
            const timeLabel = this.getTimeLabel();
            const day = world.getDay();

            let nearestPlayer = null;
            let nearestInfo = "0 player asli online (kamu menjaga dunia sendirian)";
            if (realPlayers.length > 0) {
                let bestD = Infinity;
                for (const p of realPlayers) {
                    const d = Math.hypot(p.location.x - loc.x, p.location.z - loc.z);
                    if (d < bestD) { bestD = d; nearestPlayer = p; }
                }
                if (nearestPlayer) {
                    nearestInfo = nearestPlayer.name + " (" + Math.round(bestD) + " blok)";
                }
            }

            const past = this.bridge.loadMemory("real_bot_ahmad");
            const sys = [
                "Kamu adalah " + name + " (pemain asli SimulatedPlayer) yang sedang survival mandiri di Minecraft.",
                "Gaya bicaramu agak dramatis dan keren seperti Raja Kegelapan tapi santai & kocak dalam bahasa Indonesia.",
                "Kondisi aslimu: Hari ke-" + day + " (" + timeLabel + "), HP=" + hp + "/20, Lapar=" + hunger + "/20, lokasi=X:" + Math.floor(loc.x) + " Y:" + Math.floor(loc.y) + " Z:" + Math.floor(loc.z) + ", mode=" + RealBotManager.mode + ", player terdekat=" + nearestInfo + ", isi tas=" + inv + ".",
                "Penglihatan radius nyatamu: " + RealBotManager.getEnvironmentPerception(),
                "Memori lokasi duniamu: " + RealBotManager.getSpatialMemorySummary(6),
                (triggerReason ? "Pemicu Watchdog: " + triggerReason + "." : "Evaluasi lingkungan nyatamu di atas sebelum memilih aksi!"),
                "Aturan cerdas: IKUTI TAHAP PROGRESI di atas! Jika Progres=RETURN_HOME_DEPOSIT (tas >=24/36 & punya Base) -> WAJIB go_home; jika Progres=FOOD_PREP (makanan matang <8) -> hunt; jika Progres=IRON_AGE -> mining_iron; jika Progres=DIAMOND_AGE -> mining_diamond; jika Progres=ENDGAME -> variasi mining/hunt/farm/logging + go_home setor chest.",
                'WAJIB balas HANYA JSON valid: {"thought": "1 kalimat singkat bahasa Indonesia", "plan": [{"action": "mining_iron", "item": "all", "duration": 75}]}',
                "Action valid: logging, replant, mining_stone, mining_coal, mining_copper, mining_iron, mining_gold, mining_diamond, mining_redstone, mining_lapis, mining_emerald, hunt, craft, store_chest, smelt_base, farm, guard_base, surface, drop_junk, go_home, free (maks 2 langkah, duration 45-120)."
            ].join("\n");

            const obj = await this.bridge.callGroqRaw(sys, past.slice(-4), "Cek kondisimu dan putuskan aksi survival mandirimu sekarang.", 200);
            const thought = String(obj?.thought || obj?.reply || "").trim();
            const rawPlan = Array.isArray(obj?.plan) ? obj.plan : (obj?.action ? [{ action: obj.action, duration: obj.duration || 75 }] : []);
            const DEEP_MINE_ACTIONS = new Set(["mining_iron", "mining_gold", "mining_diamond", "mining_redstone", "mining_lapis"]);
            const steps = rawPlan
                .filter((s) => s && ALLOWED_AUTO_ACTIONS.has(s.action) && s.action !== "home")
                .slice(0, 2)
                .map((s) => ({
                    action: s.action,
                    item: s.item || "all",
                    duration: Math.max(DEEP_MINE_ACTIONS.has(s.action) ? 180 : 45, Math.min(300, Number(s.duration) || (DEEP_MINE_ACTIONS.has(s.action) ? 200 : 75)))
                }));

            if (steps.length > 0 && RealBotManager.isOnline() && RealBotManager.mode === "free" && !RealBotManager.playerCommandActive) {
                const actionSummary = steps.map((s) => s.action).join(" -> ");
                console.warn("[AutonomousBrain] Ahmad decided: " + actionSummary + " | " + thought);
                if (thought && realPlayers.length > 0 && RealBotManager.verboseChatEnabled) {
                    world.sendMessage("§e<" + name + "> §f" + thought);
                }
                RealBotManager.setPlan(steps, null, false);
            }
        } catch (err) {
            console.warn("[AutonomousBrain] thinkForAhmad warn:", err?.message || err);
        } finally {
            this.thinking = false;
        }
    }
}

AutonomousBrain.initialized = false;
export default AutonomousBrain;
