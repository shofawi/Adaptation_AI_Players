/**
 * 9x6 Custom Chest UI for viewing and managing a bot's full inventory
 * (armor, offhand, 27-slot backpack, and 9-slot hotbar) with one click.
 *
 * Works with resource_pack/ui/server_form.json and ui/aaip_chest_ui.json.
 * Falls back cleanly to a readable vertical list if the resource pack is inactive.
 */

import { EquipmentSlot } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { formatItemDisplayName, getItemTexturePath } from "LLM/bot/ItemTextureMap";
import { tr } from "LLM/bot/Lang";
import WarManager from "LLM/WarManager";

const CHEST_UI_FLAG = "§a§a§i§p§5§4§r";
const AAIP_MENU_FLAG = "§a§a§i§p§m§n§r";

const ARMOR_SLOTS = [
    { gridIdx: 0, slot: EquipmentSlot.Head, label: "Helmet", emptyIcon: "textures/ui/empty_armor_slot_helmet" },
    { gridIdx: 1, slot: EquipmentSlot.Chest, label: "Chestplate", emptyIcon: "textures/ui/empty_armor_slot_chestplate" },
    { gridIdx: 2, slot: EquipmentSlot.Legs, label: "Leggings", emptyIcon: "textures/ui/empty_armor_slot_leggings" },
    { gridIdx: 3, slot: EquipmentSlot.Feet, label: "Boots", emptyIcon: "textures/ui/empty_armor_slot_boots" },
    { gridIdx: 4, slot: EquipmentSlot.Offhand, label: "Offhand", emptyIcon: "textures/ui/empty_armor_slot_shield" }
];

function stackPrefix(amount) {
    const n = Number(amount) || 0;
    if (n <= 1) return "  ";
    if (n < 10) return " " + n;
    return String(Math.min(99, n));
}

function getEnchantLines(item) {
    const lines = [];
    try {
        const ench = item?.getComponent("minecraft:enchantable");
        const list = ench?.getEnchantments?.() || [];
        for (const e of list) {
            const name = String(e.type?.id || e.type || "").replace(/^minecraft:/, "").replace(/_/g, " ");
            if (name) lines.push("§d" + name + " " + (e.level || 1));
        }
    } catch {}
    return lines;
}

function getDurabilityLine(item) {
    try {
        const dur = item?.getComponent("minecraft:durability");
        if (dur && dur.maxDurability > 0 && dur.damage > 0) {
            const rem = Math.max(0, dur.maxDurability - dur.damage);
            return "§7Durability: " + rem + "/" + dur.maxDurability;
        }
    } catch {}
    return "";
}

function buildItemTooltip(item, slotLabel, extraLines = []) {
    if (!item) {
        return "  §7" + slotLabel + " (Kosong)\n§8Klik untuk memasukkan item di tanganmu";
    }
    const name = formatItemDisplayName(item);
    const lines = [
        "§f" + name + (item.amount > 1 ? (" §7x" + item.amount) : ""),
        "§8" + slotLabel
    ];
    const ench = getEnchantLines(item);
    for (const l of ench.slice(0, 4)) lines.push(l);
    const durLine = getDurabilityLine(item);
    if (durLine) lines.push(durLine);
    for (const ex of extraLines) {
        if (ex) lines.push(ex);
    }
    lines.push("§aKlik untuk Ambil / Tukar / Equip");
    return stackPrefix(item.amount) + lines.join("\n");
}

