import { system, world } from "@minecraft/server";
import { PACK_INFO } from "Config";
import LLMBridge from "LLM/LLMBridge";
import ConsoleManager from "LLM/ConsoleManager";

// Global tick clock and overworld reference shared across bot modules.
globalThis.Main = { currentTick: 0 };
try {
    globalThis.overworld = world.getDimension("overworld");
} catch {
    globalThis.overworld = null;
}

system.runInterval(() => {
    globalThis.Main.currentTick++;
    if (!globalThis.overworld) {
        try { globalThis.overworld = world.getDimension("overworld"); } catch {}
    }
}, 1);

system.runTimeout(() => {
    try {
        if (!globalThis.overworld) globalThis.overworld = world.getDimension("overworld");
        ConsoleManager.init();
        LLMBridge.init();
        console.warn(`[AAIP] ${PACK_INFO.name} (${PACK_INFO.edition} v${PACK_INFO.version}) Ready!`);
    } catch (err) {
        console.error("[AAIP] Init error:", err);
    }
}, 5);
