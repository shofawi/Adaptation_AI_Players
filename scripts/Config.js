/**
 * Central configuration for Adaptation AI Players (AAIP).
 * Change pack edition flags, fleet limits, dynamic property keys, or loop intervals here.
 */

export const PACK_INFO = Object.freeze({
    name: "Adaptation AI Players",
    edition: "BDS Standalone",
    version: "1.1.0",
    defaultBotName: "Ahmad Raja Kegelapan"
});

export const FLEET_CONFIG = Object.freeze({
    maxBots: 6,
    maxTeams: 10
});

export const STORAGE_KEYS = Object.freeze({
    roster: "aaip_bots_roster",
    llmConfig: "aaip_llm_config",
    warState: "aaip_war_teams_v1",
    worldMemory: "aaip_world_memory",
    visitedGrid: "aaip_visited_grid",
    chestIndex: "aaip_chest_index"
});

export const LOOP_INTERVALS = Object.freeze({
    fastTick: 1,
    mediumTick: 2,
    creeperHealTick: 3,
    allyDroneTick: 4,
    aiDecisionMod: 10,
    gcTick: 1200
});