export const BotInventoryUI = {
    openBotInventoryGrid(player) {
        if (!player?.isValid) return;
        if (!this.isOnline()) {
            player.sendMessage("§e[AAIP] " + this.getBotName() + " sedang offline. Spawn dulu dari menu [BOTS].");
            return;
        }

        const invComp = this.bot.getComponent("minecraft:inventory");
        const container = invComp?.container;
        const equippable = this.bot.getComponent("minecraft:equippable");
        if (!container) {
            player.sendMessage("§c[AAIP] Gagal membaca inventory bot.");
            return;
        }

        const hp = Math.round(this.bot.getComponent("minecraft:health")?.currentValue ?? 20);
        const heldSlot = Number(this.bot.selectedSlotIndex || 0);
        let usedSlots = 0;
        for (let i = 0; i < container.size; i++) {
            if (container.getItem(i)) usedSlots++;
        }

        // Prepare 54 grid cells (9x6)
        const cells = new Array(54).fill(null).map(() => ({ text: "", icon: "", meta: { kind: "spacer" } }));

        // Row 0 (0..4): Armor & Offhand
        for (const a of ARMOR_SLOTS) {
            let item = null;
            try { item = equippable?.getEquipment(a.slot) || null; } catch {}
            cells[a.gridIdx] = {
                text: buildItemTooltip(item, "Equip: " + a.label),
                icon: item ? getItemTexturePath(item.typeId) : a.emptyIcon,
                meta: { kind: "equip", equipSlot: a.slot, label: a.label }
            };
        }

        // Row 0 (6..8): Quick action buttons
        cells[6] = {
            text: "  §aBerikan Item di Tanganmu\n§7Pindahkan item yang sedang\n§7kamu pegang ke tas " + this.getBotName(),
            icon: "textures/items/emerald",
            meta: { kind: "give_hand" }
        };
        cells[7] = {
            text: "  §eDrop Semua Loot Bot\n§7Menjatuhkan hasil tambang/kayu\n§7(gear utama tetap disimpan)",
            icon: "textures/blocks/chest_front",
            meta: { kind: "drop_loot" }
        };
        cells[8] = {
            text: "  §cTutup / Menu Utama\n§7Kembali ke Console " + this.getBotName(),
            icon: "textures/ui/cancel",
            meta: { kind: "back_menu" }
        };

        // Row 1 (9): Bot Status Info
        const teamLabel = WarManager.getTeamName(WarManager.getBotTeam(this.botId));
        cells[9] = {
            text: "  §d" + this.getBotName() + "\n§cHP: " + hp + "/20 §7| §b" + (this.combatStance || "steady").toUpperCase()
                + "\n§7Mode: §e" + this.mode + "\n§7Fraksi: " + teamLabel + "\n§7Tas: §f" + usedSlots + "/36 slot",
            icon: "textures/items/compass_item",
            meta: { kind: "refresh" }
        };

        // Rows 2..4 (18..44): Backpack container slots 9..35
        for (let i = 0; i < 27; i++) {
            const cIdx = 9 + i;
            const item = cIdx < container.size ? container.getItem(cIdx) : null;
            cells[18 + i] = {
                text: buildItemTooltip(item, "Tas Slot " + (cIdx + 1)),
                icon: item ? getItemTexturePath(item.typeId) : "",
                meta: { kind: "container", slotIdx: cIdx, label: "Tas Slot " + (cIdx + 1) }
            };
        }

        // Row 5 (45..53): Hotbar container slots 0..8
        for (let i = 0; i < 9; i++) {
            const item = i < container.size ? container.getItem(i) : null;
            const isHeld = i === heldSlot;
            cells[45 + i] = {
                text: buildItemTooltip(item, "Hotbar " + (i + 1), isHeld ? ["§e[Sedang dipegang bot]"] : []),
                icon: item ? getItemTexturePath(item.typeId) : "",
                meta: { kind: "container", slotIdx: i, label: "Hotbar " + (i + 1), isHotbar: true }
            };
        }

        const form = new ActionFormData()
            .title(CHEST_UI_FLAG + "Tas: " + this.getBotName());
        for (const c of cells) {
            if (c.icon) form.button(c.text, c.icon);
            else form.button(c.text);
        }

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            const picked = cells[res.selection];
            if (!picked) return;
            const meta = picked.meta;

            if (meta.kind === "back_menu") {
                this.openQuickMenu(player);
                return;
            }
            if (meta.kind === "refresh" || meta.kind === "spacer") {
                this.openBotInventoryGrid(player);
                return;
            }
            if (meta.kind === "drop_loot") {
                this.dropLoot(player, "all", true);
                this.openBotInventoryGrid(player);
                return;
            }
            if (meta.kind === "give_hand") {
                this.transferPlayerHandToBot(player, null);
                this.openBotInventoryGrid(player);
                return;
            }
            this.openInventorySlotActionMenu(player, meta);
        }).catch((err) => console.error("[BotInventoryUI] grid error:", err));
    },

    transferPlayerHandToBot(player, targetMeta = null) {
        if (!player?.isValid || !this.isOnline()) return false;
        const pInv = player.getComponent("minecraft:inventory")?.container;
        const bInv = this.bot.getComponent("minecraft:inventory")?.container;
        const bEq = this.bot.getComponent("minecraft:equippable");
        if (!pInv || !bInv) return false;

        const pSlot = Number(player.selectedSlotIndex || 0);
        const handItem = pInv.getItem(pSlot);
        if (!handItem) {
            player.sendMessage("§e[Tas Bot] Kamu tidak sedang memegang item di tangan.");
            return false;
        }

        try {
            if (targetMeta?.kind === "equip" && bEq) {
                const prev = bEq.getEquipment(targetMeta.equipSlot) || null;
                bEq.setEquipment(targetMeta.equipSlot, handItem.clone());
                pInv.setItem(pSlot, prev ? prev.clone() : undefined);
                player.sendMessage("§a[Tas Bot] §fMemasang §e" + formatItemDisplayName(handItem) + " §fke " + targetMeta.label + " milik §d" + this.getBotName() + "§f.");
                this.saveInventoryToWorld?.(true);
                return true;
            }

            if (targetMeta?.kind === "container" && typeof targetMeta.slotIdx === "number") {
                const prev = bInv.getItem(targetMeta.slotIdx) || null;
                bInv.setItem(targetMeta.slotIdx, handItem.clone());
                pInv.setItem(pSlot, prev ? prev.clone() : undefined);
                player.sendMessage("§a[Tas Bot] §fMemindahkan §e" + formatItemDisplayName(handItem) + " §fke " + targetMeta.label + " milik §d" + this.getBotName() + "§f.");
                this.saveInventoryToWorld?.(true);
                return true;
            }

            const leftover = bInv.addItem(handItem.clone());
            if (!leftover) {
                pInv.setItem(pSlot, undefined);
                player.sendMessage("§a[Tas Bot] §fMemberikan §e" + formatItemDisplayName(handItem) + " x" + handItem.amount + " §fke §d" + this.getBotName() + "§f.");
            } else {
                pInv.setItem(pSlot, leftover);
                player.sendMessage("§e[Tas Bot] Tas " + this.getBotName() + " hampir penuh, sebagian item dikembalikan.");
            }
            this.saveInventoryToWorld?.(true);
            return true;
        } catch (err) {
            player.sendMessage("§c[Tas Bot] Gagal memindahkan item: " + (err?.message || err));
            return false;
        }
    },

    openInventorySlotActionMenu(player, meta) {
        if (!player?.isValid || !this.isOnline()) return;
        const bInv = this.bot.getComponent("minecraft:inventory")?.container;
        const bEq = this.bot.getComponent("minecraft:equippable");
        const pInv = player.getComponent("minecraft:inventory")?.container;
        if (!bInv || !pInv) return;

        const getSlotItem = () => {
            if (meta.kind === "equip") return bEq?.getEquipment(meta.equipSlot) || null;
            return bInv.getItem(meta.slotIdx) || null;
        };
        const setSlotItem = (nextItem) => {
            if (meta.kind === "equip") bEq?.setEquipment(meta.equipSlot, nextItem || undefined);
            else bInv.setItem(meta.slotIdx, nextItem || undefined);
            this.saveInventoryToWorld?.(true);
        };

        const curItem = getSlotItem();
        const pSlot = Number(player.selectedSlotIndex || 0);
        const handItem = pInv.getItem(pSlot);

        if (!curItem) {
            const emptyForm = new ActionFormData()
                .title(AAIP_MENU_FLAG + this.getBotName() + " - " + meta.label)
                .body(
                    "§7Slot ini kosong.\n§fDi tanganmu: "
                    + (handItem ? ("§e" + formatItemDisplayName(handItem) + " x" + handItem.amount) : "§8(Kosong)")
                );
            if (handItem) {
                emptyForm.button("§a[MASUKKAN] §fTaruh " + formatItemDisplayName(handItem) + " ke slot ini", getItemTexturePath(handItem.typeId));
            }
            emptyForm.button(tr("§7[<] §fKembali ke Grid Tas", "§7[<] §fBack to Inventory Grid"), "textures/blocks/chest_front");

            emptyForm.show(player).then((r) => {
                if (r.canceled || r.selection === undefined) return;
                if (handItem && r.selection === 0) {
                    this.transferPlayerHandToBot(player, meta);
                }
                this.openBotInventoryGrid(player);
            }).catch(() => {});
            return;
        }

        const itemName = formatItemDisplayName(curItem);
        const ench = getEnchantLines(curItem);
        const bodyLines = [
            "§fItem: §e" + itemName + " §7x" + curItem.amount,
            "§7Lokasi: §b" + meta.label
        ];
        if (ench.length > 0) bodyLines.push("§7Enchant: " + ench.join("§7, "));
        const dur = getDurabilityLine(curItem);
        if (dur) bodyLines.push(dur);

        const actions = [];
        const form = new ActionFormData()
            .title(AAIP_MENU_FLAG + this.getBotName() + " - " + itemName)
            .body(bodyLines.join("\n"));

        form.button("§a[AMBIL SEMUA] §fPindahkan x" + curItem.amount + " ke tasmu", getItemTexturePath(curItem.typeId));
        actions.push("take_all");

        if (curItem.amount > 1) {
            const half = Math.max(1, Math.floor(curItem.amount / 2));
            form.button("§b[AMBIL SEPARUH] §fAmbil x" + half + " ke tasmu", "textures/items/emerald");
            actions.push("take_half");
        }

        if (handItem) {
            form.button("§e[TUKAR] §fTukar dengan " + formatItemDisplayName(handItem) + " di tanganmu", getItemTexturePath(handItem.typeId));
            actions.push("swap_hand");
        }

        if (meta.kind === "container" && meta.isHotbar) {
            form.button("§d[PEGANG] §fPaksa bot memegang slot ini", "textures/items/diamond_sword");
            actions.push("select_hotbar");
        }

        form.button("§c[DROP] §fJatuhkan item ini ke tanah", "textures/ui/cancel");
        actions.push("drop_slot");

        form.button(tr("§7[<] §fKembali ke Grid Tas", "§7[<] §fBack to Inventory Grid"), "textures/blocks/chest_front");
        actions.push("back");

        form.show(player).then((r) => {
            if (r.canceled || r.selection === undefined) return;
            const act = actions[r.selection];
            const fresh = getSlotItem();
            if (!fresh && act !== "back") {
                this.openBotInventoryGrid(player);
                return;
            }

            if (act === "take_all") {
                const leftover = pInv.addItem(fresh.clone());
                setSlotItem(leftover || undefined);
                player.sendMessage("§a[Tas Bot] §fMengambil §e" + itemName + " §fdari §d" + this.getBotName() + "§f.");
            } else if (act === "take_half") {
                const takeQty = Math.max(1, Math.floor(fresh.amount / 2));
                const taken = fresh.clone();
                taken.amount = takeQty;
                const remain = fresh.clone();
                remain.amount = fresh.amount - takeQty;
                const leftover = pInv.addItem(taken);
                if (leftover) remain.amount += leftover.amount;
                setSlotItem(remain.amount > 0 ? remain : undefined);
                player.sendMessage("§a[Tas Bot] §fMengambil §e" + itemName + " x" + takeQty + " §fdari §d" + this.getBotName() + "§f.");
            } else if (act === "swap_hand") {
                this.transferPlayerHandToBot(player, meta);
            } else if (act === "select_hotbar") {
                try { this.bot.selectedSlotIndex = meta.slotIdx; } catch {}
                player.sendMessage("§d[Tas Bot] §f" + this.getBotName() + " sekarang memegang §e" + itemName + "§f.");
            } else if (act === "drop_slot") {
                try {
                    const dim = this.bot.dimension || player.dimension;
                    dim.spawnItem(fresh.clone(), {
                        x: this.bot.location.x,
                        y: this.bot.location.y + 1.0,
                        z: this.bot.location.z
                    });
                    setSlotItem(undefined);
                    player.sendMessage("§e[Tas Bot] §fMenjatuhkan §e" + itemName + " §fdari tas " + this.getBotName() + ".");
                } catch {}
            }
            this.openBotInventoryGrid(player);
        }).catch(() => {});
    }
};
