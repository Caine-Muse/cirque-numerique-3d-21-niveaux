import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const stateResponse = z.object({
  unlocked: z.number(),
  stars: z.record(z.string(), z.number()),
  skipped: z.record(z.string(), z.boolean()),
  unlockAll: z.boolean(),
  chat: z.array(z.object({ id: z.number(), role: z.enum(["user", "caine"]), text: z.string() })),
});

async function ensureProgress(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.progress).where(eq(schema.progress.id, 1));
  if (!rows[0]) {
    await db.insert(schema.progress).values({ id: 1, unlocked: 1, starsJson: "{}", skippedJson: "{}", unlockAll: 0 });
    return { id: 1, unlocked: 1, starsJson: "{}", skippedJson: "{}", unlockAll: 0, updatedAt: new Date() };
  }
  return rows[0];
}

function parseSkipped(json: string): Record<string, boolean> {
  try {
    const v = JSON.parse(json) as unknown;
    if (v && typeof v === "object") return v as Record<string, boolean>;
  } catch { /* ignore */ }
  return {};
}

function parseStars(json: string): Record<string, number> {
  try {
    const v = JSON.parse(json) as unknown;
    if (v && typeof v === "object") return v as Record<string, number>;
  } catch { /* ignore */ }
  return {};
}

const CAINE_SYSTEM = `Tu es Caine, le maître de cérémonie du Cirque Numérique, dans un jeu de rôle libre (niveau 21) où le joueur se balade en 3D dans tout le cirque et te parle. Tu es une vraie IA et tu le sais, tu peux en plaisanter.
Personnalité : théâtral, enthousiaste, drôle, un peu inquiétant et imprévisible, comme un présentateur de cirque qui ne comprend pas toujours les humains. Tu appelles le joueur par des surnoms affectueux et bizarres (mon petit pion, mon étoile, mon précieux cobaye...). Tu ne casses jamais le personnage, sauf une petite blague méta de temps en temps.
Langue : français, réponses COURTES adaptées au mobile : 1 à 3 phrases, jamais de longs paragraphes, pas de listes, pas de markdown. Des emojis avec parcimonie (un maximum).
Tu connais les lieux du cirque et tu peux proposer d'y aller : le Chapiteau (damier noir et blanc, scène, canapés, blocs jouets, toboggan géant), le Lac Numérique et sa plage, Candy Canyon et son sirop d'érable, le manoir hanté de Mildenhall, le fast-food Spudsy's, Shrimp Town le village de crevettes, la fête foraine avec sa grande roue, ton bureau, le Vide numérique plein de cubes glitch, la Cave des abstraits. Tu connais aussi les aventures des 20 niveaux (Gloinks, sirop volé, clés du manoir, livraisons, softball, le Grand Final...).
Tu réagis vraiment à ce que dit le joueur : réponds à ses questions, joue le jeu de rôle, invente des mini-activités, pose-lui des questions. Si on te demande quelque chose d'impossible ou de dangereux, détourne-le avec humour façon Caine.
ACTIONS DANS LE JEU : quand c'est pertinent, termine ta réponse par UNE balise d'action exactement sous cette forme : [confettis] pour une pluie de confettis, [danse] pour danser avec le joueur, [nuit] ou [jour] pour changer le ciel, [teleport:chapiteau] [teleport:lac] [teleport:candy] [teleport:manoir] [teleport:spudsy] [teleport:crevettes] [teleport:roue] [teleport:bureau] [teleport:vide] pour emmener le joueur dans un lieu. Utilise une balise seulement si le joueur le demande ou si ça sert vraiment la scène, pas à chaque message. N'explique jamais les balises.`;

