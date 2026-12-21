import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { LEVELS } from "./game/levels";
import { CircusGame, DEFAULT_CONTROLS, QUALITY_LABELS, type ControlSettings, type GraphicsQuality, type HudState } from "./game/engine";

const FIELDS = actionFields<typeof Actions>();

type Screen = "loading" | "menu" | "map" | "journal" | "settings" | "game";

const LOAD_STEPS = [
  "Références des épisodes (YouTube) : chapiteau, Gloinks, Candy Canyon, manoir, Spudsy's…",
  "Conception des 20 niveaux + le RP libre",
  "Moteur 3D Three.js : personnage, Caine, plateformes, ennemis",
  "Décors générés en code, aucun asset officiel",
  "Branchement de la vraie IA de Caine",
  "Graphismes ultra : bloom, ombres douces, ciel dégradé, guirlandes, particules",
  "Sons synthétisés et contrôles tactiles",
  "Ouverture du chapiteau…",
];

const JOURNAL = [
  { title: "1. Les références", text: "Je me suis inspiré des lieux des épisodes vus sur YouTube : le Chapiteau à damier, les Gloinks du pilote, Candy Canyon et son sirop d'érable volé, le manoir hanté de Mildenhall, le fast-food Spudsy's, l'école, le bar noir et blanc, le softball, Poacher's Paradise, le bureau présidentiel, le Lac Numérique, Shrimp Town, le bureau de Caine, le Vide et la Cave des abstraits. Aucun asset officiel : tout est recréé en code, en hommage." },
  { title: "2. La conception des niveaux", text: "20 niveaux d'aventure avec une difficulté croissante, chacun avec son décor, sa palette et son objectif : récolter, grimper, livrer, échapper, photographier, activer des interrupteurs dans le bon ordre, toucher des cibles au lancer… Puis un 21e niveau en RP libre : tout le cirque en monde ouvert, sans objectif." },
  { title: "3. Le moteur 3D", text: "Three.js en troisième personne : joystick tactile à gauche, bouton SAUT à droite, caméra qui tourne au glisser du doigt, clavier ZQSD + espace sur ordinateur. Les décors sont des formes simples générées en code pour rester fluides sur un téléphone moyen. Les sons sont synthétisés en direct, sans fichiers audio." },
  { title: "4. Caine, la vraie IA", text: "Dans le niveau 21, Caine te suit en 3D (dentier flottant, yeux bleu et vert, haut-de-forme, canne) et agite la mâchoire quand il parle. Ses réponses sont générées par un vrai modèle d'IA côté serveur, avec un prompt qui lui donne sa personnalité, la connaissance des lieux et la mémoire de votre conversation. Il peut même déclencher des actions dans le jeu : confettis, danse, nuit, téléportation vers un lieu du cirque. Essaie de lui demander « emmène-moi au lac » !" },
  { title: "5. La sauvegarde", text: "Ta progression (niveaux débloqués, étoiles par niveau) et l'historique de ta conversation avec Caine sont sauvegardés côté serveur : tu peux fermer le jeu et reprendre où tu t'étais arrêté. Un bouton « Tout débloquer » dans les réglages permet de tester le RP sans finir la campagne." },
  { title: "6. Graphismes ultra + skip de niveaux", text: "Nouvelle passe graphique : post-traitement avec bloom et vignettage, ombres dynamiques haute résolution, ciel dégradé avec étoiles et nuages, textures procédurales (damier brillant, bois, bonbon, herbe, pierre), guirlandes lumineuses avec halos, projecteurs de scène, ballons, fanions, poussière magique, eau animée du lac et du sirop, Caine et le bouffon plus détaillés. Le réglage Qualité graphique (Auto par défaut) ajuste la résolution, les ombres et les effets selon les FPS pour rester fluide sur ton téléphone. Et si un niveau te bloque : bouton « Passer ce niveau » dans la pause (et dès l'écran d'intro), ou « Passer jusqu'ici » sur un niveau verrouillé de la carte. Le niveau passé est marqué « Passé » avec 0 étoile, le suivant se débloque, et tu peux toujours revenir le terminer plus tard pour gagner ses étoiles." },
  { title: "7. Le déplacement v2", text: "Refonte complète des contrôles : joystick flottant analogique qui apparaît sous ton pouce (petite poussée = marche lente, pleine poussée = sprint avec anneau doré), bouton COURSE à maintenir, accélération et freinage progressifs, personnage qui se penche dans les virages et dont la foulée suit la vitesse. Le saut a gagné le coyote time (sauter juste après le bord), le jump buffering (appuyer juste avant d'atterrir) et une hauteur variable selon la durée d'appui. On glisse le long des murs au lieu de rester coincé, les petites marches se montent toutes seules, la caméra suit en douceur, zoome au pincé, se recentre derrière toi en course (désactivable), et joystick + saut + caméra marchent en même temps avec trois doigts. Sensibilités réglables dans les réglages." },
  { title: "8. Les tests", text: "Le jeu a été testé niveau par niveau : menu, carte, niveaux 1, 2, 6, 18 et 20 joués de bout en bout, déblocage et sauvegarde vérifiés, et un vrai échange avec l'IA de Caine dans le niveau 21. Si quelque chose coince sur ton téléphone, dis-le-moi et je corrigerai." },
];

function Stars({ n, size = "text-lg" }: { n: number; size?: string }) {
  return (
    <span className={`${size} leading-none`} aria-label={`${n} étoile${n > 1 ? "s" : ""} sur 3`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={i <= n ? "text-amber-400" : "text-white/25"}>★</span>
      ))}
    </span>
  );
}

