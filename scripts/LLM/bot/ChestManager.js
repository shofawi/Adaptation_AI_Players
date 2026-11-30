import { BlockVolume, EquipmentSlot, ItemStack, TicksPerSecond, world } from "@minecraft/server";
import { LOG_TYPES, CHEST_BLOCK_TYPES, dist3 } from "LLM/bot/BotConstants";

export const ChestManager = {
    // =========================================================================
    // ZONA AMAN RUMAH (2-Titik Pos1->Pos2 + Custom Radius + Anti-Grief Global + Buka Pintu Otomatis)
    // =========================================================================
    saveSafeZones() {
        try {
            world.setDynamicProperty("ahmad_safe_zones", JSON.stringify(this.safeZones.slice(0, 20)));
            world.setDynamicProperty("ahmad_no_break", !!this.noBreakMode);
            world.setDynamicProperty("ahmad_creeper_shield", !!this.creeperZoneShield);
            world.setDynamicProperty("ahmad_creeper_repair", !!this.creeperAutoRepair);
            this.fleet?.syncSharedZonesFrom?.(this);
        } catch (err) {
            console.warn("[RealBotManager] saveSafeZones warn:", err?.message || err);
        }
    },

    // Cek khusus apakah koordinat berada di dalam kotak Zona Aman Rumah (tidak termasuk global noBreakMode)
    isPosInSafeZoneOnly(pos, dimId = "minecraft:overworld") {
        if (!pos || !Array.isArray(this.safeZones) || this.safeZones.length === 0) return false;
        const x = Math.floor(pos.x);
        const z = Math.floor(pos.z);
        const dId = dimId || "minecraft:overworld";
        for (const zn of this.safeZones) {
            if (zn.dimId && zn.dimId !== dId) continue;
            if (x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ) return true;
        }
        return false;
    },

    enqueueMagicCreeperHeal(snaps, readyTick) {
        if (!Array.isArray(snaps) || snaps.length === 0) return;
        const existingKeys = new Set(this.magicHealQueue.map((s) => s.dimId + ":" + s.x + "," + s.y + "," + s.z));
        let added = 0;
        for (const s of snaps) {
            if (this.magicHealQueue.length >= 700) break;
            const k = (s.dimId || "minecraft:overworld") + ":" + s.x + "," + s.y + "," + s.z;
            if (existingKeys.has(k)) continue;
            existingKeys.add(k);
            this.magicHealQueue.push({ ...s, readyTick });
            added++;
        }
        if (added > 0) {
            this.notify("§d✨ [Magic Heal] §fKawah ledakan (§e" + added + " blok§f) akan pulih otomatis...");
        }
    },

    tickMagicCreeperHeal() {
        if (!Array.isArray(this.magicHealQueue) || this.magicHealQueue.length === 0) return;
        const now = Main.currentTick;
        const idx = this.magicHealQueue.findIndex((s) => now >= (s.readyTick || 0));
        if (idx < 0) return;

        const step = this.magicHealQueue.splice(idx, 1)[0];
        if (!step) return;
        try {
            const dim = world.getDimension(step.dimId || "minecraft:overworld");
            const pos = { x: step.x, y: step.y, z: step.z };
            const center = { x: step.x + 0.5, y: step.y + 0.5, z: step.z + 0.5 };
            const cur = dim.getBlock(pos);
            if (!cur) return;
            // Jika sudah terisi blok padat lain -> lewati
            if (!cur.isAir && !this.isPassableBlock(cur) && !this.isWaterBlock(cur)) return;

            // Anti-Suffocate: jika ada Player atau SimulatedPlayer bot di titik blok ini, angkat 1 blok ke atas dulu.
            try {
                const ents = dim.getEntities({ location: center, maxDistance: 1.25 });
                for (const ent of ents) {
                    if (!ent?.isValid) continue;
                    if (ent.typeId === "minecraft:player") {
                        const el = ent.location;
                        if (Math.floor(el.x) === step.x && Math.floor(el.z) === step.z && (Math.floor(el.y) === step.y || Math.floor(el.y) + 1 === step.y)) {
                            ent.teleport({ x: el.x, y: step.y + 1.08, z: el.z }, { dimension: dim });
                        }
                    }
                }
            } catch {}

            let placed = false;
            if (step.perm) {
                try { cur.setPermutation(step.perm); placed = true; } catch {}
            }
            if (!placed) {
                dim.setBlockType(pos, step.typeId || "minecraft:dirt");
            }
            const lid = (step.typeId || "").toLowerCase();
            const snd = (lid.includes("dirt") || lid.includes("grass") || lid.includes("sand"))
                ? "dig.grass"
                : ((lid.includes("wood") || lid.includes("plank") || lid.includes("log")) ? "dig.wood" : "dig.stone");
            try { dim.playSound(snd, center); } catch {}
        } catch {}
    },

    isPosProtected(pos, dimId = "minecraft:overworld") {
        if (this.noBreakMode) return true;
        if (!pos || !Array.isArray(this.safeZones) || this.safeZones.length === 0) return false;
        const x = Math.floor(pos.x);
        const z = Math.floor(pos.z);
        const dId = dimId || "minecraft:overworld";
        for (const zn of this.safeZones) {
            if (zn.dimId && zn.dimId !== dId) continue;
            if (x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ) return true;
        }
        return false;
    },

    isPlayerBuiltBlock(typeId) {
        if (!typeId) return false;
        const id = typeId.toLowerCase();
        const BUILT_KWS = [
            "_planks", "stripped_", "_stairs", "_slab", "_fence", "_wall", "_door", "_trapdoor",
            "glass", "wool", "concrete", "terracotta", "bricks", "stonebrick", "bed",
            "chest", "barrel", "shulker", "furnace", "smoker", "crafting_table", "bookshelf",
            "lantern", "carpet", "banner", "sign", "anvil", "enchanting", "brewing_stand",
            "jukebox", "hopper", "dropper", "dispenser", "campfire", "flower_pot",
            "iron_bars", "chain", "ladder", "scaffolding", "quartz_block", "polished_",
            "cut_copper", "copper_bulb", "chiseled_", "beacon", "bell", "lectern", "loom",
            "cartography_table", "smithing_table", "stonecutter", "grindstone", "composter"
        ];
        return BUILT_KWS.some((kw) => id.includes(kw));
    },

    setZonePos1(player) {
        if (!player?.isValid) return false;
        const l = player.location;
        const p1 = { x: Math.floor(l.x), y: Math.floor(l.y), z: Math.floor(l.z), dimId: player.dimension?.id || "minecraft:overworld" };
        this.pendingZonePos1.set(player.id, p1);
        player.sendMessage("§a[Zona Aman] §fPojok 1 (Pos 1) ditandai di §eX:" + p1.x + " Z:" + p1.z + "§f! Sekarang jalan ke pojok seberang rumah lalu pilih §bTandai Pojok 2 (Pos 2)§f.");
        return true;
    },

    setZonePos2(player, customName = "") {
        if (!player?.isValid) return false;
        const p1 = this.pendingZonePos1.get(player.id);
        if (!p1) {
            player.sendMessage("§e[Zona Aman] Tandai Pojok 1 (Pos 1) dulu sebelum Pojok 2!");
            return false;
        }
        const l = player.location;
        const p2 = { x: Math.floor(l.x), z: Math.floor(l.z), dimId: player.dimension?.id || "minecraft:overworld" };
        if (p1.dimId !== p2.dimId) {
            player.sendMessage("§c[Zona Aman] Pos 1 dan Pos 2 harus di dimensi yang sama!");
            return false;
        }
        const minX = Math.min(p1.x, p2.x);
        const maxX = Math.max(p1.x, p2.x);
        const minZ = Math.min(p1.z, p2.z);
        const maxZ = Math.max(p1.z, p2.z);
        const w = maxX - minX + 1;
        const d = maxZ - minZ + 1;
        const idx = this.safeZones.length + 1;
        const zone = {
            id: "Z" + Date.now().toString(36).slice(-4),
            name: (customName || ("Rumah " + idx)).slice(0, 24),
            minX, maxX, minZ, maxZ,
            y: Math.floor(l.y),
            dimId: p2.dimId
        };
        this.safeZones.push(zone);
        this.pendingZonePos1.delete(player.id);
        this.saveSafeZones();
        world.sendMessage("§a[Zona Aman] §fZona §e" + zone.name + " §fdisimpan! Area §bX:" + minX + ".." + maxX + " Z:" + minZ + ".." + maxZ + " §7(" + w + "x" + d + " blok) — Ahmad dilarang merusak blok di sini (hanya boleh kelola chest/furnace/pintu)!");
        return true;
    },

    addRadiusSafeZone(player, radius = 25, customName = "") {
        const ref = player?.isValid ? player.location : this.bot?.location;
        if (!ref) return false;
        const r = Math.max(5, Math.min(200, Math.floor(Number(radius) || 25)));
        const cx = Math.floor(ref.x);
        const cz = Math.floor(ref.z);
        const dimId = (player?.dimension || this.bot?.dimension)?.id || "minecraft:overworld";
        const idx = this.safeZones.length + 1;
        const zone = {
            id: "Z" + Date.now().toString(36).slice(-4),
            name: (customName || ("Rumah " + idx)).slice(0, 24),
            minX: cx - r, maxX: cx + r,
            minZ: cz - r, maxZ: cz + r,
            y: Math.floor(ref.y),
            dimId
        };
        this.safeZones.push(zone);
        this.saveSafeZones();
        world.sendMessage("§a[Zona Aman] §fZona §e" + zone.name + " §f(radius " + r + " blok) disimpan di §bX:" + zone.minX + ".." + zone.maxX + " Z:" + zone.minZ + ".." + zone.maxZ + "§f!");
        return true;
    },

    setNoBreakMode(enabled, player = null) {
        this.noBreakMode = !!enabled;
        this.saveSafeZones();
        if (this.noBreakMode) {
            try { this.bot?.stopBreakingBlock(); } catch {}
            this.breakingLoc = null;
            this.escapeBreakingLoc = null;
            world.sendMessage("§6[Mode Pengurus Chest] §aAKTIF§f, " + this.getBotName() + " dilarang menghancurkan/menaruh blok di mana pun (hanya kelola chest, furnace, pintu & jaga keamanan)!");
        } else {
            world.sendMessage("§6[Mode Pengurus Chest] §cNONAKTIF§f, " + this.getBotName() + " boleh menambang & menebang lagi di luar Zona Aman Rumah.");
        }
        return true;
    },

    // Cari titik berdiri terbaik di LANTAI depan chest (mendukung tumpukan 4 chest vertikal tanpa salah naik atap atau ke balik dinding!)
    findChestStandSpot(dim, cPos, bLoc) {
        const offsets = [
            [1, 0], [-1, 0], [0, 1], [0, -1],
            [1, 1], [1, -1], [-1, 1], [-1, -1],
            [2, 0], [-2, 0], [0, 2], [0, -2],
            [2, 1], [2, -1], [-2, 1], [-2, -1],
            [1, 2], [-1, 2], [1, -2], [-1, -2]
        ];
        const cCenter = { x: cPos.x + 0.5, y: cPos.y + 0.5, z: cPos.z + 0.5 };
        const chestSet = new Set(CHEST_BLOCK_TYPES);
        let best = null;
        let bestScore = Infinity;

        for (const [dx, dz] of offsets) {
            const gx = cPos.x + dx;
            const gz = cPos.z + dz;
            // Utamakan lantai setinggi kaki Ahmad (bLoc.y), bukan tinggi puncak tumpukan chest!
            const gy = this.findGroundY(dim, gx, gz, Math.floor(bLoc.y), false);
            if (gy === null) continue;
            // Pastikan posisi berdiri benar-benar dalam jangkauan tangan (<= 4.9 blok) ke chest (termasuk chest ke-4 di atas!)
            const eyeAtSpot = { x: gx + 0.5, y: gy + 1.62, z: gz + 0.5 };
            const reach = dist3(eyeAtSpot, cCenter);
            if (reach > 4.9) continue;
            // Jangan berdiri di atas chest/barrel lain
            try {
                const floorBlk = dim.getBlock({ x: gx, y: gy - 1, z: gz });
                if (floorBlk && chestSet.has(floorBlk.typeId)) continue;
            } catch {}

            const spot = { x: gx + 0.5, y: gy, z: gz + 0.5 };
            const dyFloor = Math.abs(gy - bLoc.y);
            const distFromBot = Math.hypot(spot.x - bLoc.x, spot.z - bLoc.z);
            let fullPathBonus = 0;
            try {
                const navCheck = this.bot.navigateToLocation(spot, 1.0);
                if (navCheck && navCheck.isFullPath) fullPathBonus = -30;
            } catch {}
            const score = dyFloor * 5 + distFromBot + reach * 0.8 + fullPathBonus;
            if (score < bestScore) {
                bestScore = score;
                best = spot;
            }
        }
        return best;
    },

    getItemCategory(typeId) {
        const id = (typeId || "").toLowerCase();
        if (id.includes("diamond") || id.includes("iron") || id.includes("gold") || id.includes("emerald")
            || id.includes("coal") || id.includes("charcoal") || id.includes("redstone") || id.includes("lapis")
            || id.includes("copper") || id.includes("quartz") || id.includes("netherite") || id.includes("amethyst")) return "ore";
        if (id.includes("cooked_") || id.includes("beef") || id.includes("pork") || id.includes("mutton")
            || id.includes("chicken") || id.includes("rabbit") || id.includes("salmon") || id.includes("cod")
            || id.includes("bread") || id.includes("potato") || id.includes("carrot") || id.includes("apple")
            || id.includes("wheat") || id.includes("berries") || id.includes("melon")) return "food";
        if (id.includes("_log") || id.includes("_planks") || id.includes("sapling") || id.includes("stick")
            || id.includes("_wood") || id.includes("bamboo")) return "wood";
        if (id.includes("stone") || id.includes("deepslate") || id.includes("dirt") || id.includes("gravel")
            || id.includes("sand") || id.includes("andesite") || id.includes("diorite") || id.includes("granite")
            || id.includes("tuff") || id.includes("clay") || id.includes("obsidian")) return "stone";
        if (id.includes("_sword") || id.includes("_pickaxe") || id.includes("_axe") || id.includes("_shovel")
            || id.includes("_hoe") || id.includes("_helmet") || id.includes("_chestplate") || id.includes("_leggings")
            || id.includes("_boots") || id.includes("shield") || id.includes("bow") || id.includes("arrow")) return "gear";
        if (id.includes("bone") || id.includes("string") || id.includes("gunpowder") || id.includes("ender_pearl")
            || id.includes("slime") || id.includes("leather") || id.includes("wool") || id.includes("feather")
            || id.includes("ink_sac") || id.includes("blaze")) return "mob";
        return "misc";
    },

    findNearestChestWithSpace(dim, center, radius = 20, sampleTypeIds = null, zoneBounds = null) {
        const cx = Math.floor(center.x);
        const cy = Math.floor(center.y);
        const cz = Math.floor(center.z);
        const safeR = Math.min(radius, 20); // 41x17x41 = 28.577 < 32.768!
        const sampleSet = (Array.isArray(sampleTypeIds) && sampleTypeIds.length > 0) ? new Set(sampleTypeIds) : null;
        const sampleCats = sampleSet ? new Set([...sampleSet].map((id) => this.getItemCategory(id))) : null;
        let bestWithSpace = null;
        let bestSpaceScore = Infinity;
        try {
            const vol = new BlockVolume(
                { x: cx - safeR, y: Math.max(-60, cy - 8), z: cz - safeR },
                { x: cx + safeR, y: Math.min(315, cy + 8), z: cz + safeR }
            );
            const found = dim.getBlocks(vol, { includeTypes: CHEST_BLOCK_TYPES }, true);
            for (const pos of found.getBlockLocationIterator()) {
                if (this.isBlockBlacklisted(pos)) continue;
                if (zoneBounds && (pos.x < zoneBounds.minX || pos.x > zoneBounds.maxX || pos.z < zoneBounds.minZ || pos.z > zoneBounds.maxZ)) {
                    continue;
                }
                try {
                    const blk = dim.getBlock(pos);
                    const c = blk?.getComponent("minecraft:inventory")?.container;
                    if (!c) continue;
                    const horizD = Math.hypot(pos.x + 0.5 - center.x, pos.z + 0.5 - center.z);
                    const dy = Math.abs(pos.y - cy);

                    // Smart Chest Sorting: prioritas besar jika chest sudah berisi item sejenis (-28) atau satu kategori (-14)!
                    let hasMatchingItem = false;
                    let hasMatchingCat = false;
                    let hasPartialStackRoom = false;
                    let isCompletelyEmpty = c.emptySlotsCount === c.size;
                    if (sampleSet) {
                        for (let s = 0; s < c.size; s++) {
                            const cit = c.getItem(s);
                            if (!cit) continue;
                            if (sampleSet.has(cit.typeId)) {
                                hasMatchingItem = true;
                                if (cit.amount < cit.maxAmount) hasPartialStackRoom = true;
                            } else if (sampleCats && sampleCats.has(this.getItemCategory(cit.typeId))) {
                                hasMatchingCat = true;
                            }
                        }
                    }

                    const hasSpace = c.emptySlotsCount > 0 || hasPartialStackRoom;
                    if (hasSpace) {
                        const sortBonus = hasMatchingItem ? -28 : (hasMatchingCat ? -14 : (isCompletelyEmpty ? -2 : 0));
                        const score = horizD + dy * 1.2 + sortBonus;
                        if (score < bestSpaceScore) {
                            bestSpaceScore = score;
                            bestWithSpace = { x: pos.x, y: pos.y, z: pos.z };
                        }
                    }
                } catch {}
            }
        } catch {}
        return bestWithSpace;
    },

    getSampleItemIdsForStore(filter = "all") {
        const container = this.bot?.getComponent("minecraft:inventory")?.container;
        if (!container) return [];
        const spec = this.parseItemFilterSpec(filter);
        const keepAmounts = (spec.mode === "all" || spec.mode === "all_force")
            ? this.buildKeepAmountsForStore(container, spec.mode === "all_force")
            : null;
        const ids = [];
        for (let i = 0; i < container.size; i++) {
            const it = container.getItem(i);
            if (!it) continue;
            const id = it.typeId.toLowerCase();
            if (id === "minecraft:enchanted_golden_apple" || id.includes("admin_tool") || id.includes("onboarding_book")) continue;
            if (spec.mode === "all" || spec.mode === "all_force") {
                if (it.amount - (keepAmounts[i] || 0) <= 0) continue;
            } else if (this.getItemMatchPriority(id, spec.tokens) <= 0) {
                continue;
            }
            if (!ids.includes(it.typeId)) ids.push(it.typeId);
        }
        return ids;
    },

    startStoreChest(filter = "all", player = null, zoneBounds = null, presetChest = null) {
        if (!this.isOnline()) return false;
        const dim = this.bot.dimension || overworld;
        const sampleIds = this.getSampleItemIdsForStore(filter);
        const chest = presetChest || this.findNearestChestWithSpace(dim, this.bot.location, 20, sampleIds, zoneBounds);
        if (!chest) {
            this.notify("§e[Chest] §5" + this.getBotName() + " §ftidak menemukan chest/barrel dengan slot kosong" + (zoneBounds ? " di dalam Zona Aman!" : " dalam radius 20 blok!"));
            return false;
        }
        // Jika Base rumah belum pernah diset -> otomatis ingat lokasi dekat chest ini sebagai Base permanen!
        if (!this.homeLocation) {
            this.homeLocation = { x: chest.x, y: chest.y, z: chest.z };
            try { world.setDynamicProperty(this.getHomeKey(), JSON.stringify(this.homeLocation)); } catch {}
            this.notify("§a[Base Otomatis] §5" + this.getBotName() + " §fmenyimpan lokasi rumah dekat chest §eX:" + chest.x + " Y:" + chest.y + " Z:" + chest.z + "§f!");
        }
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.storeChestFilter = String(filter || "all").toLowerCase().trim() || "all";
        this.storeChestTarget = chest;
        this.storeChestZone = zoneBounds || null;
        this.lastChestNavTick = 0;
        this.chestStuckTicks = 0;
        this.chestLastDist = Infinity;
        this.targetPlayer = player || this.targetPlayer;
        this.mode = "store_chest";
        this.modeExpiresTick = Main.currentTick + 90 * TicksPerSecond;
        this.idleTicks = 0;
        this.lastMovePos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        this.notify("§e[Chest] §5" + this.getBotName() + " §fmenuju chest di X:" + chest.x + " Y:" + chest.y + " Z:" + chest.z + " untuk menyimpan barang...");
        return true;
    },

    tickStoreChestMode(dim, bLoc) {
        if (!this.storeChestTarget) {
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        const cPos = this.storeChestTarget;
        const cCenter = { x: cPos.x + 0.5, y: cPos.y + 0.5, z: cPos.z + 0.5 };
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
        const d = dist3(eyeLoc, cCenter);
        const wallBetween = d <= 5.0 && this.isBlockedByWallToPos(dim, bLoc, cPos);
        this.lastActionLabel = "store_chest(" + Math.round(d) + "m)";

        if (d > 5.0 || wallBetween) {
            const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
            this.tryOpenNearbyDoor(dim, fx, fy, fz);

            // Deteksi nyangkut nyata (jarak ke chest tidak berkurang!) agar tidak pernah looping!
            if (d < this.chestLastDist - 0.5) {
                this.chestLastDist = d;
                this.chestStuckTicks = 0;
            } else {
                this.chestStuckTicks += 10;
            }

            // HANYA gali tangga naik jika BENAR-BENAR di bawah tanah (>5 blok di bawah chest & di luar zona aman) — BUKAN karena tumpukan 4 chest vertikal di ruang penyimpanan!
            const inProtected = this.noBreakMode || this.isPosProtected(bLoc, dim?.id);
            const openSky = this.hasOpenSkyAbove(dim, fx, fy, fz, 96);
            if (!inProtected && bLoc.y < cPos.y - 5 && (!openSky || this.ascentHeading >= 0 || this.chestStuckTicks >= 30)) {
                if (this.digStaircaseUp(dim, bLoc, cPos.x, cPos.z, cPos.y)) return;
            }

            // Jika sedang memutar lewat pintu rumah -> beri waktu ekstra (9 detik) agar sempat memutar & masuk pintu!
            const stuckLimit = this.doorWaypoint ? 180 : 120;
            if (this.chestStuckTicks >= stuckLimit) {
                this.blacklistBlock(cPos, 35);
                this.doorWaypoint = null;
                this.chestStuckTicks = 0;
                this.chestLastDist = Infinity;
                const nextChest = this.findNearestChestWithSpace(dim, bLoc, 20, this.getSampleItemIdsForStore(this.storeChestFilter), this.storeChestZone);
                if (nextChest) {
                    this.storeChestTarget = nextChest;
                    this.lastChestNavTick = 0;
                } else {
                    this.storeChestTarget = null;
                    this.storeChestZone = null;
                    if (this.milestoneLoop?.active) {
                        this.stopMilestoneLoop("Semua chest terjangkau di Zona Aman '" + this.milestoneLoop.zoneName + "' penuh/terhalang → Rekursif Milestone berhenti otomatis, Ahmad kembali ke mode bebas (free)!");
                    } else {
                        this.notify("§e[Chest] Tidak bisa menjangkau chest kosong di sekitar X:" + cPos.x + " Z:" + cPos.z + ".");
                        this.setMode("free", this.targetPlayer, 0, "all", false);
                    }
                }
                return;
            }

            const stand = this.findChestStandSpot(dim, cPos, bLoc);
            const destPos = stand ? { x: stand.x, y: stand.y, z: stand.z } : { x: cCenter.x, y: bLoc.y, z: cCenter.z };

            // PRIORITAS: Jika terhalang tembok rumah / pintu tertutup -> CARI PINTU DEPAN, jalan memutar ke pintu, buka pintu, lalu masuk ke chest!
            if (this.doorWaypoint || wallBetween || this.chestStuckTicks >= 20) {
                if (this.navigateViaHouseDoor(dim, bLoc, destPos, wallBetween)) {
                    return;
                }
            }

            if (Main.currentTick - this.lastChestNavTick >= 20) {
                this.lastChestNavTick = Main.currentTick;
                let ok = false;
                try {
                    const direct = this.bot.navigateToLocation(destPos, 1.0);
                    if (direct?.isFullPath) ok = true;
                } catch {}
                if (!ok && this.navigateViaHouseDoor(dim, bLoc, destPos, true)) {
                    return;
                }
                if (!ok) ok = this.navigateSmart(dim, destPos.x, destPos.z, destPos.y, 1.0, false);
                if (!ok) ok = this.walkTowardPoint(dim, bLoc, destPos.x, destPos.z);

                if (!ok && this.chestStuckTicks >= 80 && !this.doorWaypoint) {
                    this.blacklistBlock(cPos, 35);
                    this.chestStuckTicks = 0;
                    this.chestLastDist = Infinity;
                    const nextChest = this.findNearestChestWithSpace(dim, bLoc, 20, this.getSampleItemIdsForStore(this.storeChestFilter), this.storeChestZone);
                    if (nextChest) {
                        this.storeChestTarget = nextChest;
                        this.lastChestNavTick = 0;
                    } else {
                        this.storeChestTarget = null;
                        this.storeChestZone = null;
                        if (this.milestoneLoop?.active) {
                            this.stopMilestoneLoop("Semua chest terjangkau di Zona Aman '" + this.milestoneLoop.zoneName + "' penuh/terhalang → Rekursif Milestone berhenti otomatis, Ahmad kembali ke mode bebas (free)!");
                        } else {
                            this.notify("§e[Chest] Tidak bisa menjangkau chest di X:" + cPos.x + " Z:" + cPos.z + ".");
                            this.setMode("free", this.targetPlayer, 0, "all", false);
                        }
                    }
                }
            }
            return;
        }
        this.doorWaypoint = null;
        this.chestStuckTicks = 0;
        this.chestLastDist = Infinity;

        // Sudah dekat chest -> masukkan barang memakai kebijakan Default-Store + Keep-Minimum + Exact Count!
        let chestBecameFull = false;
        let remainingAfter = 0;
        try {
            this.bot.stopMoving();
            this.bot.lookAtBlock(cPos);
            const blk = dim.getBlock(cPos);
            const chestContainer = blk?.getComponent("minecraft:inventory")?.container;
            const botContainer = this.bot.getComponent("minecraft:inventory")?.container;
            if (!chestContainer || !botContainer) {
                this.storeChestTarget = null;
                this.setMode("free", this.targetPlayer, 0, "all", false);
                return;
            }
            this.recordChestInventorySnapshot?.(dim?.id || "minecraft:overworld", cPos, chestContainer);

            const spec = this.parseItemFilterSpec(this.storeChestFilter || "all");
            // Untuk store_chest mode normal (all), buang sampah murni dulu supaya chest tidak penuh rotten flesh/seeds!
            if (spec.mode === "all") {
                this.declutterInventory(false);
            }
            const keepAmounts = (spec.mode === "all" || spec.mode === "all_force")
                ? this.buildKeepAmountsForStore(botContainer, spec.mode === "all_force")
                : null;

            const candidates = [];
            for (let i = 0; i < botContainer.size; i++) {
                const it = botContainer.getItem(i);
                if (!it) continue;
                const id = it.typeId.toLowerCase();
                if (id === "minecraft:enchanted_golden_apple" || id.includes("admin_tool") || id.includes("onboarding_book")) continue;

                let avail = it.amount;
                let prio = 2;
                if (spec.mode === "all" || spec.mode === "all_force") {
                    avail = it.amount - (keepAmounts[i] || 0);
                    if (avail <= 0) continue;
                } else {
                    prio = this.getItemMatchPriority(id, spec.tokens);
                    if (prio <= 0) continue;
                }
                candidates.push({ slot: i, prio, avail });
            }
            candidates.sort((a, b) => b.prio - a.prio);

            let remaining = spec.maxCount;
            let totalMoved = 0;
            const movedMap = new Map();

            for (const cand of candidates) {
                if (remaining <= 0) break;
                const it = botContainer.getItem(cand.slot);
                if (!it) continue;
                const take = Math.min(cand.avail, it.amount, remaining);
                if (take <= 0) continue;

                const moveStack = new ItemStack(it.typeId, take);
                const leftover = chestContainer.addItem(moveStack);
                const movedNow = take - (leftover ? leftover.amount : 0);
                if (movedNow > 0) {
                    if (movedNow >= it.amount) {
                        botContainer.setItem(cand.slot, undefined);
                    } else {
                        it.amount -= movedNow;
                        botContainer.setItem(cand.slot, it);
                    }
                    totalMoved += movedNow;
                    remaining -= movedNow;
                    const shortName = it.typeId.replace("minecraft:", "");
                    movedMap.set(shortName, (movedMap.get(shortName) || 0) + movedNow);
                }
                if (leftover && leftover.amount > 0) {
                    chestBecameFull = true;
                }
            }
            remainingAfter = remaining;

            try { dim.playSound("random.chestclosed", cCenter); } catch {}
            if (totalMoved > 0) {
                const list = [...movedMap.entries()].slice(0, 6).map(([k, v]) => k + " x" + v).join(", ");
                this.notify("§a[Chest] §5" + this.getBotName() + " §fmenyimpan §e" + list + " §fke chest!");
            } else {
                this.notify("§e[Chest] Tidak ada barang baru yang perlu disimpan (atau chest sudah penuh).");
            }
        } catch (err) {
            console.warn("[RealBotManager] storeChest warn:", err?.message || err);
        }

        // Jika chest ini penuh & masih ada sisa barang -> otomatis lanjut ke chest kosong terdekat berikutnya!
        if (chestBecameFull && remainingAfter > 0) {
            this.blacklistBlock(cPos, 60);
            const nextSampleIds = this.getSampleItemIdsForStore(this.storeChestFilter);
            if (nextSampleIds.length > 0) {
                const nextChest = this.findNearestChestWithSpace(dim, bLoc, 20, nextSampleIds, this.storeChestZone);
                if (nextChest) {
                    // Perbarui sisa kuota jika tadinya pakai angka spesifik
                    const prevSpec = this.parseItemFilterSpec(this.storeChestFilter);
                    if (Number.isFinite(prevSpec.maxCount) && Number.isFinite(remainingAfter)) {
                        const baseName = prevSpec.mode === "filtered" ? prevSpec.tokens.join(" ") : prevSpec.mode;
                        this.storeChestFilter = baseName + ":" + remainingAfter;
                    }
                    this.storeChestTarget = nextChest;
                    this.lastChestNavTick = 0;
                    this.chestStuckTicks = 0;
                    this.chestLastDist = Infinity;
                    this.notify("§e[Chest] Chest penuh, lanjut simpan sisa ke chest X:" + nextChest.x + " Y:" + nextChest.y + " Z:" + nextChest.z + "...");
                    return;
                }
                // Tidak ada chest lain dengan ruang tersisa di Zona Aman! Jika sedang Milestone Rekursif -> otomatis STOP & kembali ke mode free!
                if (this.milestoneLoop?.active && this.milestoneLoop.phase === "deposit") {
                    this.storeChestTarget = null;
                    this.storeChestZone = null;
                    this.stopMilestoneLoop("Semua chest di Zona Aman '" + this.milestoneLoop.zoneName + "' sudah penuh! Rekursif Milestone dimatikan otomatis → Ahmad kembali ke mode bebas (free).");
                    return;
                }
            }
        }

        this.storeChestTarget = null;
        const finishedZone = this.storeChestZone;
        this.storeChestZone = null;
        // Jika sedang dalam Mode Milestone Rekursif -> setor selesai, cek restock/craft armor dari chest Zona Aman, lalu lanjut tahap berikutnya!
        if (this.milestoneLoop?.active && this.milestoneLoop.phase === "deposit") {
            const zone = finishedZone || this.getMilestoneTargetZone();
            if (zone) {
                this.restockAndEquipFromSafeZone(dim, zone, bLoc);
                this.milestoneLoop.lastBasePrepTick = Main.currentTick;
            }
            this.milestoneLoop.cyclesDone = (this.milestoneLoop.cyclesDone || 0) + 1;
            this.saveMilestoneLoop();
            this.advanceMilestoneTask(false);
            return;
        }
        // Jika sedang dalam siklus Auto-Haul (Tambang/Berburu -> Masak -> Setor Chest -> Lanjut lagi!):
        if (this.haulConfig && this.haulConfig.phase === "deposit") {
            const cfg = this.haulConfig;
            cfg.cyclesDone = (cfg.cyclesDone || 0) + 1;
            const label = cfg.mineMode === "hunt"
                ? ("makanan/" + (cfg.huntFilter === "cow" ? "steak" : (cfg.huntFilter || "food")))
                : cfg.mineMode.replace("mining_", "");
            if (cfg.mineSpot) {
                cfg.phase = "go_back";
                this.haulReturnTicks = 0;
                this.mode = "haul_goback";
                this.modeExpiresTick = Main.currentTick + 3600 * TicksPerSecond;
                this.notify("§a[Siklus #" + cfg.cyclesDone + " Selesai!] §5" + this.getBotName() + " §fselesai setor ke chest → kembali ke lokasi §e" + label + " §7(X:" + cfg.mineSpot.x + " Z:" + cfg.mineSpot.z + ")!");
            } else {
                cfg.phase = "mine";
                this.mode = cfg.mineMode;
                if (cfg.mineMode === "hunt" && cfg.huntFilter) this.huntFilter = cfg.huntFilter;
                this.modeExpiresTick = Main.currentTick + 3600 * TicksPerSecond;
                this.notify("§a[Siklus #" + cfg.cyclesDone + " Selesai!] §5" + this.getBotName() + " §fselesai setor ke chest → lanjut mencari §e" + label + "§f!");
            }
            return;
        }
        if (this.planQueue.length > 0) this.advancePlan(true);
        else this.setMode("free", this.targetPlayer, 0, "all", false);
    },

    // AMBIL BARANG DARI CHEST (fetch_chest): kebalikan store_chest, mendukung jumlah tepat misal "iron:10" / "diamond:5"!
    findChestContainingItems(dim, center, radius = 18, spec = null) {
        const cx = Math.floor(center.x);
        const cy = Math.floor(center.y);
        const cz = Math.floor(center.z);
        const safeR = Math.min(radius, 18); // 37x17x37 = 23.273 < 32.768
        let best = null;
        let bestDist = Infinity;
        try {
            const vol = new BlockVolume(
                { x: cx - safeR, y: Math.max(-60, cy - 8), z: cz - safeR },
                { x: cx + safeR, y: Math.min(315, cy + 8), z: cz + safeR }
            );
            const found = dim.getBlocks(vol, { includeTypes: CHEST_BLOCK_TYPES }, true);
            for (const pos of found.getBlockLocationIterator()) {
                if (this.isBlockBlacklisted(pos)) continue;
                try {
                    const blk = dim.getBlock(pos);
                    const c = blk?.getComponent("minecraft:inventory")?.container;
                    if (!c) continue;
                    let hasMatch = false;
                    for (let i = 0; i < c.size; i++) {
                        const it = c.getItem(i);
                        if (!it) continue;
                        if (!spec || spec.mode === "all" || spec.mode === "all_force") {
                            hasMatch = true;
                            break;
                        }
                        if (this.getItemMatchPriority(it.typeId, spec.tokens) > 0) {
                            hasMatch = true;
                            break;
                        }
                    }
                    if (!hasMatch) continue;
                    const d = dist3(center, { x: pos.x + 0.5, y: pos.y + 0.5, z: pos.z + 0.5 });
                    if (d < bestDist) {
                        bestDist = d;
                        best = { x: pos.x, y: pos.y, z: pos.z };
                    }
                } catch {}
            }
        } catch {}
        return best;
    },

    startFetchChest(filter = "all", player = null) {
        if (!this.isOnline()) return false;
        const dim = this.bot.dimension || overworld;
        const spec = this.parseItemFilterSpec(filter);
        const chest = this.findChestContainingItems(dim, this.bot.location, 18, spec);
        if (!chest) {
            this.notify("§e[Fetch Chest] §5" + this.getBotName() + " §ftidak menemukan chest yang berisi §e" + (filter || "barang") + " §fdalam radius 18 blok!");
            return false;
        }
        try { this.bot.stopMoving(); } catch {}
        try { this.bot.stopBreakingBlock(); } catch {}
        this.breakingLoc = null;
        this.breakingTypeId = null;
        this.fetchChestFilter = String(filter || "all").toLowerCase().trim() || "all";
        this.fetchChestTarget = chest;
        this.lastChestNavTick = 0;
        this.chestStuckTicks = 0;
        this.chestLastDist = Infinity;
        this.targetPlayer = player || this.targetPlayer;
        this.mode = "fetch_chest";
        this.modeExpiresTick = Main.currentTick + 90 * TicksPerSecond;
        this.idleTicks = 0;
        this.lastMovePos = { x: this.bot.location.x, y: this.bot.location.y, z: this.bot.location.z };
        this.notify("§b[Fetch Chest] §5" + this.getBotName() + " §fmenuju chest di X:" + chest.x + " Y:" + chest.y + " Z:" + chest.z + " untuk mengambil §e" + this.fetchChestFilter + "§f...");
        return true;
    },

    tickFetchChestMode(dim, bLoc) {
        if (!this.fetchChestTarget) {
            this.setMode("free", this.targetPlayer, 0, "all", false);
            return;
        }
        const cPos = this.fetchChestTarget;
        const cCenter = { x: cPos.x + 0.5, y: cPos.y + 0.5, z: cPos.z + 0.5 };
        const eyeLoc = { x: bLoc.x, y: bLoc.y + 1.62, z: bLoc.z };
        const d = dist3(eyeLoc, cCenter);
        this.lastActionLabel = "fetch_chest(" + Math.round(d) + "m)";

        if (d > 5.0) {
            const fx = Math.floor(bLoc.x), fy = Math.floor(bLoc.y), fz = Math.floor(bLoc.z);
            this.tryOpenNearbyDoor(dim, fx, fy, fz);
            if (d < this.chestLastDist - 0.5) {
                this.chestLastDist = d;
                this.chestStuckTicks = 0;
            } else {
                this.chestStuckTicks += 10;
            }
            if (this.chestStuckTicks >= 100) {
                this.blacklistBlock(cPos, 35);
                this.chestStuckTicks = 0;
                this.chestLastDist = Infinity;
                const nextChest = this.findChestContainingItems(dim, bLoc, 20, this.parseItemFilterSpec(this.fetchChestFilter));
                if (nextChest) {
                    this.fetchChestTarget = nextChest;
                    this.lastChestNavTick = 0;
                } else {
                    this.fetchChestTarget = null;
                    this.notify("§e[Fetch Chest] Tidak bisa menjangkau chest di X:" + cPos.x + " Z:" + cPos.z + ".");
                    this.setMode("free", this.targetPlayer, 0, "all", false);
                }
                return;
            }
            if (Main.currentTick - this.lastChestNavTick >= 20) {
                this.lastChestNavTick = Main.currentTick;
                const stand = this.findChestStandSpot(dim, cPos, bLoc);
                const destX = stand ? stand.x : cCenter.x;
                const destZ = stand ? stand.z : cCenter.z;
                const destY = stand ? stand.y : bLoc.y;
                const ok = this.chestStuckTicks >= 40
                    ? this.walkTowardPoint(dim, bLoc, destX, destZ)
                    : (this.navigateSmart(dim, destX, destZ, destY, 1.0, false) || this.walkTowardPoint(dim, bLoc, destX, destZ));
                if (!ok && this.chestStuckTicks >= 60) {
                    this.blacklistBlock(cPos, 35);
                    this.fetchChestTarget = null;
                    this.notify("§e[Fetch Chest] Tidak bisa menjangkau chest di X:" + cPos.x + " Z:" + cPos.z + ".");
                    this.setMode("free", this.targetPlayer, 0, "all", false);
                }
            }
            return;
        }
        this.chestStuckTicks = 0;
        this.chestLastDist = Infinity;

        try {
            this.bot.stopMoving();
            this.bot.lookAtBlock(cPos);
            const blk = dim.getBlock(cPos);
            const chestContainer = blk?.getComponent("minecraft:inventory")?.container;
            const botContainer = this.bot.getComponent("minecraft:inventory")?.container;
            if (!chestContainer || !botContainer) {
                this.fetchChestTarget = null;
                this.setMode("free", this.targetPlayer, 0, "all", false);
                return;
            }
            this.recordChestInventorySnapshot?.(dim?.id || "minecraft:overworld", cPos, chestContainer);

            const spec = this.parseItemFilterSpec(this.fetchChestFilter || "all");
            const candidates = [];
            for (let i = 0; i < chestContainer.size; i++) {
                const it = chestContainer.getItem(i);
                if (!it) continue;
                const prio = (spec.mode === "all" || spec.mode === "all_force")
                    ? 2
                    : this.getItemMatchPriority(it.typeId, spec.tokens);
                if (prio > 0) candidates.push({ slot: i, prio });
            }
            candidates.sort((a, b) => b.prio - a.prio);

            let remaining = Number.isFinite(spec.maxCount) ? spec.maxCount : 64;
            let totalTaken = 0;
            const takenMap = new Map();

            for (const cand of candidates) {
                if (remaining <= 0) break;
                const it = chestContainer.getItem(cand.slot);
                if (!it) continue;
                const take = Math.min(it.amount, remaining);
                if (take <= 0) continue;

                const takeStack = new ItemStack(it.typeId, take);
                const leftover = botContainer.addItem(takeStack);
                const gotNow = take - (leftover ? leftover.amount : 0);
                if (gotNow > 0) {
                    if (gotNow >= it.amount) {
                        chestContainer.setItem(cand.slot, undefined);
                    } else {
                        it.amount -= gotNow;
                        chestContainer.setItem(cand.slot, it);
                    }
                    totalTaken += gotNow;
                    remaining -= gotNow;
                    const shortName = it.typeId.replace("minecraft:", "");
                    takenMap.set(shortName, (takenMap.get(shortName) || 0) + gotNow);
                }
                if (leftover && leftover.amount > 0) break; // tas Ahmad penuh
            }

            try { dim.playSound("random.chestclosed", cCenter); } catch {}
            if (totalTaken > 0) {
                const list = [...takenMap.entries()].slice(0, 6).map(([k, v]) => k + " x" + v).join(", ");
                this.notify("§a[Fetch Chest] §5" + this.getBotName() + " §fmengambil §e" + list + " §fdari chest!");
            } else {
                this.notify("§e[Fetch Chest] Tidak ada barang yang cocok di chest (atau tas " + this.getBotName() + " penuh).");
            }
        } catch (err) {
            console.warn("[RealBotManager] fetchChest warn:", err?.message || err);
        }

        this.fetchChestTarget = null;
        if (this.planQueue.length > 0) this.advancePlan(true);
        else this.setMode("free", this.targetPlayer, 0, "all", false);
    },

    findChestInSafeZone(dim, zone, refLoc, sampleIds) {
        if (!zone) return this.findNearestChestWithSpace(dim, refLoc, 20, sampleIds, null);
        // 1. Cek sekitar posisi Ahmad sekarang (dalam batas Zona Aman)
        let chest = this.findNearestChestWithSpace(dim, refLoc, 20, sampleIds, zone);
        if (chest) return chest;
        // 2. Cek sekitar lokasi chest yang pernah ditemukan sebelumnya di Zona Aman ini
        const cached = this.milestoneLoop?.cachedChestPos;
        if (cached) {
            chest = this.findNearestChestWithSpace(dim, cached, 18, sampleIds, zone);
            if (chest) return chest;
        }
        // 3. Jika Zona Aman besar (> 36 blok), scan pusat & 4 kuadran di dalam batas zona
        const cx = Math.floor((zone.minX + zone.maxX) / 2);
        const cz = Math.floor((zone.minZ + zone.maxZ) / 2);
        const refY = Math.floor(refLoc.y);
        const pts = [{ x: cx, y: refY, z: cz }];
        if ((zone.maxX - zone.minX) > 36 || (zone.maxZ - zone.minZ) > 36) {
            const qx1 = Math.floor((zone.minX + cx) / 2), qx2 = Math.floor((cx + zone.maxX) / 2);
            const qz1 = Math.floor((zone.minZ + cz) / 2), qz2 = Math.floor((cz + zone.maxZ) / 2);
            pts.push({ x: qx1, y: refY, z: qz1 }, { x: qx2, y: refY, z: qz1 }, { x: qx1, y: refY, z: qz2 }, { x: qx2, y: refY, z: qz2 });
        }
        for (const p of pts) {
            chest = this.findNearestChestWithSpace(dim, p, 20, sampleIds, zone);
            if (chest) return chest;
        }
        return null;
    },

    // Kumpulkan semua container chest yang berada di dalam batas Zona Aman (0% ubah blok rumah!)
    collectChestsInSafeZone(dim, zone, refLoc) {
        const seen = new Set();
        const result = [];
        const scanCenter = (center, radius) => {
            const cx = Math.floor(center.x);
            const cy = Math.floor(center.y);
            const cz = Math.floor(center.z);
            const safeR = Math.min(radius, 20);
            try {
                const vol = new BlockVolume(
                    { x: cx - safeR, y: Math.max(-60, cy - 8), z: cz - safeR },
                    { x: cx + safeR, y: Math.min(315, cy + 8), z: cz + safeR }
                );
                const found = dim.getBlocks(vol, { includeTypes: CHEST_BLOCK_TYPES }, true);
                for (const pos of found.getBlockLocationIterator()) {
                    if (zone && (pos.x < zone.minX || pos.x > zone.maxX || pos.z < zone.minZ || pos.z > zone.maxZ)) continue;
                    const key = pos.x + "," + pos.y + "," + pos.z;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    try {
                        const blk = dim.getBlock(pos);
                        const c = blk?.getComponent("minecraft:inventory")?.container;
                        if (c) result.push({ pos: { x: pos.x, y: pos.y, z: pos.z }, container: c });
                    } catch {}
                }
            } catch {}
        };
        scanCenter(refLoc, 20);
        if (this.milestoneLoop?.cachedChestPos) scanCenter(this.milestoneLoop.cachedChestPos, 18);
        if (zone) {
            const cx = Math.floor((zone.minX + zone.maxX) / 2);
            const cz = Math.floor((zone.minZ + zone.maxZ) / 2);
            const cy = Math.floor(refLoc.y);
            scanCenter({ x: cx, y: cy, z: cz }, 20);
            if ((zone.maxX - zone.minX) > 36 || (zone.maxZ - zone.minZ) > 36) {
                const qx1 = Math.floor((zone.minX + cx) / 2), qx2 = Math.floor((cx + zone.maxX) / 2);
                const qz1 = Math.floor((zone.minZ + cz) / 2), qz2 = Math.floor((cz + zone.maxZ) / 2);
                scanCenter({ x: qx1, y: cy, z: qz1 }, 20);
                scanCenter({ x: qx2, y: cy, z: qz1 }, 20);
                scanCenter({ x: qx1, y: cy, z: qz2 }, 20);
                scanCenter({ x: qx2, y: cy, z: qz2 }, 20);
            }
        }
        return result;
    },

    // PERSIAPAN & CRAFT ARMOR DARI CHEST ZONA AMAN (0% ubah blok rumah!):
    // 1) Ambil armor/tool/shield jadi yang lebih bagus; 2) Ambil iron/diamond/kayu secukupnya -> langsung craft armor & tool;
    // 3) Restock bekal esensial (20 kayu, 16 coal, 32 obor, 12 makanan matang); 4) Peringatan dini jika slot chest menipis (<10).
    restockAndEquipFromSafeZone(dim, zone, bLoc) {
        if (!this.isOnline() || !zone) return false;
        const botContainer = this.bot.getComponent("minecraft:inventory")?.container;
        const equippable = this.bot.getComponent("minecraft:equippable");
        if (!botContainer || !equippable) return false;

        const chests = this.collectChestsInSafeZone(dim, zone, bLoc);
        if (chests.length === 0) return false;

        let totalEmptySlots = 0;
        for (const ch of chests) totalEmptySlots += (ch.container.emptySlotsCount || 0);
        if (totalEmptySlots < 10) {
            this.notify("§e[Peringatan Chest] §fSlot kosong di Zona Aman §b'" + zone.name + "' §fmenipis (tersisa §c" + totalEmptySlots + " §fslot)!");
        }

        const pulledMap = new Map();
        const pullMatching = (pred, maxTake) => {
            let taken = 0;
            for (const ch of chests) {
                if (taken >= maxTake) break;
                const c = ch.container;
                for (let s = 0; s < c.size; s++) {
                    if (taken >= maxTake) break;
                    const it = c.getItem(s);
                    if (!it || !pred(it.typeId)) continue;
                    const want = Math.min(it.amount, maxTake - taken);
                    if (want <= 0) continue;
                    const leftover = botContainer.addItem(new ItemStack(it.typeId, want));
                    const got = want - (leftover ? leftover.amount : 0);
                    if (got > 0) {
                        if (got >= it.amount) c.setItem(s, undefined);
                        else { it.amount -= got; c.setItem(s, it); }
                        taken += got;
                        const sn = it.typeId.replace("minecraft:", "");
                        pulledMap.set(sn, (pulledMap.get(sn) || 0) + got);
                    }
                }
            }
            return taken;
        };

        // 1. Ambil armor jadi yang LEBIH BAGUS dari yang sedang dipakai
        const eqSlots = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet];
        for (const eqSlot of eqSlots) {
            const curRank = this.getArmorRank(equippable.getEquipment(eqSlot)?.typeId);
            let bestCh = null, bestSlot = -1, bestRank = curRank;
            for (const ch of chests) {
                const c = ch.container;
                for (let s = 0; s < c.size; s++) {
                    const it = c.getItem(s);
                    if (!it || this.getArmorSlotForItem(it.typeId) !== eqSlot) continue;
                    const r = this.getArmorRank(it.typeId);
                    if (r > bestRank) { bestRank = r; bestCh = ch; bestSlot = s; }
                }
            }
            if (bestCh && bestSlot >= 0) {
                const it = bestCh.container.getItem(bestSlot);
                if (it) {
                    const oldEq = equippable.getEquipment(eqSlot);
                    try {
                        equippable.setEquipment(eqSlot, it);
                        bestCh.container.setItem(bestSlot, oldEq || undefined);
                        const sn = it.typeId.replace("minecraft:", "");
                        pulledMap.set(sn, (pulledMap.get(sn) || 0) + 1);
                    } catch {}
                }
            }
        }

        // 2. Ambil offhand (Totem / Shield) & tool jadi yang lebih tinggi tier-nya
        const curOff = equippable.getEquipment(EquipmentSlot.Offhand)?.typeId || "";
        if (curOff !== "minecraft:totem_of_undying" && curOff !== "minecraft:shield" && this.countItems((id) => id === "minecraft:shield" || id === "minecraft:totem_of_undying") === 0) {
            if (!pullMatching((id) => id === "minecraft:totem_of_undying", 1)) {
                pullMatching((id) => id === "minecraft:shield", 1);
            }
        }
        const toolGroups = [
            ["_pickaxe", () => this.getPickaxeTier()],
            ["_sword", () => this.getSwordTier()],
            ["_axe", () => this.getAxeTier()]
        ];
        for (const [suffix, getCurTier] of toolGroups) {
            const curT = getCurTier();
            let bestCh = null, bestSlot = -1, bestT = curT;
            for (const ch of chests) {
                const c = ch.container;
                for (let s = 0; s < c.size; s++) {
                    const it = c.getItem(s);
                    if (!it || !it.typeId.endsWith(suffix)) continue;
                    const t = this.getToolTierOf(it.typeId, suffix);
                    if (t > bestT) { bestT = t; bestCh = ch; bestSlot = s; }
                }
            }
            if (bestCh && bestSlot >= 0) {
                const it = bestCh.container.getItem(bestSlot);
                if (it) {
                    const leftover = botContainer.addItem(new ItemStack(it.typeId, 1));
                    if (!leftover) {
                        if (it.amount <= 1) bestCh.container.setItem(bestSlot, undefined);
                        else { it.amount -= 1; bestCh.container.setItem(bestSlot, it); }
                        const sn = it.typeId.replace("minecraft:", "");
                        pulledMap.set(sn, (pulledMap.get(sn) || 0) + 1);
                    }
                }
            }
        }

        // 3. Jika armor / tool masih di bawah Iron atau Diamond -> ambil bahan secukupnya dari chest rumah untuk CRAFT ARMOR & TOOL di tempat!
        const missingCostForRank = (minRank) => {
            const costs = [[EquipmentSlot.Head, 5], [EquipmentSlot.Chest, 8], [EquipmentSlot.Legs, 7], [EquipmentSlot.Feet, 4]];
            let need = 0;
            for (const [s, cost] of costs) {
                if (this.getArmorRank(equippable.getEquipment(s)?.typeId) < minRank) need += cost;
            }
            return need;
        };
        const needDiamond = missingCostForRank(5) + (this.getPickaxeTier() < 4 ? 3 : 0) + (this.getSwordTier() < 4 ? 2 : 0);
        const haveDiamond = this.countItems((id) => id === "minecraft:diamond");
        if (needDiamond > haveDiamond) {
            pullMatching((id) => id === "minecraft:diamond", Math.min(29, needDiamond - haveDiamond));
        }
        const needIron = missingCostForRank(4) + (this.getPickaxeTier() < 3 ? 3 : 0) + (this.getSwordTier() < 3 ? 2 : 0)
            + ((curOff !== "minecraft:shield" && curOff !== "minecraft:totem_of_undying" && this.countItems((id) => id === "minecraft:shield") === 0) ? 1 : 0);
        const haveIron = this.countItems((id) => id === "minecraft:iron_ingot");
        if (needIron > haveIron) {
            const gotIron = pullMatching((id) => id === "minecraft:iron_ingot", Math.min(30, needIron - haveIron));
            if (haveIron + gotIron < needIron) {
                const blkNeed = Math.min(3, Math.ceil((needIron - (haveIron + gotIron)) / 9));
                pullMatching((id) => id === "minecraft:iron_block", blkNeed);
                this.ensureMaterial("minecraft:iron_ingot", needIron);
            }
        }

        // 4. Restock bekal esensial: 20 kayu, 16 coal, 32 obor, 12 makanan matang
        const haveWood = this.countItems((id) => LOG_TYPES.has(id)) + Math.floor(this.countItems((id) => id.endsWith("_planks")) / 4);
        if (haveWood < 20) {
            const gotLogs = pullMatching((id) => LOG_TYPES.has(id), 20 - haveWood);
            if (haveWood + gotLogs < 12) pullMatching((id) => id.endsWith("_planks"), (12 - (haveWood + gotLogs)) * 2);
        }
        const haveCoal = this.countItems((id) => id === "minecraft:coal" || id === "minecraft:charcoal");
        if (haveCoal < 16) pullMatching((id) => id === "minecraft:coal" || id === "minecraft:charcoal", 16 - haveCoal);
        const haveTorch = this.countItems((id) => id === "minecraft:torch");
        if (haveTorch < 32) pullMatching((id) => id === "minecraft:torch", 32 - haveTorch);
        const isCookedFood = (id) => id.includes("cooked_") || id === "minecraft:bread" || id === "minecraft:baked_potato" || id === "minecraft:golden_carrot";
        const haveFood = this.countItems(isCookedFood);
        if (haveFood < 12) pullMatching(isCookedFood, 12 - haveFood);
        // 4b. Restock Bow/Crossbow + minimal 32 Arrow dari chest Zona Aman untuk mode Sniper/RangedCombat!
        if (this.countItems((id) => id === "minecraft:bow" || id === "minecraft:crossbow") === 0) {
            if (!pullMatching((id) => id === "minecraft:bow", 1)) {
                pullMatching((id) => id === "minecraft:crossbow", 1);
            }
        }
        if (this.countItems((id) => id === "minecraft:bow" || id === "minecraft:crossbow") > 0) {
            const haveArrows = this.countItems((id) => id === "minecraft:arrow");
            if (haveArrows < 32) pullMatching((id) => id === "minecraft:arrow", 32 - haveArrows);
        }
        // 4c. Restock Elytra + hingga 32 Firework Rocket dari chest Zona Aman jika tersedia!
        const wearingElytra = equippable.getEquipment(EquipmentSlot.Chest)?.typeId === "minecraft:elytra";
        if (!wearingElytra && this.countItems((id) => id === "minecraft:elytra") === 0) {
            pullMatching((id) => id === "minecraft:elytra", 1);
        }
        if (wearingElytra || this.countItems((id) => id === "minecraft:elytra") > 0) {
            const haveRockets = this.countItems((id) => id === "minecraft:firework_rocket");
            if (haveRockets < 32) pullMatching((id) => id === "minecraft:firework_rocket", 32 - haveRockets);
        }

        // 5. Langsung craft & pakai semua armor + tool + shield + obor di Zona Aman!
        let craftedAny = false;
        for (let step = 0; step < 8; step++) {
            this.lastCraftTick = 0;
            if (!this.tryAutoCraft()) break;
            craftedAny = true;
        }
        this.lastArmorTick = 0;
        this.lastOffhandTick = 0;
        this.tryAutoEquipArmor();
        this.tryAutoEquipOffhand();

        if (pulledMap.size > 0) {
            const list = [...pulledMap.entries()].slice(0, 6).map(([k, v]) => k + " x" + v).join(", ");
            this.notify("§a[Persiapan Base] §5" + this.getBotName() + " §fmengambil perlengkapan dari chest Zona Aman: §e" + list + (craftedAny ? " §f+ langsung craft & pakai armor/alat!" : "§f!"));
            this.recordEvent("restock & equip di Zona Aman");
            this.saveInventorySnapshot();
            return true;
        }
        if (craftedAny) this.saveInventorySnapshot();
        return craftedAny;
    }
};