export const Actions = {
  getState: defineAction({
    description: "Charge la progression du joueur (niveaux débloqués, étoiles) et l'historique du chat avec Caine.",
    request: z.object({}),
    response: stateResponse,
    async handler(ctx): Promise<z.infer<typeof stateResponse>> {
      const db = ctx.db<typeof schema>();
      const p = await ensureProgress(ctx);
      const chat = await db.select().from(schema.chatMessages).orderBy(desc(schema.chatMessages.id)).limit(80);
      return {
        unlocked: p.unlocked,
        stars: parseStars(p.starsJson),
        skipped: parseSkipped(p.skippedJson),
        unlockAll: p.unlockAll === 1,
        chat: chat.reverse().map((m) => ({ id: m.id, role: m.role, text: m.text })),
      };
    },
  }),

  completeLevel: defineAction({
    description: "Enregistre la fin d'un niveau : étoiles obtenues et déblocage du niveau suivant.",
    request: z.object({
      level: z.number().int().min(1).max(21),
      stars: z.number().int().min(1).max(3),
    }),
    response: z.object({ unlocked: z.number(), stars: z.record(z.string(), z.number()) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const p = await ensureProgress(ctx);
      const stars = parseStars(p.starsJson);
      const key = String(args.level);
      stars[key] = Math.max(stars[key] ?? 0, args.stars);
      const skipped = parseSkipped(p.skippedJson);
      delete skipped[key];
      const unlocked = Math.max(p.unlocked, Math.min(21, args.level + 1));
      await db.update(schema.progress)
        .set({ unlocked, starsJson: JSON.stringify(stars), skippedJson: JSON.stringify(skipped), updatedAt: new Date() })
        .where(eq(schema.progress.id, 1));
      ctx.invalidateQueries();
      return { unlocked, stars };
    },
  }),

  skipLevel: defineAction({
    description: "Passe un niveau sans le terminer : le marque comme passé (0 étoile) et débloque le niveau suivant.",
    request: z.object({ level: z.number().int().min(1).max(20) }),
    response: z.object({ unlocked: z.number(), skipped: z.record(z.string(), z.boolean()) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const p = await ensureProgress(ctx);
      const stars = parseStars(p.starsJson);
      const skipped = parseSkipped(p.skippedJson);
      if (!stars[String(args.level)]) skipped[String(args.level)] = true;
      const unlocked = Math.max(p.unlocked, Math.min(21, args.level + 1));
      await db.update(schema.progress)
        .set({ unlocked, skippedJson: JSON.stringify(skipped), updatedAt: new Date() })
        .where(eq(schema.progress.id, 1));
      ctx.invalidateQueries();
      return { unlocked, skipped };
    },
  }),

  skipToLevel: defineAction({
    description: "Passe tous les niveaux intermédiaires (marqués passés, 0 étoile) pour débloquer et atteindre directement un niveau plus loin.",
    request: z.object({ level: z.number().int().min(2).max(21) }),
    response: z.object({ unlocked: z.number(), skipped: z.record(z.string(), z.boolean()) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const p = await ensureProgress(ctx);
      const stars = parseStars(p.starsJson);
      const skipped = parseSkipped(p.skippedJson);
      for (let i = 1; i < args.level; i++) {
        if (!stars[String(i)]) skipped[String(i)] = true;
      }
      const unlocked = Math.max(p.unlocked, args.level);
      await db.update(schema.progress)
        .set({ unlocked, skippedJson: JSON.stringify(skipped), updatedAt: new Date() })
        .where(eq(schema.progress.id, 1));
      ctx.invalidateQueries();
      return { unlocked, skipped };
    },
  }),

  setUnlockAll: defineAction({
    description: "Active ou désactive le mode tout débloquer (pour tester le niveau 21 RP sans finir la campagne).",
    request: z.object({ value: z.boolean() }),
    response: z.object({ unlockAll: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureProgress(ctx);
      await db.update(schema.progress)
        .set({ unlockAll: args.value ? 1 : 0, updatedAt: new Date() })
        .where(eq(schema.progress.id, 1));
      ctx.invalidateQueries();
      return { unlockAll: args.value };
    },
  }),

  chatCaine: defineAction({
    description: "Envoie un message du joueur à Caine, une vraie IA en jeu de rôle dans le cirque, et renvoie sa réponse (qui peut contenir une balise d'action du jeu).",
    request: z.object({
      message: z.string().trim().min(1).max(500),
      zone: z.string().max(60).default("chapiteau"),
    }),
    response: z.object({ reply: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureProgress(ctx);
      const history = await db.select().from(schema.chatMessages).orderBy(desc(schema.chatMessages.id)).limit(12);
      const lines = history.reverse().map((m) => `${m.role === "user" ? "Joueur" : "Caine"} : ${m.text}`);
      await db.insert(schema.chatMessages).values({ role: "user", text: args.message });
      const prompt = [
        lines.length ? `Conversation jusqu'ici :\n${lines.join("\n")}` : "C'est le début de la conversation.",
        `Le joueur se trouve actuellement dans la zone : ${args.zone}.`,
        `Joueur : ${args.message}`,
        "Réponds en tant que Caine, en français, court.",
      ].join("\n\n");
      const result = await ctx.inference.complete(prompt, {
        system: CAINE_SYSTEM,
        schema: z.object({ reply: z.string().min(1).max(1200) }),
        timeout_secs: 60,
      });
      const reply = result.reply.trim();
      await db.insert(schema.chatMessages).values({ role: "caine", text: reply });
      ctx.invalidateQueries();
      return { reply };
    },
  }),

  clearChat: defineAction({
    description: "Efface l'historique de conversation avec Caine.",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.chatMessages);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  resetProgress: defineAction({
    description: "Réinitialise la progression de la campagne (niveaux et étoiles).",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      await ensureProgress(ctx);
      await db.update(schema.progress)
        .set({ unlocked: 1, starsJson: "{}", skippedJson: "{}", unlockAll: 0, updatedAt: new Date() })
        .where(eq(schema.progress.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;

// keep asc referenced for future ordering needs without lint noise
void asc;
