/**
 * Ordered registry of BotInstance behavior mixins.
 *
 * To add a new skill or subsystem:
 * 1. Create a module under scripts/LLM/bot/ exporting a plain method object.
 * 2. Import it below and append it to BOT_MIXINS.
 *
 * Later entries override earlier methods if two mixins share a name.
 */

import { InventoryAndCrafting } from "LLM/bot/InventoryAndCrafting";
import { ChestManager } from "LLM/bot/ChestManager";
import { Navigation } from "LLM/bot/Navigation";
import { WaterEscape } from "LLM/bot/WaterEscape";
import { MiningAndWork } from "LLM/bot/MiningAndWork";
import { GroundCombat } from "LLM/bot/GroundCombat";
import { RangedCombat } from "LLM/bot/RangedCombat";
import { AirCombat } from "LLM/bot/AirCombat";
import { NightmareCombat } from "LLM/bot/NightmareCombat";
import { WaterCombat } from "LLM/bot/WaterCombat";
import { MountCombat } from "LLM/bot/MountCombat";
import { MilestoneAndHome } from "LLM/bot/MilestoneAndHome";
import { BotMenus } from "LLM/bot/BotMenus";
import { FailsafeManager } from "LLM/bot/FailsafeManager";
import { SpatialMemory } from "LLM/bot/SpatialMemory";
import { DynamicItemFinder } from "LLM/bot/DynamicItemFinder";
import { SkyRiderCombat } from "LLM/bot/SkyRiderCombat";
import { AllyDroneManager } from "LLM/bot/AllyDroneManager";
import { PlayerCompanion } from "LLM/bot/PlayerCompanion";
import { BotInventoryUI } from "LLM/bot/BotInventoryUI";

export const BOT_MIXINS = Object.freeze([
    InventoryAndCrafting,
    ChestManager,
    Navigation,
    WaterEscape,
    MiningAndWork,
    GroundCombat,
    RangedCombat,
    AirCombat,
    NightmareCombat,
    WaterCombat,
    MountCombat,
    MilestoneAndHome,
    BotMenus,
    FailsafeManager,
    SpatialMemory,
    DynamicItemFinder,
    SkyRiderCombat,
    AllyDroneManager,
    PlayerCompanion,
    BotInventoryUI
]);

export function attachBotMixins(BotClass) {
    Object.assign(BotClass.prototype, ...BOT_MIXINS);
}
