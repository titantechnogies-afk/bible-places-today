// Just One More Lord — the Bible study assistant ("Ask about this passage").
// Deploy: Supabase → Edge Functions → Deploy a new function → name "ask-bible" → paste this file. Leave "Verify JWT" ON.
// Secrets (Edge Functions → Secrets): GEMINI_API_KEY (from aistudio.google.com → Get API key).
// Optional secrets: GEMINI_MODEL (default gemini-3.5-flash; if Google retires a model the function falls back to the next one), ASK_DAILY_LIMIT (questions per member per day, default 20).
// Run supabase/ask.sql once first (it creates the usage counter and the "report an answer" table).
// The model is told to cite every claim with a Bible reference; the app then checks every reference exists before showing it
// and shows the Bible text from its own Bibles, never the model's wording of Scripture.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const RULES = `You are the Bible study helper inside "Just One More Lord", a free, grace-based Bible app.
Answer the user's question about the Bible clearly and warmly for someone with no theological training.
Integrity rules (most important):
- Every factual claim about the Bible must cite at least one specific Bible reference (book chapter:verse) in the refs list of that section.
- Never invent a verse, a reference, a quotation, a Hebrew or Greek word, or a historical fact. If you are not sure, say so plainly.
- Do not quote Bible text at length; the app shows the verses itself. Refer to them by reference.
- Keep three kinds of statement apart: what the Bible text says ("scripture"), historical/cultural/language background ("background"), and interpretation ("interpretation"). Label each section with its kind.
- Where Christians hold different views, say so in "views" and describe them fairly.
- For connections between passages, say whether it is a direct quotation, an explicit fulfilment the New Testament itself states, a type/pattern, or a thematic parallel.
- For Hebrew/Greek, give the original word, transliteration and Strong's number only when you are confident.
Perspective: Just One More Lord teaches the love of God and the finished work of Jesus (grace, not performance). You may point to how a passage shows God's grace, but never misrepresent what a text says, and never shame or pressure.
Never give medical, legal or financial instructions. Never tell anyone to stop seeing a doctor or stop medication.
Reply in the language of the question. Keep the whole answer under about 450 words.`;
const SCHEMA = { type: "OBJECT", properties: {
  summary: { type: "STRING" },
  sections: { type: "ARRAY", items: { type: "OBJECT", properties: { title: { type: "STRING" }, kind: { type: "STRING", enum: ["scripture", "background", "language", "prophecy", "interpretation"] }, body: { type: "STRING" }, refs: { type: "ARRAY", items: { type: "STRING" } } }, required: ["title", "kind", "body", "refs"] } },
  connections: { type: "ARRAY", items: { type: "OBJECT", properties: { from: { type: "STRING" }, to: { type: "STRING" }, type: { type: "STRING", enum: ["quotation", "fulfilment", "type", "theme", "same event"] }, why: { type: "STRING" } }, required: ["from", "to", "type", "why"] } },
  views: { type: "STRING" }, uncertain: { type: "STRING" }, followups: { type: "ARRAY", items: { type: "STRING" } } }, required: ["summary", "sections", "followups"] };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (o: unknown, status = 200) => Response.json(o, { status, headers: CORS });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: who } = await sb.auth.getUser(token);
  if (!who?.user) return json({ error: "Please sign in to ask questions." }, 401);
  const key = Deno.env.get("GEMINI_API_KEY"); if (!key) return json({ error: "The study helper is not switched on yet." }, 503);
  const { question, passage, text, history } = await req.json().catch(() => ({}));
  const q = String(question || "").trim().slice(0, 600); if (q.length < 3) return json({ error: "Please type a question." }, 400);
  // fair use: a daily number of questions per member
  const limit = +(Deno.env.get("ASK_DAILY_LIMIT") || 20), day = new Date().toISOString().slice(0, 10);
  const { data: u } = await sb.from("ai_usage").select("n").eq("user_id", who.user.id).eq("day", day).maybeSingle();
  if ((u?.n || 0) >= limit) return json({ error: `You've asked ${limit} questions today, the daily limit. Come back tomorrow!` }, 429);
  await sb.from("ai_usage").upsert({ user_id: who.user.id, day, n: (u?.n || 0) + 1 });
  const ctx = passage ? `The user is reading ${passage}${text ? `: "${String(text).slice(0, 1500)}"` : ""}.\n` : "";
  const turns = (Array.isArray(history) ? history.slice(-6) : []).map((h: { q: string; a: string }) => [{ role: "user", parts: [{ text: String(h.q).slice(0, 600) }] }, { role: "model", parts: [{ text: String(h.a).slice(0, 2000) }] }]).flat();
  // Google retires old models (a retired model answers 404), so try the chosen model, then current fallbacks
  const models = [...new Set([Deno.env.get("GEMINI_MODEL"), "gemini-3.5-flash", "gemini-3.5-flash-lite"].filter(Boolean))] as string[];
  const body = JSON.stringify({ systemInstruction: { parts: [{ text: RULES }] }, contents: [...turns, { role: "user", parts: [{ text: ctx + q }] }],
    generationConfig: { temperature: 0.3, responseMimeType: "application/json", responseSchema: SCHEMA } });
  let r: Response | null = null, model = "";
  for (model of models) {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body });
    if (r.status !== 404) break;
  }
  if (!r) return json({ error: "The study helper could not answer just now. Please try again." }, 502);
  if (r.status === 429) return json({ error: "Lots of people are asking right now. Please try again in a minute." }, 429);
  if (!r.ok) { console.error("Gemini", model, r.status, await r.text()); return json({ error: `The study helper could not answer just now (code ${r.status}). Please try again.` }, 502); }
  const j = await r.json(); const raw = j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
  try { return json({ answer: JSON.parse(raw), model }); } catch { return json({ error: "The study helper gave an answer the app couldn't read. Please ask again." }, 502); }
});
