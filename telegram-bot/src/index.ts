import Anthropic from "@anthropic-ai/sdk";
import { Bot } from "grammy";
import { readFileSync } from "node:fs";

// ---------------------------------------------------------------------------
// Configuration (via le fichier .env)
// ---------------------------------------------------------------------------
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TELEGRAM_BOT_TOKEN) {
  console.error("❌ TELEGRAM_BOT_TOKEN manquant dans .env (obtenu via @BotFather).");
  process.exit(1);
}

const MODEL = process.env.CLAUDE_MODEL ?? "claude-opus-5-5";
// Nombre max de messages gardés en mémoire par conversation
const MAX_HISTORY = Number(process.env.MAX_HISTORY ?? 30);
// Optionnel : liste d'identifiants Telegram autorisés (séparés par des virgules)
const ALLOWED_USERS = (process.env.ALLOWED_USERS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// La personnalité / les consignes du bot sont dans prompt.txt (modifiable sans toucher au code)
const SYSTEM_PROMPT = readFileSync(new URL("../prompt.txt", import.meta.url), "utf8").trim();

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------
const claude = new Anthropic(); // lit ANTHROPIC_API_KEY
const bot = new Bot(TELEGRAM_BOT_TOKEN);

// Mémoire des conversations, par chat Telegram (perdue au redémarrage)
const histories = new Map<number, Anthropic.Beta.BetaMessageParam[]>();

function getHistory(chatId: number): Anthropic.Beta.BetaMessageParam[] {
  let h = histories.get(chatId);
  if (!h) {
    h = [];
    histories.set(chatId, h);
  }
  return h;
}

function trimHistory(h: Anthropic.Beta.BetaMessageParam[]) {
  while (h.length > MAX_HISTORY) h.shift();
  // L'historique doit toujours commencer par un message "user"
  while (h.length && h[0].role !== "user") h.shift();
}

async function askClaude(chatId: number, userText: string): Promise<string> {
  const history = getHistory(chatId);
  history.push({ role: "user", content: userText });
  trimHistory(history);

  const response = await claude.beta.messages.create({
    model: MODEL,
    max_tokens: 4096,
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: history,
    output_config: { effort: "low" }, // conversation : réponses rapides
    // Si le modèle refuse une demande, l'API bascule automatiquement sur un autre modèle
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });

  if (response.stop_reason === "refusal") {
    history.pop(); // on n'enregistre pas l'échange refusé
    return "Désolé, je ne peux pas répondre à ce message.";
  }

  // On garde le contenu complet (blocs de réflexion inclus) pour la suite de la conversation
  history.push({ role: "assistant", content: response.content });

  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  return text || "…";
}

// Telegram limite un message à 4096 caractères
function splitMessage(text: string, size = 4000): string[] {
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  return parts;
}

// ---------------------------------------------------------------------------
// Commandes et messages
// ---------------------------------------------------------------------------
bot.use(async (ctx, next) => {
  if (ALLOWED_USERS.length && !ALLOWED_USERS.includes(String(ctx.from?.id))) {
    await ctx.reply("Ce bot est privé.");
    return;
  }
  await next();
});

bot.command("start", (ctx) =>
  ctx.reply(
    "Coucou toi 😘\n\n(Je suis un personnage IA, réservé aux adultes 18+.)\n/reset pour repartir de zéro.",
  ),
);

bot.command("reset", (ctx) => {
  histories.delete(ctx.chat.id);
  return ctx.reply("🧹 Conversation effacée.");
});

bot.command("id", (ctx) => ctx.reply(`Ton identifiant Telegram : ${ctx.from?.id}`));

bot.on("message:text", async (ctx) => {
  await ctx.replyWithChatAction("typing");
  const typing = setInterval(() => ctx.replyWithChatAction("typing").catch(() => {}), 4000);

  try {
    const answer = await askClaude(ctx.chat.id, ctx.message.text);
    for (const part of splitMessage(answer)) await ctx.reply(part);
  } catch (error) {
    // Annule le message utilisateur non traité
    const h = getHistory(ctx.chat.id);
    if (h.at(-1)?.role === "user") h.pop();

    if (error instanceof Anthropic.AuthenticationError) {
      console.error("Clé API Anthropic invalide.");
    } else if (error instanceof Anthropic.RateLimitError) {
      console.error("Limite de requêtes atteinte.");
    } else if (error instanceof Anthropic.APIError) {
      console.error(`Erreur API ${error.status}:`, error.message);
    } else {
      console.error(error);
    }
    await ctx.reply("Oups, petit souci technique. Réessaie dans un instant 🙏");
  } finally {
    clearInterval(typing);
  }
});

bot.on("message", (ctx) => ctx.reply("Je ne lis que les messages texte pour l'instant 🙂"));

bot.catch((err) => console.error("Erreur du bot :", err.error));

await bot.api.setMyCommands([
  { command: "start", description: "Démarrer" },
  { command: "reset", description: "Effacer la conversation" },
]);

console.log(`✅ Bot démarré (modèle : ${MODEL}). Ctrl+C pour arrêter.`);
bot.start();
