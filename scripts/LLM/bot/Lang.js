import { world } from "@minecraft/server";

const LANG_PROP = "aaip_lang";
let cachedLang = null;

export function getLang() {
    if (cachedLang === "en" || cachedLang === "id") return cachedLang;
    try {
        const saved = world.getDynamicProperty(LANG_PROP);
        if (saved === "en" || saved === "id") {
            cachedLang = saved;
            return cachedLang;
        }
    } catch {}
    cachedLang = "id";
    return cachedLang;
}

export function setLang(lang) {
    const next = String(lang || "").trim().toLowerCase() === "en" ? "en" : "id";
    cachedLang = next;
    try {
        world.setDynamicProperty(LANG_PROP, next);
    } catch {}
    return next;
}

export function isEnglish() {
    return getLang() === "en";
}

// Pick Indonesian or English text based on the active world language setting.
export function tr(idText, enText) {
    return getLang() === "en" ? enText : idText;
}
