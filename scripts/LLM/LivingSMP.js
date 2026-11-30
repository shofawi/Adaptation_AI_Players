import { system, TicksPerSecond, world } from "@minecraft/server";
import V3 from "Helpers/Vectors/V3";

const AMBIENT_COOLDOWN_TICKS = 210 * TicksPerSecond; // 3.5 menit antar obrolan otomatis (hemat kuota)
const DEATH_COOLDOWN_TICKS = 90 * TicksPerSecond;    // 1.5 menit cooldown reaksi kematian

class LivingSMP {
    static init(llmBridge) {
        if (this.initialized) return;
        this.initialized = true;
        this.bridge = llmBridge;
        this.lastAutoChatTick = -AMBIENT_COOLDOWN_TICKS;
        this.lastDeathReactTick = -DEATH_COOLDOWN_TICKS;
        this.lastNightDay = -1;

        // Default ON jika belum diset
        if (world.getDynamicProperty("ai_living_smp") === undefined) {
            world.setDynamicProperty("ai_living_smp", true);
        }

        // 1. Reaksi saat player mati
        world.afterEvents.entityDie.subscribe((ev) => {
            try {
                if (!this.isEnabled()) return;
                const dead = ev.deadEntity;
                if (!dead || dead.typeId !== "minecraft:player") return;
                if (Main.currentTick - this.lastDeathReactTick < DEATH_COOLDOWN_TICKS) return;

                const aips = this.bridge.getAllAIPs();
                if (aips.length === 0) return;

                const dLoc = V3.fromEntity(dead, overworld);
                let nearest = aips[0];
                let bestD = Infinity;
                for (const a of aips) {
                    const d = dLoc.distance(V3.fromEntity(a, overworld));
                    if (d < bestD) { bestD = d; nearest = a; }
                }

                const cause = ev.damageSource?.damagingEntity?.typeId?.replace("minecraft:", "")
                    || ev.damageSource?.cause || "sesuatu";
                this.lastDeathReactTick = Main.currentTick;
                this.lastAutoChatTick = Main.currentTick;

                const aipName = this.bridge.getAIPName(nearest);
                system.runTimeout(() => {
                    this.sendAmbientSingle(
                        aipName,
                        "Player " + dead.name + " baru saja mati karena " + cause + " (jarak " + Math.round(bestD) + " blok darimu). Beri 1 kalimat reaksi santai/lucu/simpati singkat bahasa Indonesia!"
                    );
                }, 30);
            } catch (err) {
                console.error("[LivingSMP] death react error:", err);
            }
        });

        // 2. Cek periodik: malam tiba + AI saling sapa singkat
        system.runInterval(() => {
            try {
                if (!this.isEnabled()) return;
                const players = world.getAllPlayers().filter((p) => p.isValid);
                if (players.length === 0) return;
                if (Main.currentTick - this.lastAutoChatTick < AMBIENT_COOLDOWN_TICKS) return;

                const aips = this.bridge.getAllAIPs();
                if (aips.length === 0) return;

                // Cek transisi malam
                const timeOfDay = world.getTimeOfDay();
                const day = world.getDay();
                if (timeOfDay >= 12700 && timeOfDay <= 13500 && this.lastNightDay !== day) {
                    this.lastNightDay = day;
                    this.lastAutoChatTick = Main.currentTick;
                    const chosen = aips[Math.floor(Math.random() * aips.length)];
                    this.sendAmbientSingle(
                        this.bridge.getAIPName(chosen),
                        "Matahari baru saja terbenam dan malam tiba di Minecraft (hari ke-" + day + "). Ucapkan 1 kalimat singkat santai bahasa Indonesia mengingatkan teman-teman mabar soal malam/monster/tidur."
                    );
                    return;
                }

                // Cek 2 AI yang berdekatan untuk saling sapa singkat (1 request Groq -> 2 baris dialog)
                if (aips.length >= 2) {
                    const p0 = players[Math.floor(Math.random() * players.length)];
                    const pLoc = V3.fromEntity(p0, overworld);
                    const near = aips.filter((a) => pLoc.distance(V3.fromEntity(a, overworld)) <= 48);
                    if (near.length >= 2) {
                        const a1 = near[0];
                        const a2 = near[1];
                        this.lastAutoChatTick = Main.currentTick;
                        this.sendAmbientBanter(
                            this.bridge.getAIPName(a1),
                            this.bridge.getAIPName(a2),
                            this.bridge.getInventorySummary(a1),
                            this.bridge.getInventorySummary(a2)
                        );
                    }
                }
            } catch (err) {
                console.error("[LivingSMP] interval error:", err);
            }
        }, 200); // cek tiap 10 detik

        console.warn("[LivingSMP] Ready (enabled=" + this.isEnabled() + ")");
    }

    static isEnabled() {
        return world.getDynamicProperty("ai_living_smp") !== false;
    }

    static toggle(player) {
        const next = !this.isEnabled();
        world.setDynamicProperty("ai_living_smp", next);
        world.sendMessage("§d[SMP Hidup] §fMode obrolan & reaksi otomatis AI: " + (next ? "§aAKTIF" : "§cNONAKTIF"));
        return next;
    }

    static async sendAmbientSingle(aipName, situationPrompt) {
        try {
            const sys = "Kamu adalah pemain AI Minecraft bernama " + aipName + ". Balas HANYA JSON valid: {\"reply\": \"1 kalimat sangat singkat santai bahasa Indonesia\"}.";
            const res = await this.bridge.callGroqRaw(sys, [], situationPrompt, 120);
            if (!res?.reply) return;
            system.run(() => {
                world.sendMessage("§b<" + aipName + ">§r " + res.reply);
            });
        } catch (err) {
            console.warn("[LivingSMP] single chat skipped:", err?.message || err);
        }
    }

    static async sendAmbientBanter(name1, name2, inv1, inv2) {
        try {
            const sys = [
                "Buat dialog super singkat (masing-masing 1 kalimat pendek santai bahasa Indonesia) antara 2 pemain AI Minecraft yang sedang mabar survival: " + name1 + " dan " + name2 + ".",
                "Isi tas " + name1 + ": " + inv1 + ". Isi tas " + name2 + ": " + inv2 + ".",
                "Balas HANYA JSON valid: {\"line1\": \"ucapan " + name1 + "\", \"line2\": \"balasan " + name2 + "\"}"
            ].join("\n");
            const res = await this.bridge.callGroqRaw(sys, [], "Buat 1 percakapan singkat natural tentang survival mereka.", 180);
            const l1 = String(res?.line1 || "").trim();
            const l2 = String(res?.line2 || "").trim();
            if (!l1) return;
            system.run(() => {
                world.sendMessage("§b<" + name1 + ">§r " + l1);
                if (l2) {
                    system.runTimeout(() => {
                        world.sendMessage("§b<" + name2 + ">§r " + l2);
                    }, 50);
                }
            });
        } catch (err) {
            console.warn("[LivingSMP] banter skipped:", err?.message || err);
        }
    }
}

LivingSMP.initialized = false;
export default LivingSMP;
