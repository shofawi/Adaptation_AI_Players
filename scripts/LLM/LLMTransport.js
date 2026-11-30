/**
 * Online LLM HTTP transport adapter (BDS Edition).
 *
 * This is the ONLY file in the pack that imports @minecraft/server-net.
 * To build a singleplayer / LAN Beta APIs addon without server-net:
 * 1. Replace this file with an offline stub that exports isOnlineTransportAvailable() => false.
 * 2. Remove the @minecraft/server-net dependency from manifest.json.
 */

import { http, HttpHeader, HttpRequest, HttpRequestMethod } from "@minecraft/server-net";

export function isOnlineTransportAvailable() {
    return typeof http?.request === "function";
}

export async function requestProviderCompletion(provider, systemPrompt, pastMessages, userText, maxTokens = 260) {
    const normTurns = [...(pastMessages || []).slice(-8), { role: "user", content: userText }];

    if (provider.type === "openai") {
        const req = new HttpRequest(provider.url);
        req.method = HttpRequestMethod.Post;
        req.headers = [
            new HttpHeader("Authorization", "Bearer " + provider.apiKey),
            new HttpHeader("Content-Type", "application/json")
        ];
        req.timeout = 12;
        req.body = JSON.stringify({
            model: provider.model,
            messages: [{ role: "system", content: systemPrompt }, ...normTurns],
            max_completion_tokens: maxTokens,
            temperature: 0.45,
            response_format: { type: "json_object" }
        });
        const res = await http.request(req);
        if (!res || res.status < 200 || res.status >= 300) {
            throw new Error(provider.id + " HTTP " + res?.status);
        }
        const data = JSON.parse(res.body);
        return data?.choices?.[0]?.message?.content || "";
    }

    const url =
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        provider.model +
        ":generateContent?key=" +
        provider.apiKey;

    const contents = normTurns.map((t) => ({
        role: t.role === "assistant" ? "model" : "user",
        parts: [{ text: String(t.content || "") }]
    }));

    const req = new HttpRequest(url);
    req.method = HttpRequestMethod.Post;
    req.headers = [new HttpHeader("Content-Type", "application/json")];
    req.timeout = 14;
    req.body = JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
            temperature: 0.45,
            maxOutputTokens: maxTokens,
            responseMimeType: "application/json"
        }
    });

    const res = await http.request(req);
    if (!res || res.status < 200 || res.status >= 300) {
        throw new Error(provider.id + " HTTP " + res?.status);
    }
    const data = JSON.parse(res.body);
    const parts = data?.candidates?.[0]?.content?.parts || [];
    return parts.map((p) => p.text || "").join("").trim();
}
