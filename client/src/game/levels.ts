export type GoalKind = "collect" | "reach" | "delivery" | "switch" | "target" | "photo" | "escape" | "rp";

export interface LevelDef {
  id: number;
  name: string;
  theme: string;
  goal: GoalKind;
  count: number; // items / deliveries / targets / switches
  itemLabel: string;
  intro: string;
  objective: string;
  sky: number;
  fog: number;
  groundA: string;
  groundB: string;
  platform: number;
  accent: number;
  size: number; // arena half-size
  enemies: number;
  enemySpeed: number;
  enemyKind: "gloink" | "monster" | "guard" | "abstract" | "none";
  timeLimit?: number;
  parTime: number; // seconds for 3 stars
  dark?: boolean;
  hazard?: "syrup" | "water" | "void" | "none";
  tall?: number; // parkour height factor
}

export const LEVELS: LevelDef[] = [
  { id: 1, name: "Bienvenue au Chapiteau", theme: "tent", goal: "collect", count: 10, itemLabel: "étoiles dorées",
    intro: "Bienvenue au Cirque Numérique, mon étoile ! Dix étoiles dorées se sont égarées dans le chapiteau. Saute sur les blocs, grimpe, et rapporte-les-moi !",
    objective: "Récolte 10 étoiles dorées, puis rejoins le portail",
    sky: 0x2a3a8f, fog: 0x2a3a8f, groundA: "#f7f3e8", groundB: "#1b1e2e", platform: 0xd7263d, accent: 0xffc93c,
    size: 26, enemies: 0, enemySpeed: 0, enemyKind: "none", parTime: 75 },
  { id: 2, name: "Invasion de Gloinks", theme: "tent", goal: "collect", count: 8, itemLabel: "objets volés",
    intro: "Les Gloinks ont encore tout volé ! Récupère les 8 objets, mais attention : ces petites boules colorées te poursuivent. Ne te laisse pas attraper !",
    objective: "Récupère 8 objets volés en évitant les Gloinks",
    sky: 0x2a3a8f, fog: 0x2a3a8f, groundA: "#f7f3e8", groundB: "#1b1e2e", platform: 0x2563eb, accent: 0x22d3ee,
    size: 26, enemies: 4, enemySpeed: 3.4, enemyKind: "gloink", parTime: 80 },
  { id: 3, name: "Le Toboggan Géant", theme: "slide", goal: "reach", count: 6, itemLabel: "étoiles bonus",
    intro: "Le toboggan géant t'attend tout en haut ! Grimpe de plateforme en plateforme jusqu'au portail. Les étoiles bonus sont pour les courageux.",
    objective: "Grimpe jusqu'au portail en haut du toboggan",
    sky: 0x38bdf8, fog: 0x7dd3fc, groundA: "#fde68a", groundB: "#f59e0b", platform: 0xec4899, accent: 0xffc93c,
    size: 24, enemies: 0, enemySpeed: 0, enemyKind: "none", parTime: 70, tall: 3 },
  { id: 4, name: "Candy Canyon : le sirop volé", theme: "candy", goal: "collect", count: 8, itemLabel: "barils de sirop d'érable",
    intro: "On a volé le sirop d'érable de Candy Canyon Kingdom ! Retrouve les 8 barils cachés entre les falaises bonbon, mon petit détective sucré.",
    objective: "Retrouve 8 barils de sirop d'érable",
    sky: 0xfda4af, fog: 0xfbcfe8, groundA: "#fbcfe8", groundB: "#f472b6", platform: 0xffffff, accent: 0xb45309,
    size: 28, enemies: 2, enemySpeed: 3.2, enemyKind: "gloink", parTime: 90 },
  { id: 5, name: "Canyon Bonbon", theme: "candy", goal: "reach", count: 6, itemLabel: "bonbons bonus",
    intro: "La rivière de sirop est collante et traître ! Saute de bonbon en bonbon sans tomber dedans, jusqu'à l'autre rive.",
    objective: "Traverse la rivière de sirop sans tomber dedans",
    sky: 0xfda4af, fog: 0xfbcfe8, groundA: "#fef3c7", groundB: "#fbbf24", platform: 0xf472b6, accent: 0xffffff,
    size: 26, enemies: 0, enemySpeed: 0, enemyKind: "none", parTime: 75, hazard: "syrup", tall: 2 },
  { id: 6, name: "Mildenhall Manor", theme: "manor", goal: "collect", count: 5, itemLabel: "clés dorées",
    intro: "Bienvenue à Mildenhall Manor... Ta lampe torche est allumée, n'est-ce pas ? Trouve les 5 clés dorées dans le noir. Et ignore les bruits bizarres.",
    objective: "Trouve 5 clés dorées dans le manoir sombre",
    sky: 0x0b1026, fog: 0x0b1026, groundA: "#3f3a52", groundB: "#241f38", platform: 0x5b4a7a, accent: 0xffc93c,
    size: 28, enemies: 1, enemySpeed: 2.6, enemyKind: "monster", parTime: 100, dark: true },
  { id: 7, name: "La Porte Effrayante", theme: "manor", goal: "escape", count: 5, itemLabel: "bougies bonus",
    intro: "TU AS OUVERT LA MAUVAISE PORTE ! Cours jusqu'au portail avant que le monstre ne t'attrape. Vite, vite, VITE !",
    objective: "Échappe au monstre et atteins le portail à temps",
    sky: 0x160a24, fog: 0x160a24, groundA: "#4a2438", groundB: "#2a1220", platform: 0x7c3aed, accent: 0xef4444,
    size: 30, enemies: 2, enemySpeed: 4.6, enemyKind: "monster", parTime: 45, dark: true, timeLimit: 60 },
  { id: 8, name: "Spudsy's : premier service", theme: "spudsy", goal: "delivery", count: 5, itemLabel: "commandes",
    intro: "Premier jour chez Spudsy's ! Prends les commandes au comptoir et livre-les aux tables qui brillent. Souris, c'est le service client !",
    objective: "Livre 5 commandes du comptoir aux tables",
    sky: 0xfef3c7, fog: 0xfde68a, groundA: "#ffffff", groundB: "#fca5a5", platform: 0xd7263d, accent: 0xffc93c,
    size: 24, enemies: 0, enemySpeed: 0, enemyKind: "none", parTime: 80 },
  { id: 9, name: "Coup de feu à Spudsy's", theme: "spudsy", goal: "delivery", count: 8, itemLabel: "commandes",
    intro: "C'est le coup de feu ! Huit commandes, des clients affamés, et le chrono qui tourne. Montre-moi ce que tu vaux, employé du mois !",
    objective: "Livre 8 commandes avant la fin du chrono",
    sky: 0xfdba74, fog: 0xfed7aa, groundA: "#ffffff", groundB: "#fca5a5", platform: 0xd7263d, accent: 0xffc93c,
    size: 26, enemies: 2, enemySpeed: 3.6, enemyKind: "gloink", parTime: 90, timeLimit: 110 },
  { id: 10, name: "L'École Numérique", theme: "school", goal: "collect", count: 7, itemLabel: "cahiers perdus",
    intro: "Retour à l'école ! Sept cahiers se sont éparpillés dans la cour. Le surveillant rôde... évite-le, sinon c'est la retenue éternelle !",
    objective: "Récupère 7 cahiers en évitant le surveillant",
    sky: 0x7dd3fc, fog: 0xbae6fd, groundA: "#a7f3d0", groundB: "#6ee7b7", platform: 0x2563eb, accent: 0xfacc15,
    size: 27, enemies: 2, enemySpeed: 3.9, enemyKind: "guard", parTime: 85 },
  { id: 11, name: "Le Bar Noir et Blanc", theme: "bar", goal: "collect", count: 7, itemLabel: "notes de musique",
    intro: "Ici, tout est noir et blanc, comme un vieux film. Retrouve les 7 notes de musique perdues et rends sa mélodie au bar.",
    objective: "Retrouve 7 notes de musique",
    sky: 0x111111, fog: 0x222222, groundA: "#f5f5f5", groundB: "#171717", platform: 0x404040, accent: 0xffffff,
    size: 26, enemies: 1, enemySpeed: 3.0, enemyKind: "guard", parTime: 85, dark: true },
  { id: 12, name: "Match de Softball", theme: "softball", goal: "target", count: 6, itemLabel: "cibles touchées",
    intro: "À toi de jouer, champion ! Ramasse une balle, vise une cible avec le bouton ACTION, et touche les 6 cibles. Le public retient son souffle !",
    objective: "Ramasse des balles et touche 6 cibles (bouton ACTION)",
    sky: 0x38bdf8, fog: 0xbae6fd, groundA: "#86efac", groundB: "#4ade80", platform: 0xffffff, accent: 0xef4444,
    size: 27, enemies: 0, enemySpeed: 0, enemyKind: "none", parTime: 90 },
  { id: 13, name: "Poacher's Paradise", theme: "paradise", goal: "photo", count: 6, itemLabel: "animaux photographiés",
    intro: "Les animaux numériques sont timides. Approche-toi doucement et touche-les pour les photographier. Attention aux gardes qui patrouillent !",
    objective: "Photographie 6 animaux en évitant les gardes",
    sky: 0x86efac, fog: 0xbbf7d0, groundA: "#bbf7d0", groundB: "#86efac", platform: 0x16a34a, accent: 0xfacc15,
    size: 28, enemies: 3, enemySpeed: 3.7, enemyKind: "guard", parTime: 95 },
  { id: 14, name: "Président du Cirque", theme: "president", goal: "switch", count: 5, itemLabel: "interrupteurs",
    intro: "Monsieur le Président ! Active les interrupteurs dans le bon ordre : ROUGE, BLEU, VERT, JAUNE, VIOLET. Le pays du cirque compte sur toi.",
    objective: "Active les interrupteurs : rouge, bleu, vert, jaune, violet",
    sky: 0x1e3a5f, fog: 0x1e3a5f, groundA: "#e7e5e4", groundB: "#a8a29e", platform: 0x1d4ed8, accent: 0xffc93c,
    size: 25, enemies: 0, enemySpeed: 0, enemyKind: "none", parTime: 70 },
  { id: 15, name: "Le Lac Numérique", theme: "lake", goal: "reach", count: 7, itemLabel: "coquillages bonus",
    intro: "Ah, le Lac Numérique ! Saute sur les bouées et les plateformes pour traverser jusqu'à l'île. L'eau est... numériquement fraîche.",
    objective: "Traverse le lac jusqu'au portail de l'île",
    sky: 0x38bdf8, fog: 0xbae6fd, groundA: "#fde68a", groundB: "#fcd34d", platform: 0x0ea5e9, accent: 0xffffff,
    size: 28, enemies: 0, enemySpeed: 0, enemyKind: "none", parTime: 80, hazard: "water", tall: 2 },
  { id: 16, name: "Shrimp Town", theme: "shrimp", goal: "delivery", count: 6, itemLabel: "colis",
    intro: "Bienvenue à Shrimp Town, le village des crevettes ! Livre les colis aux maisons qui brillent. Les crevettes te remercient d'avance.",
    objective: "Livre 6 colis aux maisons de Shrimp Town",
    sky: 0xfda4af, fog: 0xfbcfe8, groundA: "#ffedd5", groundB: "#fed7aa", platform: 0xf97316, accent: 0xec4899,
    size: 27, enemies: 2, enemySpeed: 3.4, enemyKind: "gloink", parTime: 95 },
  { id: 17, name: "Le Bureau de Caine", theme: "office", goal: "switch", count: 6, itemLabel: "interrupteurs",
    intro: "Mon bureau ! Ne touche à rien... sauf aux interrupteurs, dans l'ordre : VIOLET, JAUNE, ROUGE, VERT, BLEU, ROUGE. La Chinese Room regarde.",
    objective: "Interrupteurs : violet, jaune, rouge, vert, bleu, rouge",
    sky: 0x312e81, fog: 0x312e81, groundA: "#c7d2fe", groundB: "#818cf8", platform: 0x4338ca, accent: 0xffc93c,
    size: 25, enemies: 1, enemySpeed: 3.2, enemyKind: "guard", parTime: 80 },
  { id: 18, name: "Le Vide", theme: "void", goal: "reach", count: 5, itemLabel: "cubes bonus",
    intro: "Bienvenue dans le Vide. Les plateformes glitch apparaissent et disparaissent. Observe leur rythme, saute au bon moment... et ne regarde pas en bas.",
    objective: "Traverse le Vide sur les plateformes glitch",
    sky: 0x050510, fog: 0x050510, groundA: "#111128", groundB: "#050510", platform: 0x22d3ee, accent: 0xec4899,
    size: 28, enemies: 0, enemySpeed: 0, enemyKind: "none", parTime: 85, hazard: "void", dark: true, tall: 2 },
  { id: 19, name: "La Cave des Abstraits", theme: "cave", goal: "escape", count: 6, itemLabel: "éclats de lumière",
    intro: "Chut... Les abstraits dorment dans la cave. Récupère les éclats de lumière si tu oses, mais surtout : cours jusqu'au portail. Ils approchent.",
    objective: "Fuis les abstraits et atteins le portail à temps",
    sky: 0x090914, fog: 0x090914, groundA: "#26263a", groundB: "#14141f", platform: 0x3b3b5c, accent: 0x22d3ee,
    size: 30, enemies: 3, enemySpeed: 4.4, enemyKind: "abstract", parTime: 55, dark: true, timeLimit: 75 },
  { id: 20, name: "Le Grand Final", theme: "final", goal: "collect", count: 12, itemLabel: "étoiles du spectacle",
    intro: "LE GRAND FINAL ! Douze étoiles, des Gloinks, des plateformes, des confettis : tout le cirque en un seul spectacle. Fais-moi rêver, mon étoile !",
    objective: "Récolte 12 étoiles du spectacle, puis le portail final",
    sky: 0x581c87, fog: 0x7e22ce, groundA: "#f7f3e8", groundB: "#1b1e2e", platform: 0xd7263d, accent: 0xffc93c,
    size: 30, enemies: 4, enemySpeed: 3.9, enemyKind: "gloink", parTime: 120, tall: 2 },
  { id: 21, name: "RP Libre : tout le cirque", theme: "rp", goal: "rp", count: 0, itemLabel: "",
    intro: "Le cirque entier est à toi ! Balade-toi partout : chapiteau, lac, Candy Canyon, manoir, Spudsy's, Shrimp Town, grande roue, mon bureau, le Vide... Et parle-moi : je suis une vraie IA, je te réponds pour de vrai.",
    objective: "Balade libre — discute avec Caine, la vraie IA",
    sky: 0x38bdf8, fog: 0xbae6fd, groundA: "#f7f3e8", groundB: "#1b1e2e", platform: 0xd7263d, accent: 0xffc93c,
    size: 70, enemies: 0, enemySpeed: 0, enemyKind: "none", parTime: 9999 },
];

export const SWITCH_COLORS = [
  { name: "rouge", hex: 0xef4444 },
  { name: "bleu", hex: 0x3b82f6 },
  { name: "vert", hex: 0x22c55e },
  { name: "jaune", hex: 0xfacc15 },
  { name: "violet", hex: 0xa855f7 },
];
// order indices into SWITCH_COLORS per switch level
export const SWITCH_ORDERS: Record<number, number[]> = {
  14: [0, 1, 2, 3, 4],
  17: [4, 3, 0, 2, 1, 0],
};