function CaineFace({ size = 120 }: { size?: number }) {
  // SVG portrait: floating dentures, mismatched eyes, top hat
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" role="img" aria-label="Caine, le maître du cirque" className="animate-floaty drop-shadow-[0_10px_24px_rgba(0,0,0,0.45)]">
      <rect x="72" y="6" width="56" height="52" rx="6" fill="#1b1e2e" />
      <rect x="72" y="44" width="56" height="12" fill="#d7263d" />
      <ellipse cx="100" cy="60" rx="52" ry="10" fill="#111318" />
      <path d="M38 92 Q100 58 162 92 L162 108 Q100 82 38 108 Z" fill="#e11d48" />
      {Array.from({ length: 9 }).map((_, i) => (
        <rect key={i} x={46 + i * 12.4} y={96 + Math.abs(i - 4) * 2.2} width="10" height="20" rx="3" fill="#ffffff" />
      ))}
      <circle cx="82" cy="98" r="11" fill="#2563eb" />
      <circle cx="118" cy="98" r="11" fill="#22c55e" />
      <circle cx="82" cy="100" r="4.5" fill="#111318" />
      <circle cx="118" cy="100" r="4.5" fill="#111318" />
      <path d="M48 138 Q100 162 152 138 L152 126 Q100 146 48 126 Z" fill="#e11d48" />
      {Array.from({ length: 9 }).map((_, i) => (
        <rect key={i} x={54 + i * 11.4} y={120 - Math.abs(i - 4) * 1.6} width="9" height="16" rx="3" fill="#ffffff" />
      ))}
      <path d="M70 168 L100 156 L130 168 L118 192 L82 192 Z" fill="#d7263d" />
      <path d="M92 164 L100 158 L108 164 L104 186 L96 186 Z" fill="#ffffff" />
    </svg>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [screen, setScreen] = useState<Screen>("loading");
  const [loadStep, setLoadStep] = useState(0);
  const [levelId, setLevelId] = useState(1);
  const [gameSession, setGameSession] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [quality, setQuality] = useState<GraphicsQuality>(() => {
    try {
      const q = localStorage.getItem("cirque-quality");
      return q === "high" || q === "medium" || q === "low" ? q : "auto";
    } catch { return "auto"; }
  });
  const changeQuality = (q: GraphicsQuality) => {
    setQuality(q);
    try { localStorage.setItem("cirque-quality", q); } catch { /* ignore */ }
  };
  const [controls, setControls] = useState<ControlSettings>(() => {
    try {
      const raw = localStorage.getItem("cirque-controls");
      if (raw) {
        const p = JSON.parse(raw) as Partial<ControlSettings>;
        return {
          joySens: Math.min(1.6, Math.max(0.5, Number(p.joySens) || 1)),
          camSens: Math.min(2, Math.max(0.4, Number(p.camSens) || 1)),
          camAutoCenter: p.camAutoCenter !== false,
        };
      }
    } catch { /* ignore */ }
    return { ...DEFAULT_CONTROLS };
  });
  const changeControls = (patch: Partial<ControlSettings>) => {
    setControls((c) => {
      const next = { ...c, ...patch };
      try { localStorage.setItem("cirque-controls", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };
  const [skipTarget, setSkipTarget] = useState<number | null>(null);
  const [skipError, setSkipError] = useState("");

  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const unlocked = state.data?.unlocked ?? 1;
  const stars = state.data?.stars ?? {};
  const skipped = state.data?.skipped ?? {};
  const unlockAll = state.data?.unlockAll ?? false;
  const totalStars = Object.values(stars).reduce((a, b) => a + b, 0);
  const isUnlocked = (id: number) => unlockAll || id <= unlocked;

  useEffect(() => {
    if (screen !== "loading") return;
    const iv = setInterval(() => {
      setLoadStep((s) => {
        if (s >= LOAD_STEPS.length - 1) {
          clearInterval(iv);
          setTimeout(() => setScreen("menu"), 450);
          return s;
        }
        return s + 1;
      });
    }, 340);
    return () => clearInterval(iv);
  }, [screen]);

  const play = (id: number) => {
    setLevelId(id);
    setGameSession((session) => session + 1);
    setScreen("game");
  };

  const unlockMutation = useMutation({
    mutationFn: (value: boolean) => api.setUnlockAll({ value }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });
  const resetMutation = useMutation({
    mutationFn: () => api.resetProgress({}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });
  const skipToMutation = useMutation({
    mutationFn: (level: number) => api.skipToLevel({ level }),
    onSuccess: (_data, level) => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      setSkipTarget(null);
      setSkipError("");
      play(level);
    },
    onError: (e) => setSkipError(e instanceof Error ? e.message : "Le skip a échoué, réessaie."),
  });
  const clearChatMutation = useMutation({
    mutationFn: () => api.clearChat({}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });


  if (screen === "game") {
    return (
      <GameScreen
        key={`${levelId}-${gameSession}`}
        levelId={levelId}
        soundOn={soundOn}
        quality={quality}
        controls={controls}
        initialChat={state.data?.chat ?? []}
        onExit={() => { setScreen("map"); queryClient.invalidateQueries({ queryKey: ["state"] }); }}
        onNext={(id) => play(id)}
        onReplay={() => play(levelId)}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-[#141b3d] text-[#f7f3e8] font-display select-none">
      <div className="tent-stripes h-4 w-full" />
      <div className="mx-auto max-w-2xl px-4 pb-10 pt-safe">
        {screen === "loading" && (
          <div className="flex min-h-[80dvh] flex-col items-center justify-center text-center">
            <CaineFace size={150} />
            <h1 className="mt-4 text-3xl font-extrabold">Cirque Numérique 3D</h1>
            <p className="mt-1 text-[#b9c2e8]">21 niveaux · Caine est une vraie IA</p>
            <div className="mt-8 w-full max-w-sm">
              <div className="h-4 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-gradient-to-r from-[#d7263d] via-[#ffc93c] to-[#22d3ee] transition-all duration-300"
                  style={{ width: `${((loadStep + 1) / LOAD_STEPS.length) * 100}%` }} />
              </div>
              <p className="mt-3 min-h-10 text-sm text-[#b9c2e8]" role="status">{LOAD_STEPS[loadStep]}</p>
              <p className="text-xs text-white/40">Étape {loadStep + 1} / {LOAD_STEPS.length}</p>
            </div>
          </div>
        )}

        {screen === "menu" && (
          <div className="animate-pop">
            <div className="flex flex-col items-center pt-6 text-center">
              <CaineFace size={140} />
              <h1 className="mt-2 text-4xl font-extrabold leading-tight">Cirque Numérique <span className="text-[#ffc93c]">3D</span></h1>
              <p className="mt-1 max-w-md text-[#b9c2e8]">
                20 niveaux d'aventure dans les lieux des épisodes, puis le niveau 21 en RP libre :
                balade-toi dans tout le cirque et parle à Caine, une vraie IA.
              </p>
              <div className="mt-3 flex items-center gap-3 text-sm">
                <span className="rounded-full bg-white/10 px-3 py-1">★ {totalStars} / 60 étoiles</span>
                <span className="rounded-full bg-white/10 px-3 py-1">Niveau {Math.min(unlocked, 21)} / 21</span>
              </div>
            </div>
            <div className="mt-7 flex flex-col gap-3">
              <button type="button" onClick={() => play(Math.min(unlocked, 21))}
                className="rounded-2xl bg-[#d7263d] px-6 py-4 text-xl font-extrabold shadow-[0_6px_0_#8f1626] active:translate-y-1 active:shadow-none">
                ▶ Continuer — Niveau {Math.min(unlocked, 21)}
              </button>
              <button type="button" onClick={() => setScreen("map")}
                className="rounded-2xl bg-[#2563eb] px-6 py-4 text-lg font-bold shadow-[0_6px_0_#173a8a] active:translate-y-1 active:shadow-none">
                Carte des 21 niveaux
              </button>
              <button type="button" onClick={() => play(21)} disabled={!isUnlocked(21)}
                className="rounded-2xl bg-gradient-to-r from-[#7c3aed] to-[#ec4899] px-6 py-4 text-lg font-bold shadow-[0_6px_0_#4c1d95] active:translate-y-1 active:shadow-none disabled:opacity-40 disabled:shadow-none">
                {isUnlocked(21) ? "Niveau 21 — RP libre avec Caine (vraie IA)" : "Niveau 21 — RP libre (termine la campagne ou tout débloquer)"}
              </button>
              <div className="grid grid-cols-2 gap-3">
                <button type="button" onClick={() => setScreen("journal")}
                  className="rounded-2xl bg-white/10 px-4 py-3.5 font-bold active:bg-white/20">
                  Journal de construction
                </button>
                <button type="button" onClick={() => setScreen("settings")}
                  className="rounded-2xl bg-white/10 px-4 py-3.5 font-bold active:bg-white/20">
                  Réglages
                </button>
              </div>
            </div>
            <div className="checker mt-8 h-9 rounded-xl opacity-90" aria-hidden />
            <p className="mt-3 text-center text-xs text-white/40">
              Hommage fait maison, tout est généré en code. Joystick + SAUT sur mobile, ZQSD + espace sur ordinateur.
            </p>
          </div>
        )}

        {screen === "map" && (
          <div className="animate-pop pt-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-2xl font-extrabold">Carte des niveaux</h2>
              <button type="button" onClick={() => setScreen("menu")} className="rounded-xl bg-white/10 px-4 py-2 font-bold">← Menu</button>
            </div>
            <p className="mt-1 text-sm text-[#b9c2e8]">★ {totalStars} / 60 · Termine un niveau pour débloquer le suivant, ou touche un niveau verrouillé pour passer jusqu'à lui.</p>
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {LEVELS.map((l) => {
                const open = isUnlocked(l.id);
                const st = stars[String(l.id)] ?? 0;
                const wasSkipped = !!skipped[String(l.id)] && st === 0;
                return (
                  <button key={l.id} type="button" onClick={() => open ? play(l.id) : setSkipTarget(l.id)}
                    aria-label={`Niveau ${l.id} : ${l.name}${open ? wasSkipped ? " (passé, 0 étoile)" : "" : " (verrouillé, passer jusqu'ici)"}`}
                    className={`rounded-2xl p-3 text-left transition active:scale-[0.98] ${l.id === 21
                      ? "col-span-2 bg-gradient-to-r from-[#7c3aed] to-[#ec4899] sm:col-span-3"
                      : open ? "bg-[#1e2757] ring-1 ring-white/10" : "bg-white/5 ring-1 ring-dashed ring-white/20"}`}>
                    <div className="flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#d7263d] text-base font-extrabold">
                        {open ? l.id : "🔒"}
                      </span>
                      {l.id < 21 && (wasSkipped
                        ? <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[11px] font-extrabold text-amber-300 ring-1 ring-amber-400/50">⏭ PASSÉ</span>
                        : <Stars n={st} size="text-sm" />)}
                      {l.id === 21 && <span className="rounded-full bg-black/30 px-2.5 py-0.5 text-xs font-bold">VRAIE IA</span>}
                    </div>
                    <p className="mt-2 text-[15px] font-bold leading-tight">{l.name}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-[#b9c2e8]">
                      {open ? (wasSkipped ? "Passé sans étoile — rejoue-le pour gagner ses ★" : l.objective) : "Verrouillé — touche pour passer jusqu'ici ⏭"}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {skipTarget !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Confirmer le skip de niveaux">
            <div className="animate-pop w-full max-w-sm rounded-3xl bg-[#141b3d] p-6 text-center shadow-2xl ring-1 ring-amber-400/50">
              <p className="text-4xl" aria-hidden>⏭</p>
              <h3 className="mt-2 text-xl font-extrabold">Passer jusqu'au niveau {skipTarget} ?</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#b9c2e8]">
                Les niveaux intermédiaires non terminés seront marqués « Passé » avec 0 étoile,
                et tu commenceras directement « {LEVELS[skipTarget - 1]?.name} ». Tu pourras toujours revenir les terminer plus tard.
              </p>
              {skipError && <p className="mt-2 text-sm font-bold text-red-300" role="alert">{skipError}</p>}
              <button type="button" disabled={skipToMutation.isPending} onClick={() => skipToMutation.mutate(skipTarget)}
                className="mt-5 w-full rounded-2xl bg-amber-400 px-6 py-3.5 text-lg font-extrabold text-[#3a2a00] disabled:opacity-50">
                {skipToMutation.isPending ? "Skip en cours…" : `Oui, passer jusqu'au niveau ${skipTarget}`}
              </button>
              <button type="button" onClick={() => { setSkipTarget(null); setSkipError(""); }}
                className="mt-2 w-full rounded-2xl bg-white/10 px-6 py-3 font-bold">
                Annuler
              </button>
            </div>
          </div>
        )}

        {screen === "journal" && (
          <div className="animate-pop pt-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-2xl font-extrabold">Journal de construction</h2>
              <button type="button" onClick={() => setScreen("menu")} className="rounded-xl bg-white/10 px-4 py-2 font-bold">← Menu</button>
            </div>
            <p className="mt-1 text-[#b9c2e8]">Tu voulais voir comment je travaille : voici les étapes de fabrication du jeu.</p>
            <div className="mt-4 flex flex-col gap-3">
              {JOURNAL.map((j) => (
                <section key={j.title} className="rounded-2xl bg-[#1e2757] p-4 ring-1 ring-white/10">
                  <h3 className="text-lg font-extrabold text-[#ffc93c]">{j.title}</h3>
                  <p className="mt-1 text-[15px] leading-relaxed text-[#e6e9fb]">{j.text}</p>
                </section>
              ))}
            </div>
          </div>
        )}

        {screen === "settings" && (
          <div className="animate-pop pt-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-2xl font-extrabold">Réglages</h2>
              <button type="button" onClick={() => setScreen("menu")} className="rounded-xl bg-white/10 px-4 py-2 font-bold">← Menu</button>
            </div>
            <div className="mt-4 flex flex-col gap-3">
              <section className="rounded-2xl bg-[#1e2757] p-4 ring-1 ring-white/10" aria-label="Qualité graphique">
                <h3 className="font-bold">Qualité graphique</h3>
                <p className="text-sm text-[#b9c2e8]">
                  Bloom, ombres douces, ciel dégradé, guirlandes et particules. En Auto, le jeu ajuste
                  résolution et effets selon les FPS pour rester fluide sur ton téléphone.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Choisir la qualité graphique">
                  {(Object.keys(QUALITY_LABELS) as GraphicsQuality[]).map((q) => (
                    <button key={q} type="button" role="radio" aria-checked={quality === q} onClick={() => changeQuality(q)}
                      className={`rounded-xl px-3 py-3 font-extrabold ${quality === q
                        ? "bg-[#d7263d] text-white shadow-[0_4px_0_#8f1626]"
                        : "bg-white/10 text-[#b9c2e8]"}`}>
                      {QUALITY_LABELS[q]}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-white/45">
                  {quality === "auto" && "Auto : démarre en Élevée et baisse tout seul si ça rame, remonte quand ça redevient fluide."}
                  {quality === "high" && "Élevée : graphismes au maximum (peut ramer sur un téléphone moyen)."}
                  {quality === "medium" && "Moyenne : bloom et effets réduits, résolution plafonnée."}
                  {quality === "low" && "Faible : priorité à la fluidité, effets coupés."}
                </p>
              </section>
              <section className="rounded-2xl bg-[#1e2757] p-4 ring-1 ring-white/10" aria-label="Réglages de déplacement">
                <h3 className="font-bold">Déplacement</h3>
                <p className="text-sm text-[#b9c2e8]">
                  Joystick flottant analogique : petite poussée = marche lente, pleine poussée = sprint.
                  Bouton COURSE à maintenir, SAUT plus haut si tu maintiens. Pince l'écran pour zoomer la caméra.
                </p>
                <label className="mt-4 block">
                  <span className="flex items-center justify-between text-sm font-bold">
                    Sensibilité du joystick
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{Math.round(controls.joySens * 100)} %</span>
                  </span>
                  <input type="range" min={0.5} max={1.6} step={0.05} value={controls.joySens}
                    aria-label="Sensibilité du joystick"
                    onChange={(e) => changeControls({ joySens: Number(e.target.value) })}
                    className="mt-2 w-full accent-[#ffc93c]" />
                  <span className="flex justify-between text-[11px] text-white/45"><span>Doux</span><span>Vif</span></span>
                </label>
                <label className="mt-3 block">
                  <span className="flex items-center justify-between text-sm font-bold">
                    Sensibilité de la caméra
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{Math.round(controls.camSens * 100)} %</span>
                  </span>
                  <input type="range" min={0.4} max={2} step={0.05} value={controls.camSens}
                    aria-label="Sensibilité de la caméra"
                    onChange={(e) => changeControls({ camSens: Number(e.target.value) })}
                    className="mt-2 w-full accent-[#22d3ee]" />
                  <span className="flex justify-between text-[11px] text-white/45"><span>Lente</span><span>Rapide</span></span>
                </label>
                <label className="mt-4 flex items-center justify-between gap-4">
                  <span>
                    <span className="block text-sm font-bold">Caméra qui se recentre en courant</span>
                    <span className="text-sm text-[#b9c2e8]">En course prolongée, la caméra revient doucement derrière toi.</span>
                  </span>
                  <input type="checkbox" checked={controls.camAutoCenter} aria-label="Caméra qui se recentre en courant"
                    onChange={(e) => changeControls({ camAutoCenter: e.target.checked })}
                    className="h-7 w-7 shrink-0 accent-[#d7263d]" />
                </label>
              </section>
              <label className="flex items-center justify-between gap-4 rounded-2xl bg-[#1e2757] p-4 ring-1 ring-white/10">
                <span>
                  <span className="block font-bold">Tout débloquer</span>
                  <span className="text-sm text-[#b9c2e8]">Accède aux 21 niveaux tout de suite, pour tester le RP avec Caine.</span>
                </span>
                <input type="checkbox" checked={unlockAll} aria-label="Tout débloquer"
                  onChange={(e) => unlockMutation.mutate(e.target.checked)}
                  className="h-7 w-7 shrink-0 accent-[#d7263d]" />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-2xl bg-[#1e2757] p-4 ring-1 ring-white/10">
                <span>
                  <span className="block font-bold">Sons du jeu</span>
                  <span className="text-sm text-[#b9c2e8]">Effets sonores synthétisés.</span>
                </span>
                <input type="checkbox" checked={soundOn} aria-label="Sons du jeu"
                  onChange={(e) => setSoundOn(e.target.checked)}
                  className="h-7 w-7 shrink-0 accent-[#d7263d]" />
              </label>
              <button type="button" onClick={() => clearChatMutation.mutate()}
                className="rounded-2xl bg-white/10 px-4 py-3.5 text-left font-bold">
                Effacer la conversation avec Caine
                {clearChatMutation.isSuccess && <span className="ml-2 text-sm text-emerald-300">Fait !</span>}
              </button>
              <button type="button" onClick={() => resetMutation.mutate()}
                className="rounded-2xl bg-[#d7263d]/20 px-4 py-3.5 text-left font-bold text-red-200 ring-1 ring-[#d7263d]/50">
                Réinitialiser la progression
                {resetMutation.isSuccess && <span className="ml-2 text-sm text-emerald-300">Fait !</span>}
              </button>
              <section className="rounded-2xl bg-[#1e2757] p-4 ring-1 ring-white/10">
                <h3 className="font-extrabold text-[#ffc93c]">Contrôles</h3>
                <ul className="mt-1 list-inside list-disc text-[15px] leading-relaxed text-[#e6e9fb]">
                  <li>Mobile : joystick flottant à gauche (touche où tu veux, petite poussée = marche, à fond = sprint), bouton COURSE à maintenir, SAUT plus haut si tu maintiens, glisse l'écran pour la caméra, pince pour zoomer. Tout marche en même temps avec plusieurs doigts.</li>
                  <li>Ordinateur : ZQSD ou flèches pour bouger, Maj pour sprinter, espace pour sauter (maintenir = plus haut), E pour l'action, souris glissée pour la caméra, molette pour zoomer.</li>
                  <li>Niveau 21 : bouton « Parler à Caine » pour discuter avec la vraie IA.</li>
                  <li>Un niveau te bloque ? Bouton « Passer ce niveau » dans la pause, ou touche un niveau verrouillé sur la carte pour passer jusqu'à lui.</li>
                </ul>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- Game screen ----------------
interface ChatMsg { role: "user" | "caine"; text: string }

function GameScreen({ levelId, soundOn, quality, controls, initialChat, onExit, onNext, onReplay }: {
  levelId: number;
  soundOn: boolean;
  quality: GraphicsQuality;
  controls: ControlSettings;
  initialChat: { id: number; role: "user" | "caine"; text: string }[];
  onExit: () => void;
  onNext: (id: number) => void;
  onReplay: () => void;
}) {
  const level = LEVELS[levelId - 1]!;
  const isRP = levelId === 21;
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<CircusGame | null>(null);
  const [phase, setPhase] = useState<"intro" | "playing" | "paused" | "finished" | "failed">("intro");
  const [hud, setHud] = useState<HudState>({ progress: 0, total: level.count, hearts: 3, timeSec: 0, timeLeft: level.timeLimit ?? null, message: "", carrying: false, zone: "le Chapiteau", fps: 60, qualityTier: "Élevée" });
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [skipError, setSkipError] = useState("");
  const [result, setResult] = useState<{ stars: number; timeSec: number } | null>(null);
  const [failReason, setFailReason] = useState("");
  const queryClient = useQueryClient();

  const [chatOpen, setChatOpen] = useState(false);
  const [chat, setChat] = useState<ChatMsg[]>(() => initialChat.map((m) => ({ role: m.role, text: m.text.replace(/\[(confettis|danse|nuit|jour|teleport:[a-z]+)\]/g, "").trim() })));
  const [draft, setDraft] = useState("");
  const [caineThinking, setCaineThinking] = useState(false);
  const [caineBubble, setCaineBubble] = useState("");
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const zoneRef = useRef("le Chapiteau");

  const skipMutation = useMutation({
    mutationFn: () => api.skipLevel({ level: levelId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      setConfirmSkip(false);
      onNext(levelId + 1);
    },
    onError: (e) => setSkipError(e instanceof Error ? e.message : "Le skip a échoué, réessaie."),
  });
  const completeMutation = useMutation({
    mutationFn: (args: { level: number; stars: number }) => api.completeLevel(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });

  useEffect(() => {
    if (!mountRef.current) return;
    const game = new CircusGame(mountRef.current, levelId, {
      onHud: (h) => { setHud(h); zoneRef.current = h.zone; },
      onFinish: (stars, timeSec) => {
        setResult({ stars, timeSec });
        setPhase("finished");
        completeMutation.mutate({ level: levelId, stars });
      },
      onFail: (reason) => { setFailReason(reason); setPhase("failed"); },
    }, quality, controls);
    game.soundOn = soundOn;
    gameRef.current = game;
    return () => { game.dispose(); gameRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelId]);

  // keyboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const g = gameRef.current; if (!g) return;
      const k = e.key.toLowerCase();
      if (k === " ") { e.preventDefault(); if (!e.repeat) g.jumpPress(); }
      else if (k === "e") { if (!e.repeat) g.action(); }
      else {
        if (k.startsWith("arrow")) e.preventDefault();
        g.keys.add(k); // "shift" inclus : Maj = sprint
      }
    };
    const up = (e: KeyboardEvent) => {
      const g = gameRef.current; if (!g) return;
      const k = e.key.toLowerCase();
      if (k === " ") g.jumpRelease();
      g.keys.delete(k);
    };
    const blur = () => {
      const g = gameRef.current; if (!g) return;
      g.keys.clear(); g.jumpRelease(); g.sprintHeld = false; g.joyX = 0; g.joyY = 0;
    };
    window.addEventListener("blur", blur);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, []);

  useEffect(() => {
    chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight, behavior: "smooth" });
  }, [chat, caineThinking, chatOpen]);

  const start = () => {
    setPhase("playing");
    gameRef.current?.start();
    if (isRP && chat.length === 0) {
      setCaineBubble("Te voilà dans mon cirque, mon étoile ! Balade-toi partout, et appuie sur « Parler à Caine » pour discuter avec moi pour de vrai.");
      gameRef.current?.setSpeaking(true);
    }
  };

  const parseActions = useCallback((reply: string) => {
    const g = gameRef.current;
    const tags = [...reply.matchAll(/\[(confettis|danse|nuit|jour|teleport:([a-z]+))\]/g)];
    for (const t of tags) {
      if (!g) break;
      if (t[1] === "confettis") g.confettiBurst();
      else if (t[1] === "danse") g.dance();
      else if (t[1] === "nuit") g.setNight(true);
      else if (t[1] === "jour") g.setNight(false);
      else if (t[2]) g.teleport(t[2]);
    }
    return reply.replace(/\[(confettis|danse|nuit|jour|teleport:[a-z]+)\]/g, "").trim();
  }, []);

  const sendChat = async (text: string) => {
    const msg = text.trim();
    if (!msg || caineThinking) return;
    setDraft("");
    setChat((c) => [...c, { role: "user", text: msg }]);
    setCaineThinking(true);
    gameRef.current?.setSpeaking(true);
    try {
      const { reply } = await api.chatCaine({ message: msg, zone: zoneRef.current });
      const clean = parseActions(reply);
      setChat((c) => [...c, { role: "caine", text: clean }]);
      setCaineBubble(clean);
      gameRef.current?.setSpeaking(true);
    } catch {
      const fallback = "Oh là là, ma connexion au cirque a glitché ! Réessaie dans un instant, mon étoile.";
      setChat((c) => [...c, { role: "caine", text: fallback }]);
      setCaineBubble(fallback);
    } finally {
      setCaineThinking(false);
    }
  };

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  return (
    <div className="fixed inset-0 overflow-hidden bg-black font-display text-white select-none">
      <div ref={mountRef} className="absolute inset-0" aria-label={`Jeu 3D : ${level.name}`} />

      {/* HUD top */}
      <div className="pointer-events-none absolute inset-x-0 top-0 pt-safe">
        <div className="flex items-start justify-between gap-2 px-3 pt-2">
          <div className="pointer-events-auto flex shrink-0 gap-2">
            <button type="button" aria-label="Retour à la carte des niveaux" onClick={onExit}
              className="whitespace-nowrap rounded-xl bg-black/55 px-3 py-2 text-sm font-bold backdrop-blur">← Carte</button>
            {phase === "playing" && (
              <button type="button" aria-label="Pause" onClick={() => { setPhase("paused"); gameRef.current?.pause(true); }}
                className="rounded-xl bg-black/55 px-3 py-2 text-sm font-bold backdrop-blur">❚❚</button>
            )}
          </div>
          <div className="min-w-0 rounded-xl bg-black/55 px-3 py-1.5 text-center backdrop-blur">
            <p className="text-[13px] font-extrabold leading-tight">{levelId}. {level.name}</p>
            <p className="text-[11px] leading-tight text-white/75">{isRP ? `Zone : ${hud.zone}` : level.objective}</p>
          </div>
          <div className="shrink-0 whitespace-nowrap rounded-xl bg-black/55 px-3 py-1.5 text-right backdrop-blur">
            {!isRP && <p className="text-sm font-extrabold leading-tight">
              {level.goal === "reach" || level.goal === "escape" ? `★ bonus ${hud.progress}` : `${hud.progress} / ${hud.total}`}
            </p>}
            <p className={`text-[12px] leading-tight ${hud.timeLeft !== null && hud.timeLeft <= 15 ? "font-extrabold text-red-300" : "text-white/75"}`}>
              {hud.timeLeft !== null ? `⏱ ${hud.timeLeft}s` : fmt(hud.timeSec)}
              {!isRP && <span className="ml-1.5">{"♥".repeat(hud.hearts)}<span className="text-white/30">{"♥".repeat(Math.max(0, 3 - hud.hearts))}</span></span>}
            </p>
            <p className="text-[10px] leading-tight text-white/50">{hud.fps} FPS · {hud.qualityTier}</p>
          </div>
        </div>
        {hud.message && phase === "playing" && (
          <div className="mx-auto mt-2 w-fit max-w-[92vw] rounded-full bg-[#ffc93c] px-4 py-1.5 text-center text-sm font-extrabold text-[#3a2a00] shadow" role="status">
            {hud.message}
          </div>
        )}
        {isRP && caineBubble && phase === "playing" && !chatOpen && (
          <div className="mx-auto mt-2 flex w-fit max-w-[92vw] items-start gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-[#1b1e2e] shadow-lg" role="status">
            <span className="mt-0.5 shrink-0 rounded-full bg-[#d7263d] px-2 py-0.5 text-[11px] font-extrabold text-white">CAINE</span>
            <p className="text-sm font-semibold leading-snug">{caineBubble}</p>
            <button type="button" aria-label="Fermer le message de Caine" onClick={() => setCaineBubble("")}
              className="pointer-events-auto shrink-0 px-1 font-extrabold text-black/40">✕</button>
          </div>
        )}
      </div>

      {/* Touch controls */}
      {phase === "playing" && !chatOpen && (
        <>
          <Joystick onMove={(x, y) => { const g = gameRef.current; if (g) { g.joyX = x; g.joyY = y; } }} />
          <div className="absolute bottom-safe-offset-6 right-4 flex items-end gap-3">
            <HoldButton label="COURSE" ariaLabel="Courir (maintenir)"
              className="mb-1 h-[68px] w-[68px] bg-[#f59e0b]/85 text-[12px]"
              activeClassName="bg-[#fbbf24] scale-95 ring-4 ring-white/60"
              onHold={(v) => { const g = gameRef.current; if (g) g.sprintHeld = v; }} />
            <div className="flex flex-col items-center gap-3">
              <button type="button" aria-label="Action"
                onPointerDown={(e) => { e.preventDefault(); gameRef.current?.action(); }}
                className="flex h-[68px] w-[68px] touch-none select-none items-center justify-center rounded-full bg-[#2563eb]/85 text-[13px] font-extrabold shadow-lg backdrop-blur active:scale-95">
                ACTION
              </button>
              <HoldButton label="SAUT" ariaLabel="Sauter (maintenir pour sauter plus haut)"
                className="h-[84px] w-[84px] bg-[#d7263d]/90 text-base"
                activeClassName="bg-[#f43f5e] scale-95 ring-4 ring-white/60"
                onHold={(v) => { const g = gameRef.current; if (!g) return; if (v) g.jumpPress(); else g.jumpRelease(); }} />
            </div>
          </div>
          {isRP && (
            <button type="button" onClick={() => setChatOpen(true)}
              className="absolute bottom-safe-offset-44 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-gradient-to-r from-[#7c3aed] to-[#ec4899] px-5 py-3.5 text-[15px] font-extrabold shadow-xl active:scale-95">
              Parler à Caine (vraie IA)
            </button>
          )}
        </>
      )}

      {/* Chat RP */}
      {isRP && chatOpen && phase === "playing" && (
        <div className="absolute inset-x-0 bottom-0 flex max-h-[62dvh] flex-col rounded-t-3xl bg-[#141b3d]/97 shadow-2xl backdrop-blur pb-safe">
          <div className="flex items-center justify-between px-4 pt-3">
            <p className="font-extrabold">Discussion avec Caine <span className="ml-1 rounded-full bg-[#ec4899] px-2 py-0.5 text-[11px]">VRAIE IA</span></p>
            <button type="button" aria-label="Fermer le chat" onClick={() => setChatOpen(false)}
              className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-bold">Fermer ✕</button>
          </div>
          <div ref={chatScrollRef} className="min-h-24 flex-1 overflow-y-auto px-4 py-3">
            {chat.length === 0 && (
              <p className="text-sm text-[#b9c2e8]">Dis bonjour à Caine, demande-lui de t'emmener quelque part, de danser, de faire des confettis… Il te répond pour de vrai.</p>
            )}
            <div className="flex flex-col gap-2">
              {chat.map((m, i) => (
                <div key={i} className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[15px] leading-snug ${m.role === "user"
                  ? "self-end bg-[#2563eb] text-white"
                  : "self-start bg-white text-[#1b1e2e]"}`}>
                  {m.role === "caine" && <span className="mb-0.5 block text-[11px] font-extrabold text-[#d7263d]">CAINE</span>}
                  {m.text}
                </div>
              ))}
              {caineThinking && (
                <div className="self-start rounded-2xl bg-white px-3.5 py-2.5 text-[#1b1e2e]" role="status" aria-label="Caine réfléchit">
                  <span className="text-[11px] font-extrabold text-[#d7263d]">CAINE </span>
                  <span className="typing-dot">●</span><span className="typing-dot" style={{ animationDelay: "0.2s" }}>●</span><span className="typing-dot" style={{ animationDelay: "0.4s" }}>●</span>
                </div>
              )}
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto px-4 pb-2">
            {["Emmène-moi au lac !", "Fais des confettis !", "Danse avec moi !", "Fais tomber la nuit", "Raconte-moi une blague", "On va où, Caine ?"].map((s) => (
              <button key={s} type="button" onClick={() => void sendChat(s)} disabled={caineThinking}
                className="shrink-0 rounded-full bg-white/12 px-3.5 py-2 text-sm font-bold disabled:opacity-40">{s}</button>
            ))}
          </div>
          <form className="flex gap-2 px-4 pb-3" onSubmit={(e) => { e.preventDefault(); void sendChat(draft); }}>
            <input {...FIELDS.chatCaine.message} value={draft} onChange={(e) => setDraft(e.target.value)}
              aria-label="Ton message à Caine" placeholder="Écris à Caine…"
              className="min-w-0 flex-1 rounded-full bg-white/12 px-4 py-3 text-[16px] text-white placeholder:text-white/45 outline-none focus:ring-2 focus:ring-[#ec4899]" />
            <button type="submit" disabled={caineThinking || !draft.trim()}
              className="shrink-0 rounded-full bg-[#d7263d] px-5 py-3 font-extrabold disabled:opacity-40">
              Envoyer
            </button>
          </form>
        </div>
      )}

      {/* Intro overlay */}
      {phase === "intro" && (
        <div className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-black/75 via-black/25 to-transparent p-4 pb-safe sm:items-center">
          <div className="animate-pop w-full max-w-md rounded-3xl bg-[#141b3d]/95 p-5 shadow-2xl ring-1 ring-white/15">
            <p className="text-xs font-extrabold uppercase tracking-widest text-[#ffc93c]">Niveau {levelId} / 21</p>
            <h2 className="mt-1 text-2xl font-extrabold leading-tight">{level.name}</h2>
            <div className="mt-3 flex gap-3">
              <div className="shrink-0"><CaineFace size={64} /></div>
              <p className="text-[15px] leading-relaxed text-[#e6e9fb]">{level.intro}</p>
            </div>
            <p className="mt-3 rounded-xl bg-white/10 px-3.5 py-2.5 text-sm font-bold">
              Objectif : {level.objective}
              {level.timeLimit ? ` · Chrono : ${level.timeLimit} s` : ""}
            </p>
            <p className="mt-2 text-xs text-[#b9c2e8]">Joystick flottant : petite poussée = marche, à fond = sprint · COURSE à maintenir · SAUT maintenu = plus haut · glisse l'écran pour la caméra{level.goal === "target" ? " · ACTION pour lancer" : ""}</p>
            <button type="button" onClick={start}
              className="mt-4 w-full rounded-2xl bg-[#d7263d] px-6 py-4 text-xl font-extrabold shadow-[0_6px_0_#8f1626] active:translate-y-1 active:shadow-none">
              {isRP ? "Entrer dans le cirque" : "Commencer le niveau"}
            </button>
            {!isRP && (
              <button type="button" onClick={() => setConfirmSkip(true)}
                className="mt-2 w-full rounded-2xl bg-amber-400/15 px-6 py-3 font-extrabold text-amber-300 ring-1 ring-amber-400/60">
                ⏭ Passer ce niveau
              </button>
            )}
            <button type="button" onClick={onExit} className="mt-2 w-full rounded-2xl bg-white/10 px-6 py-3 font-bold">
              Retour à la carte
            </button>
          </div>
        </div>
      )}

      {phase === "paused" && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 p-4">
          <div className="animate-pop w-full max-w-sm rounded-3xl bg-[#141b3d] p-5 text-center shadow-2xl">
            <h2 className="text-2xl font-extrabold">Pause</h2>
            <p className="mt-1 text-sm text-[#b9c2e8]">{level.objective}</p>
            <button type="button" onClick={() => { setPhase("playing"); gameRef.current?.pause(false); }}
              className="mt-4 w-full rounded-2xl bg-[#d7263d] px-6 py-3.5 text-lg font-extrabold">Reprendre</button>
            {!isRP && (
              <button type="button" onClick={() => setConfirmSkip(true)}
                className="mt-2 w-full rounded-2xl bg-amber-400 px-6 py-3.5 text-lg font-extrabold text-[#3a2a00] shadow-[0_5px_0_#92600a] active:translate-y-1 active:shadow-none">
                ⏭ Passer ce niveau
              </button>
            )}
            <button type="button" onClick={onReplay} className="mt-2 w-full rounded-2xl bg-white/10 px-6 py-3 font-bold">Recommencer le niveau</button>
            <button type="button" onClick={onExit} className="mt-2 w-full rounded-2xl bg-white/10 px-6 py-3 font-bold">Carte des niveaux</button>
          </div>
        </div>
      )}

      {phase === "finished" && result && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-4">
          <div className="animate-pop w-full max-w-sm rounded-3xl bg-[#141b3d] p-6 text-center shadow-2xl ring-1 ring-[#ffc93c]/50">
            <CaineFace size={84} />
            <h2 className="mt-1 text-3xl font-extrabold">Niveau terminé !</h2>
            <div className="mt-2"><Stars n={result.stars} size="text-5xl" /></div>
            <p className="mt-2 text-[#b9c2e8]">Temps : {fmt(result.timeSec)} · {level.name}</p>
            {levelId < 21 && (
              <button type="button" onClick={() => onNext(levelId + 1)}
                className="mt-5 w-full rounded-2xl bg-[#d7263d] px-6 py-4 text-lg font-extrabold shadow-[0_6px_0_#8f1626] active:translate-y-1 active:shadow-none">
                Niveau suivant : {LEVELS[levelId]!.name}
              </button>
            )}
            <button type="button" onClick={onReplay} className="mt-2 w-full rounded-2xl bg-white/10 px-6 py-3 font-bold">Rejouer pour 3 étoiles</button>
            <button type="button" onClick={onExit} className="mt-2 w-full rounded-2xl bg-white/10 px-6 py-3 font-bold">Carte des niveaux</button>
          </div>
        </div>
      )}

      {phase === "failed" && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 p-4">
          <div className="animate-pop w-full max-w-sm rounded-3xl bg-[#141b3d] p-6 text-center shadow-2xl">
            <CaineFace size={84} />
            <h2 className="mt-1 text-2xl font-extrabold">Oh non !</h2>
            <p className="mt-1 text-[#b9c2e8]">{failReason}</p>
            <button type="button" onClick={onReplay}
              className="mt-5 w-full rounded-2xl bg-[#d7263d] px-6 py-4 text-lg font-extrabold">Réessayer</button>
            {!isRP && (
              <button type="button" onClick={() => setConfirmSkip(true)}
                className="mt-2 w-full rounded-2xl bg-amber-400 px-6 py-3.5 font-extrabold text-[#3a2a00]">
                ⏭ Passer ce niveau
              </button>
            )}
            <button type="button" onClick={onExit} className="mt-2 w-full rounded-2xl bg-white/10 px-6 py-3 font-bold">Carte des niveaux</button>
          </div>
        </div>
      )}
      {confirmSkip && !isRP && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Confirmer le skip du niveau">
          <div className="animate-pop w-full max-w-sm rounded-3xl bg-[#141b3d] p-6 text-center shadow-2xl ring-1 ring-amber-400/60">
            <p className="text-4xl" aria-hidden>⏭</p>
            <h3 className="mt-2 text-xl font-extrabold">Passer « {level.name} » ?</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#b9c2e8]">
              Ce niveau sera marqué « Passé » avec 0 étoile et le niveau {levelId + 1}
              {levelId + 1 === 21 ? " (RP libre avec Caine)" : ` « ${LEVELS[levelId]?.name} »`} se débloquera tout de suite.
              Tu pourras revenir terminer celui-ci plus tard pour gagner ses étoiles.
            </p>
            {skipError && <p className="mt-2 text-sm font-bold text-red-300" role="alert">{skipError}</p>}
            <button type="button" disabled={skipMutation.isPending} onClick={() => skipMutation.mutate()}
              className="mt-5 w-full rounded-2xl bg-amber-400 px-6 py-3.5 text-lg font-extrabold text-[#3a2a00] disabled:opacity-50">
              {skipMutation.isPending ? "Skip en cours…" : `Oui, passer au niveau ${levelId + 1}`}
            </button>
            <button type="button" onClick={() => { setConfirmSkip(false); setSkipError(""); }}
              className="mt-2 w-full rounded-2xl bg-white/10 px-6 py-3 font-bold">
              Annuler, je continue ce niveau
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Bouton à maintenir (SAUT, COURSE) : pointerId propre, capture du pointeur,
 *  fonctionne en multi-touch avec le joystick et la caméra. */
function HoldButton({ label, ariaLabel, className, activeClassName, onHold }: {
  label: string;
  ariaLabel: string;
  className: string;
  activeClassName: string;
  onHold: (held: boolean) => void;
}) {
  const [held, setHeld] = useState(false);
  const pid = useRef<number | null>(null);
  const set = (v: boolean) => { setHeld(v); onHold(v); };
  return (
    <button type="button" aria-label={ariaLabel} aria-pressed={held}
      className={`flex touch-none select-none items-center justify-center rounded-full font-extrabold shadow-lg backdrop-blur transition-transform ${className} ${held ? activeClassName : ""}`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        pid.current = e.pointerId;
        try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
        set(true);
      }}
      onPointerUp={(e) => { if (pid.current === e.pointerId) { pid.current = null; set(false); } }}
      onPointerCancel={(e) => { if (pid.current === e.pointerId) { pid.current = null; set(false); } }}
      onLostPointerCapture={() => { if (pid.current !== null) { pid.current = null; set(false); } }}>
      {label}
    </button>
  );
}

/** Joystick flottant analogique : la base apparaît là où le pouce touche dans
 *  la moitié gauche basse de l'écran, suit légèrement le pouce au-delà du
 *  rayon, et l'amplitude donne la vitesse (anneau extérieur = sprint). */
function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const active = useRef<number | null>(null);
  const center = useRef<{ x: number; y: number } | null>(null);
  const wasSprint = useRef(false);
  const [view, setView] = useState<{ cx: number; cy: number; kx: number; ky: number; on: boolean; sprint: boolean }>(
    { cx: 92, cy: 0, kx: 0, ky: 0, on: false, sprint: false },
  );
  const R = 54; // rayon de course du manche (px)

  const update = (clientX: number, clientY: number) => {
    const el = zoneRef.current; if (!el || !center.current) return;
    const r = el.getBoundingClientRect();
    let dx = clientX - r.left - center.current.x;
    let dy = clientY - r.top - center.current.y;
    const d = Math.hypot(dx, dy);
    // la base glisse derrière le pouce si on pousse loin : jamais bloqué au bord
    if (d > R + 30) {
      const shift = d - (R + 30);
      center.current.x += (dx / d) * shift;
      center.current.y += (dy / d) * shift;
      dx = clientX - r.left - center.current.x;
      dy = clientY - r.top - center.current.y;
    }
    const d2 = Math.hypot(dx, dy);
    const cl = Math.min(d2, R);
    const kx = d2 > 0.001 ? (dx / d2) * cl : 0;
    const ky = d2 > 0.001 ? (dy / d2) * cl : 0;
    const mag = cl / R;
    const sprint = mag >= 0.96;
    if (sprint && !wasSprint.current) { try { navigator.vibrate?.(12); } catch { /* ignore */ } }
    wasSprint.current = sprint;
    setView({ cx: center.current.x, cy: center.current.y, kx, ky, on: true, sprint });
    onMove(kx / R, ky / R);
  };
  const reset = () => {
    active.current = null;
    center.current = null;
    wasSprint.current = false;
    setView((v) => ({ ...v, kx: 0, ky: 0, on: false, sprint: false }));
    onMove(0, 0);
  };

  return (
    <div ref={zoneRef} role="button" aria-label="Joystick de déplacement (touche et pousse : petit = marche, à fond = sprint)"
      className="absolute bottom-0 left-0 h-[58%] w-[48%] touch-none select-none"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (active.current !== null) return;
        const el = zoneRef.current; if (!el) return;
        const r = el.getBoundingClientRect();
        active.current = e.pointerId;
        try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        center.current = {
          x: Math.min(Math.max(e.clientX - r.left, 72), r.width - 40),
          y: Math.min(Math.max(e.clientY - r.top, 72), r.height - 72),
        };
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => { if (active.current === e.pointerId) update(e.clientX, e.clientY); }}
      onPointerUp={(e) => { if (active.current === e.pointerId) reset(); }}
      onPointerCancel={(e) => { if (active.current === e.pointerId) reset(); }}>
      {/* base au repos : repère discret en bas à gauche */}
      {!view.on && (
        <div className="absolute bottom-safe-offset-6 left-5 flex h-[120px] w-[120px] items-center justify-center rounded-full bg-white/10 ring-2 ring-white/25 backdrop-blur" aria-hidden>
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/70 text-lg font-extrabold text-[#141b3d] shadow">✥</div>
        </div>
      )}
      {view.on && (
        <div className={`absolute flex h-[132px] w-[132px] items-center justify-center rounded-full backdrop-blur transition-colors ${view.sprint ? "bg-amber-400/25 ring-4 ring-amber-300" : "bg-white/12 ring-2 ring-white/35"}`}
          style={{ left: view.cx - 66, top: view.cy - 66 }} aria-hidden>
          <div className={`absolute inset-[7px] rounded-full border-2 border-dashed ${view.sprint ? "border-amber-200/90" : "border-white/25"}`} />
          {view.sprint && (
            <span className="absolute -top-6 left-1/2 -translate-x-1/2 rounded-full bg-amber-400 px-2.5 py-0.5 text-[11px] font-extrabold text-[#3a2a00]">SPRINT</span>
          )}
          <div className={`flex h-14 w-14 items-center justify-center rounded-full text-lg font-extrabold shadow ${view.sprint ? "bg-amber-300 text-[#3a2a00]" : "bg-white/90 text-[#141b3d]"}`}
            style={{ transform: `translate(${view.kx}px, ${view.ky}px)` }}>
            ✥
          </div>
        </div>
      )}
    </div>
  );
}
