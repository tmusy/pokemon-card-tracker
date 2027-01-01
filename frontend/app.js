const { useState, useEffect, useCallback, useRef } = window.React;
const html = window.html;

const API_BASE = "";

const LANG_META = {
  ja: { label: "Japanese", flag: "🇯🇵", short: "JP" },
  en: { label: "English", flag: "🇬🇧", short: "EN" },
  de: { label: "German", flag: "🇩🇪", short: "DE" },
};

async function apiFetch(path, options = {}) {
  const resp = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: resp.statusText }));
    throw new Error(err.detail || "Request failed");
  }
  return resp.json();
}

function LanguageBadge({ lang }) {
  const m = LANG_META[lang] || { flag: "🏳️", short: lang?.toUpperCase() };
  return html`
    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
      <span>${m.flag}</span>
      <span>${m.short}</span>
    </span>
  `;
}

function CardImagePlaceholder({ card, large = false }) {
  return html`
    <div class=${`w-full aspect-[5/7] rounded-lg bg-gradient-to-br from-slate-100 via-slate-50 to-slate-200 border border-slate-200 flex flex-col items-center justify-between text-center ${large ? "p-6 max-h-96 max-w-[260px]" : "p-2.5"}`}>
      <div class="w-full flex items-center justify-between text-[10px] font-mono font-bold text-slate-400">
        <span>${card.set_code || card.set_id || ""}</span>
        <span>#${card.local_id}</span>
      </div>

      <div class="flex flex-col items-center gap-2 my-auto">
        ${card.fallback_image_url
          ? html`<img src=${card.fallback_image_url} alt=${card.name} loading="lazy" class=${`object-contain drop-shadow ${large ? "w-44 h-44" : "w-24 h-24"}`} />`
          : html`
            <div class=${`rounded-full border-2 border-slate-300 bg-white flex items-center justify-center shadow-inner ${large ? "w-14 h-14" : "w-9 h-9"}`}>
              <div class=${`rounded-full border-2 border-slate-300 bg-slate-100 ${large ? "w-5 h-5" : "w-3.5 h-3.5"}`}></div>
            </div>
          `}
        <p class=${`font-bold text-slate-700 leading-tight line-clamp-2 ${large ? "text-base" : "text-xs"}`}>
          ${card.name}
        </p>
      </div>

      <div class=${`w-full rounded bg-amber-50 border border-amber-200/80 text-amber-800 font-medium ${large ? "px-3 py-1.5 text-xs" : "px-1.5 py-1 text-[10px] leading-tight"}`}>
        ${card.fallback_image_url ? "TCG scan missing • PokéAPI art" : "No picture in TCGdex yet"}
      </div>
    </div>
  `;
}

const ENERGY_COLORS = {
  G: "bg-emerald-500 text-white",
  R: "bg-rose-500 text-white",
  W: "bg-sky-500 text-white",
  L: "bg-amber-400 text-slate-900",
  P: "bg-purple-500 text-white",
  F: "bg-orange-600 text-white",
  D: "bg-slate-800 text-white",
  M: "bg-slate-400 text-slate-900",
  C: "bg-slate-200 text-slate-700",
  N: "bg-amber-600 text-white",
  Y: "bg-pink-400 text-white",
};

function getPriceSourceUrl(detail) {
  const code = detail.set_code || (detail.set_id ? detail.set_id.split(":").pop() : "");
  const num = String(detail.local_id || "").replace(/^0+/, "") || detail.local_id;
  const query = encodeURIComponent(`${detail.english_name || detail.name} ${code}`.trim());
  const src = detail.price_source || "";
  if (src.includes("LimitlessTCG")) {
    return detail.language === "ja"
      ? `https://limitlesstcg.com/cards/jp/${code}/${num}`
      : `https://limitlesstcg.com/cards/${code}/${num}`;
  }
  if (src.includes("Cardmarket")) {
    return `https://www.cardmarket.com/en/Pokemon/Products/Singles?searchString=${query}`;
  }
  if (src.includes("TCGplayer")) {
    return `https://www.tcgplayer.com/search/pokemon/product?q=${query}`;
  }
  return null;
}

const TYPE_TAG_COLORS = {
  Grass: "bg-emerald-100 text-emerald-800",
  Fire: "bg-orange-100 text-orange-800",
  Water: "bg-sky-100 text-sky-800",
  Lightning: "bg-yellow-100 text-yellow-900",
  Electric: "bg-yellow-100 text-yellow-900",
  Psychic: "bg-purple-100 text-purple-800",
  Fighting: "bg-red-100 text-red-800",
  Darkness: "bg-slate-800 text-white",
  Metal: "bg-zinc-200 text-zinc-800",
  Steel: "bg-zinc-200 text-zinc-800",
  Fairy: "bg-pink-100 text-pink-800",
  Dragon: "bg-indigo-100 text-indigo-800",
  Colorless: "bg-slate-100 text-slate-700",
};

function CardDetailPage({ card, cards = [], onSelectCard, onBack, backLabel, onOpenSet, onAdd, onUpdateQty }) {
  const [detail, setDetail] = useState(card);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [imageZoomed, setImageZoomed] = useState(false);

  useEffect(() => {
    let active = true;
    setDetail(card);
    setLoadingDetail(true);
    apiFetch(`/api/cards/${encodeURIComponent(card.id)}`)
      .then((d) => {
        if (active) setDetail(d);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => { active = false; };
  }, [card.id]);

  const currentIndex = cards.findIndex((c) => c.id === card.id);
  const prevCard = currentIndex > 0 ? cards[currentIndex - 1] : null;
  const nextCard = currentIndex >= 0 && currentIndex < cards.length - 1 ? cards[currentIndex + 1] : null;

  useEffect(() => {
    if (!onSelectCard) return;
    const onKeyDown = (e) => {
      if (e.key === "ArrowLeft" && prevCard) onSelectCard(prevCard);
      if (e.key === "ArrowRight" && nextCard) onSelectCard(nextCard);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [prevCard, nextCard, onSelectCard]);

  useEffect(() => {
    if (!imageZoomed) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setImageZoomed(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [imageZoomed]);

  const showEnglish = detail.english_name && detail.english_name.toLowerCase() !== detail.name.toLowerCase();
  const primaryTitle = showEnglish ? detail.english_name : detail.name;
  const openSet = onOpenSet ? () => onOpenSet(card.set_id) : onBack;

  return html`
    <div class="max-w-5xl mx-auto space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2 text-sm">
          <button
            onClick=${onBack}
            class="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700 shadow-sm"
          >
            ← ${backLabel || detail.set_code || card.set_code || detail.set_id || "Set"}
          </button>
          <span class="hidden sm:inline text-slate-400">›</span>
          ${onOpenSet
            ? html`<button onClick=${openSet} class="hidden sm:inline text-slate-500 hover:underline truncate max-w-[240px]">${detail.set_name || detail.set_id}</button>`
            : html`<span class="hidden sm:inline text-slate-500 truncate max-w-[240px]">${detail.set_name || detail.set_id}</span>`}
          <span class="hidden sm:inline text-slate-400">›</span>
          <span class="hidden sm:inline font-semibold text-slate-800">${primaryTitle} #${detail.local_id}</span>
        </div>

        <div class="flex items-center gap-2">
          ${loadingDetail && html`<span class="text-xs text-slate-400 mr-2">Loading...</span>`}
          ${cards.length > 1 && onSelectCard && html`
            <button
              onClick=${() => prevCard && onSelectCard(prevCard)}
              disabled=${!prevCard}
              class="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-semibold text-slate-700 shadow-sm"
            >
              ← ${prevCard ? `#${prevCard.local_id}` : "Prev"}
            </button>
            <button
              onClick=${() => nextCard && onSelectCard(nextCard)}
              disabled=${!nextCard}
              class="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-semibold text-slate-700 shadow-sm"
            >
              ${nextCard ? `#${nextCard.local_id}` : "Next"} →
            </button>
          `}
        </div>
      </div>

      <div class="grid md:grid-cols-[360px_1fr] gap-8 items-start">
        <div class="md:sticky md:top-24 space-y-4">
          <div class="flex items-center justify-center relative">
          ${detail.image_url
            ? html`<button type="button" onClick=${() => setImageZoomed(true)} aria-label="Zoom card image" class="cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-xl"><img src=${detail.image_url} alt=${detail.name} class="w-full max-w-[300px] rounded-xl object-contain" /></button>`
            : html`<${CardImagePlaceholder} card=${detail} large=${true} />`}
          </div>
          ${detail.illustrator && html`<p class="text-center text-sm text-slate-500">Illustrated by <span class="font-semibold text-slate-700">${detail.illustrator}</span></p>`}
          <div class="p-0">
            ${detail.owned_quantity > 0
              ? html`
                <div class="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5">
                  <span class="text-sm font-semibold text-emerald-800">In Collection: ×${detail.owned_quantity}</span>
                  <div class="flex items-center gap-2">
                    <button onClick=${() => onUpdateQty(detail.collection_item_id, detail.owned_quantity - 1).then(() => setDetail({ ...detail, owned_quantity: detail.owned_quantity - 1 }))} class="w-8 h-8 rounded-lg bg-white border border-emerald-300 font-bold text-emerald-700 hover:bg-emerald-100">-</button>
                    <button onClick=${() => onAdd(detail.id, 1).then((res) => setDetail({ ...detail, owned_quantity: res.quantity, collection_item_id: res.id }))} class="w-8 h-8 rounded-lg bg-emerald-600 font-bold text-white hover:bg-emerald-700">+</button>
                  </div>
                </div>
                <label class="mt-2 flex items-center justify-between gap-3 text-xs text-slate-500">Stored in
                  <select value=${detail.storage || "box"} onClick=${(event) => event.stopPropagation()} onChange=${(event) => onUpdateQty(detail.collection_item_id, detail.owned_quantity, event.target.value).then(() => setDetail({ ...detail, storage: event.target.value }))} class="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-semibold text-slate-700">
                    <option value="binder">Favorites binder</option><option value="box">Box</option>
                  </select>
                </label>
              `
              : html`<button onClick=${() => onAdd(detail.id, 1).then((res) => setDetail({ ...detail, owned_quantity: res.quantity, collection_item_id: res.id, storage: res.storage }))} class="w-full py-2.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-sm">+ Add to Collection</button>`}
          </div>
          ${(detail.price_eur != null || detail.price_eur_holo != null || detail.price_usd != null) && html`
            <div class="text-right px-1">
              <div class="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Market Price</div>
              <div class="font-extrabold text-amber-900">${detail.price_eur != null ? `€${detail.price_eur.toFixed(2)}` : detail.price_eur_holo != null ? `€${detail.price_eur_holo.toFixed(2)}` : `$${detail.price_usd.toFixed(2)}`}</div>
              ${detail.price_eur_low != null && html`<span class="text-xs text-slate-500">Low €${detail.price_eur_low.toFixed(2)} · </span>`}
              ${detail.price_usd != null && detail.price_eur != null && html`<span class="text-xs text-slate-500">$${detail.price_usd.toFixed(2)} · </span>`}
              ${detail.price_source && html`<a href=${getPriceSourceUrl(detail) || "#"} target="_blank" rel="noopener noreferrer" class="text-xs font-semibold text-blue-600 hover:underline">${detail.price_source} ↗</a>`}
            </div>
          `}
        </div>

        <div class="space-y-6">
          <div>
            <div class="flex flex-wrap items-center gap-2 mb-3">
              <span class="px-2.5 py-0.5 rounded-md bg-slate-900 text-white text-xs font-mono font-bold">
                ${detail.set_code || detail.set_id}
              </span>
              <span class="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-mono font-bold">
                #${detail.local_id}
              </span>
              ${detail.rarity && html`
                <span class="px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-xs font-semibold">
                  ${detail.rarity}
                </span>
              `}
              <${LanguageBadge} lang=${detail.language} />
            </div>

            <h2 class="flex flex-wrap items-baseline gap-x-2 text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
              <span>${primaryTitle}</span>
              ${showEnglish && html`<span class="text-base sm:text-lg font-semibold text-slate-500">(${detail.name})</span>`}
            </h2>
            <p class="text-sm text-slate-500 mt-2">
              From <button onClick=${openSet} class="font-semibold text-blue-600 hover:underline">${detail.set_name || detail.set_id} (${detail.set_code || detail.set_id})</button>
            </p>
          </div>

          ${(detail.types?.length > 0 || detail.hp != null) && html`
            <div class="flex flex-wrap items-center justify-between gap-3">
              ${detail.types?.length > 0 && html`
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs font-bold text-slate-500 uppercase tracking-wider">Type</span>
                  ${detail.types.map((type) => html`<span key=${type} class=${`px-3 py-1 rounded-full text-xs font-bold ${TYPE_TAG_COLORS[type] || "bg-slate-100 text-slate-700"}`}>${type}</span>`)}
                </div>
              `}
              ${detail.hp != null && html`<div class="text-xl sm:text-2xl font-extrabold text-slate-900">HP ${detail.hp}</div>`}
            </div>
          `}

          ${detail.abilities_en?.length > 0 && html`
            <div class="overflow-hidden">
              <div class="py-3 border-b border-slate-200"><h3 class="text-xs font-bold text-slate-500 uppercase tracking-wider">Abilities (English)</h3></div>
              <div class="divide-y divide-slate-100">
                ${detail.abilities_en.map((ability, idx) => html`<div key=${idx} class="p-5"><div class="text-xs font-bold uppercase tracking-wide text-purple-700">${ability.type || "Ability"}</div><div class="font-bold text-slate-900 mt-1">${ability.name}</div>${ability.effect && html`<p class="text-sm text-slate-600 mt-2 leading-relaxed">${ability.effect}</p>`}</div>`)}
              </div>
            </div>
          `}

          ${detail.attacks_en?.length > 0 && html`
            <div class="overflow-hidden">
              <div class="py-3 border-b border-slate-200">
                <h3 class="text-xs font-bold text-slate-500 uppercase tracking-wider">Attacks (English)</h3>
              </div>
              <div class="divide-y divide-slate-100">
                ${detail.attacks_en.map((atk, idx) => html`
                  <div key=${idx} class="p-5">
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2.5 flex-wrap">
                        ${atk.cost && html`
                          <span class="inline-flex items-center gap-1">
                            ${atk.cost.split("").map((sym, sIdx) => html`
                              <span
                                key=${sIdx}
                                class=${`w-5 h-5 rounded-full text-[10px] font-black inline-flex items-center justify-center ${ENERGY_COLORS[sym] || "bg-slate-200 text-slate-700"}`}
                              >${sym}</span>
                            `)}
                          </span>
                        `}
                        <span class="font-bold text-slate-900 text-base">${atk.name}</span>
                      </div>
                      ${atk.damage && html`<span class="font-extrabold text-slate-900 text-lg">${atk.damage}</span>`}
                    </div>
                    ${atk.effect && html`
                      <p class="text-sm text-slate-600 mt-2 leading-relaxed">${atk.effect}</p>
                    `}
                  </div>
                `)}
              </div>
            </div>
          `}

          <div class="overflow-hidden">
            <div class="py-3 border-b border-slate-200">
              <h3 class="text-xs font-bold text-slate-500 uppercase tracking-wider">Details</h3>
            </div>
            <dl class="divide-y divide-slate-100 text-sm">
              <div class="px-5 py-3 flex justify-between gap-4"><dt class="text-slate-500">Weakness</dt><dd class="font-semibold text-slate-900">${detail.weaknesses?.length ? detail.weaknesses.map((item) => `${item.type || ""}${item.value ? ` ${item.value}` : ""}`).join(", ") : "—"}</dd></div>
              <div class="px-5 py-3 flex justify-between gap-4"><dt class="text-slate-500">Resistance</dt><dd class="font-semibold text-slate-900">${detail.resistances?.length ? detail.resistances.map((item) => `${item.type || ""}${item.value ? ` ${item.value}` : ""}`).join(", ") : "—"}</dd></div>
              <div class="px-5 py-3 flex justify-between gap-4"><dt class="text-slate-500">Retreat</dt><dd class="font-semibold text-slate-900">${detail.retreat_cost != null ? detail.retreat_cost : "—"}</dd></div>
            </dl>
          </div>
        </div>
      </div>
      ${imageZoomed && detail.image_url && html`
        <div role="dialog" aria-modal="true" aria-label="Zoomed card image" onClick=${(event) => event.target === event.currentTarget && setImageZoomed(false)} class="fixed inset-0 z-50 bg-black/85 p-4 sm:p-8 flex items-center justify-center cursor-zoom-out">
          <button type="button" onClick=${() => setImageZoomed(false)} aria-label="Close zoomed card image" class="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white text-3xl leading-none">×</button>
          <img src=${detail.image_url} alt=${detail.name} onClick=${(event) => event.stopPropagation()} class="w-[min(92vw,700px)] h-auto max-h-[94vh] object-contain rounded-lg shadow-2xl cursor-default" />
        </div>
      `}
    </div>
  `;
}

function getSetVendorLinks(s) {
  const code = s.code || s.tcgdex_id || "";
  const enQuery = encodeURIComponent(`Pokemon ${s.english_name || s.name} ${code}`.trim());
  const jpQuery = encodeURIComponent(`ポケモンカード ${s.name}`.trim());
  const jpEnQuery = encodeURIComponent(`${s.english_name || s.name} ${code}`.trim());
  return [
    {
      region: "🇨🇭",
      name: "Cardmarket",
      url: `https://www.cardmarket.com/en/Pokemon/Products/Sealed-Products?searchString=${enQuery}`,
    },
    {
      region: "🇨🇭",
      name: "Galaxus",
      url: `https://www.galaxus.ch/en/search?q=${enQuery}`,
    },
    {
      region: "🇨🇭",
      name: "Ricardo",
      url: `https://www.ricardo.ch/de/s/${enQuery}`,
    },
    {
      region: "🇨🇭",
      name: "JapHunter",
      url: `https://japhunter.ch/search?q=${jpEnQuery}`,
    },
    {
      region: "🇩🇪",
      name: "Amazon DE",
      url: `https://www.amazon.de/s?k=${enQuery}`,
    },
    {
      region: "🇯🇵",
      name: "Pokémon Center JP",
      url: `https://www.pokemoncenter-online.com/?main_page=product_list&keyword=${jpQuery}`,
    },
    {
      region: "🇯🇵",
      name: "Amazon JP",
      url: `https://www.amazon.co.jp/s?k=${jpQuery}`,
    },
    {
      region: "🇯🇵",
      name: "Rakuten JP",
      url: `https://search.rakuten.co.jp/search/mall/${jpQuery}/`,
    },
    {
      region: "🇯🇵",
      name: "Mercari JP",
      url: `https://jp.mercari.com/search?keyword=${jpQuery}`,
    },
    {
      region: "🇯🇵",
      name: "TCG Republic",
      url: `https://tcgrepublic.com/product/text_search.html?q=${jpEnQuery}`,
    },
    {
      region: "🇯🇵",
      name: "PokeNinJapan",
      url: `https://www.pokeninjapan.store/search?q=${jpEnQuery}`,
    },
  ];
}

function getSetTheme(s) {
  const code = (s.code || s.tcgdex_id || "").toUpperCase();
  const series = (s.series || "").toLowerCase();
  if (series.includes("mega") || /^M\d|^M[A-Z]/.test(code)) {
    return { gradient: "from-emerald-600 via-teal-600 to-cyan-700", era: "MEGA", bannerImg: "/assets/eras/mega.jpg" };
  }
  if (series.includes("スカーレット") || series.includes("scarlet") || code.startsWith("SV")) {
    return { gradient: "from-rose-600 via-fuchsia-600 to-indigo-700", era: "Scarlet & Violet", bannerImg: "/assets/eras/sv.jpg" };
  }
  if (series.includes("剣と盾") || series.includes("sword") || /^S\d/.test(code)) {
    return { gradient: "from-sky-500 via-blue-600 to-indigo-700", era: "Sword & Shield", bannerImg: "/assets/eras/swsh.jpg" };
  }
  if (series.includes("サン") || series.includes("sun") || code.startsWith("SM")) {
    return { gradient: "from-amber-500 via-orange-500 to-rose-600", era: "Sun & Moon", bannerImg: "/assets/eras/sm.jpg" };
  }
  if (series.includes("xy") || code.startsWith("XY")) {
    return { gradient: "from-blue-600 via-indigo-600 to-violet-700", era: "XY", bannerImg: "/assets/eras/xy.jpg" };
  }
  if (series.includes("bw") || code.startsWith("BW")) {
    return { gradient: "from-slate-700 via-zinc-700 to-slate-900", era: "Black & White", bannerImg: "/assets/eras/bw.jpg" };
  }
  return { gradient: "from-slate-600 via-slate-700 to-slate-800", era: s.series || "Expansion", bannerImg: "/assets/eras/sv.jpg" };
}

const SETS_PREFS_KEY = "pokebinder_sets_prefs";

function loadSetsPrefs() {
  try {
    return JSON.parse(localStorage.getItem(SETS_PREFS_KEY) || "{}");
  } catch {
    return {};
  }
}

function SetsOverview({ onOpenBinder, onRefreshStats }) {
  const initial = useRef(loadSetsPrefs()).current;
  const [sets, setSets] = useState([]);
  const [language, setLanguage] = useState(initial.language || "all");
  const [ownedOnly, setOwnedOnly] = useState(Boolean(initial.ownedOnly));
  const [filterText, setFilterText] = useState(initial.filterText || "");
  const [sortBy, setSortBy] = useState(initial.sortBy || "owned_count");
  const [sortDir, setSortDir] = useState(initial.sortDir || "desc");
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(
        SETS_PREFS_KEY,
        JSON.stringify({ language, ownedOnly, filterText, sortBy, sortDir })
      );
    } catch {}
  }, [language, ownedOnly, filterText, sortBy, sortDir]);

  const loadSets = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiFetch(`/api/sets?language=${language}&owned_only=${ownedOnly}`);
      setSets(data);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [language, ownedOnly]);

  useEffect(() => {
    loadSets(false);
  }, [loadSets]);

  useEffect(() => {
    const onRefresh = () => loadSets(true);
    window.addEventListener("refresh-stats", onRefresh);
    return () => window.removeEventListener("refresh-stats", onRefresh);
  }, [loadSets]);

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      await apiFetch("/api/sets/sync?language=all", { method: "POST" });
      await loadSets();
      onRefreshStats();
    } finally {
      setSyncing(false);
    }
  };

  const filtered = sets
    .filter((s) => {
      if (!filterText.trim()) return true;
      const q = filterText.toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        (s.english_name || "").toLowerCase().includes(q) ||
        (s.code || "").toLowerCase().includes(q) ||
        s.tcgdex_id.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const dir = sortDir === "asc" ? 1 : -1;
      if (sortBy === "name") {
        const nameA = (a.english_name || a.name || "").toLowerCase();
        const nameB = (b.english_name || b.name || "").toLowerCase();
        return nameA.localeCompare(nameB) * dir;
      }
      if (sortBy === "release_date") {
        const dateA = a.release_date || "";
        const dateB = b.release_date || "";
        if (!dateA && !dateB) return 0;
        if (!dateA) return 1;
        if (!dateB) return -1;
        return dateA.localeCompare(dateB) * dir;
      }
      if (sortBy === "completion") {
        return (a.completion_pct - b.completion_pct) * dir || (a.owned_unique_count - b.owned_unique_count) * dir;
      }
      // Default: owned_count (total cards owned, tie-break by unique owned)
      return (a.owned_total_count - b.owned_total_count) * dir || (a.owned_unique_count - b.owned_unique_count) * dir;
    });

  return html`
    <div class="space-y-6">
      <div class="bg-white rounded-2xl p-4 shadow-sm border border-slate-200/70 flex flex-wrap items-center justify-between gap-4">
        <select
          aria-label="Filter sets by language"
          value=${language}
          onChange=${(e) => setLanguage(e.target.value)}
          class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="all">All Languages</option>
          ${Object.entries(LANG_META).map(([code, { flag, label }]) => html`
            <option key=${code} value=${code}>${flag} ${label}</option>
          `)}
        </select>

        <div class="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value=${filterText}
            onInput=${(e) => setFilterText(e.target.value)}
            placeholder="Filter sets (e.g. SV2a, 151, Shiny)..."
            class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm w-52 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <div class="inline-flex items-center gap-1">
            <select
              value=${sortBy}
              onChange=${(e) => {
                const next = e.target.value;
                setSortBy(next);
                setSortDir(next === "name" ? "asc" : "desc");
              }}
              class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="owned_count">Sort: Cards Owned</option>
              <option value="completion">Sort: Completion %</option>
              <option value="release_date">Sort: Release Date</option>
              <option value="name">Sort: Set Name</option>
            </select>
            <button
              onClick=${() => setSortDir(sortDir === "asc" ? "desc" : "asc")}
              title=${sortDir === "asc" ? "Ascending" : "Descending"}
              class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-bold text-slate-700"
            >
              ${sortDir === "asc" ? "↑" : "↓"}
            </button>
          </div>
          <label class="inline-flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked=${ownedOnly}
              onChange=${(e) => setOwnedOnly(e.target.checked)}
              class="rounded text-blue-600"
            />
            My Sets Only
          </label>
          <button
            onClick=${handleSyncAll}
            disabled=${syncing}
            class="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-medium"
          >
            ${syncing ? "Syncing..." : "Sync Sets from TCGdex"}
          </button>
        </div>
      </div>

      ${loading
        ? html`<div class="text-center py-16 text-slate-400">Loading sets...</div>`
        : filtered.length === 0
          ? html`
            <div class="bg-white rounded-2xl p-12 text-center border border-dashed border-slate-300">
              <p class="text-lg font-semibold text-slate-700">No sets found yet</p>
              <p class="text-sm text-slate-500 mt-1">Click <strong>Sync Sets from TCGdex</strong> above to pull Japanese, English, and German expansions.</p>
            </div>
          `
          : html`
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              ${filtered.map((s) => {
                const theme = getSetTheme(s);
                const previews = s.preview_images || [];
                const fanAngles = ["-rotate-6 -translate-x-1", "rotate-2 z-10", "rotate-12 translate-x-1"];
                return html`
                  <div
                    key=${s.id}
                    onClick=${() => onOpenBinder(s.id)}
                    class="card-tile cursor-pointer bg-white rounded-2xl overflow-hidden border border-slate-200/80 shadow-sm flex flex-col justify-between group"
                  >
                    <div class=${`relative h-32 bg-gradient-to-br ${theme.gradient} p-4 flex items-center justify-between overflow-hidden`}>
                      ${theme.bannerImg && html`
                        <img src=${theme.bannerImg} alt="" loading="lazy" class="absolute inset-0 w-full h-full object-cover opacity-85 group-hover:scale-105 transition duration-300" />
                      `}
                      <div class="absolute inset-0 bg-gradient-to-r from-slate-950/60 via-slate-950/30 to-slate-950/20 pointer-events-none"></div>
                      <div class="relative z-10 flex flex-col justify-between h-full">
                        <div class="flex items-center gap-1.5">
                          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-white/20 text-white backdrop-blur-sm">
                            ${(LANG_META[s.language] || {}).flag || ""} ${(LANG_META[s.language] || {}).short || s.language}
                          </span>
                          <span class="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-black/25 text-white">
                            ${s.code || s.tcgdex_id.toUpperCase()}
                          </span>
                        </div>
                        <div class="flex items-center gap-2.5">
                          ${s.symbol_url && html`
                            <div class="w-9 h-9 rounded-xl bg-white/95 p-1.5 shadow flex items-center justify-center shrink-0">
                              <img src=${s.symbol_url} alt="" class="w-full h-full object-contain" />
                            </div>
                          `}
                          ${s.logo_url && html`
                            <img src=${s.logo_url} alt=${s.name} class="h-9 max-w-[110px] object-contain drop-shadow" />
                          `}
                          ${!s.symbol_url && !s.logo_url && html`
                            <span class="text-xs font-semibold text-white/90 bg-white/15 px-2.5 py-1 rounded-lg">${theme.era}</span>
                          `}
                        </div>
                      </div>

                      <div class="relative z-10 flex items-center justify-end h-full pr-1">
                        ${previews.length > 0
                          ? html`
                            <div class="flex items-center -space-x-5">
                              ${previews.map((imgUrl, idx) => html`
                                <img
                                  key=${idx}
                                  src=${imgUrl}
                                  alt=""
                                  loading="lazy"
                                  class=${`w-12 h-[68px] object-cover rounded-md border-2 border-white shadow-lg transform transition group-hover:scale-105 ${fanAngles[idx] || ""}`}
                                />
                              `)}
                            </div>
                          `
                          : html`
                            <div class="w-12 h-12 rounded-full border-4 border-white/25 flex items-center justify-center">
                              <div class="w-4 h-4 rounded-full bg-white/25"></div>
                            </div>
                          `}
                      </div>
                    </div>

                    <div class="p-4 flex-1 flex flex-col justify-between">
                      <div>
                        <div class="flex items-start justify-between gap-2">
                          <h3 class="font-bold text-slate-900 leading-snug text-base">${s.name}</h3>
                          <span class="text-[10px] font-semibold uppercase tracking-wide text-slate-400 shrink-0 pt-0.5">${theme.era}</span>
                        </div>
                        ${s.english_name && s.english_name.toLowerCase() !== s.name.toLowerCase() && html`
                          <p class="text-xs font-medium text-slate-500 mt-0.5">${s.english_name}</p>
                        `}
                        ${s.release_date && html`<p class="text-[11px] text-slate-400 mt-0.5">${s.release_date}</p>`}
                      </div>

                      <div class="mt-4">
                        <div class="flex items-center justify-between text-xs font-semibold mb-1.5">
                          <span class="text-slate-600">
                            ${s.owned_unique_count} / ${s.card_count_total || "?"} unique
                            ${s.owned_total_count > s.owned_unique_count ? ` (${s.owned_total_count} total)` : ""}
                          </span>
                          <span class=${s.completion_pct > 0 ? "text-emerald-600" : "text-slate-400"}>
                            ${s.completion_pct}%
                          </span>
                        </div>
                        <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            class="h-full bg-gradient-to-r from-blue-500 to-emerald-500 rounded-full transition-all"
                            style=${{ width: `${Math.min(100, s.completion_pct)}%` }}
                          ></div>
                        </div>
                      </div>
                    </div>
                  </div>
                `;
              })}
            </div>
          `}
    </div>
  `;
}

function SetBinder({ setId, onBack, onAdd, onUpdateQty }) {
  const [binder, setBinder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [quickMode, setQuickMode] = useState(true);
  const [selectedCard, setSelectedCard] = useState(null);
  const savedScrollY = useRef(0);

  const openCardDetail = (card) => {
    savedScrollY.current = window.scrollY;
    setSelectedCard(card);
    window.scrollTo(0, 0);
  };

  const closeCardDetail = () => {
    setSelectedCard(null);
    loadBinder(true);
    requestAnimationFrame(() => window.scrollTo(0, savedScrollY.current));
  };

  const loadBinder = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiFetch(`/api/sets/${encodeURIComponent(setId)}/binder`);
      setBinder(data);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [setId]);

  useEffect(() => {
    loadBinder(false);
  }, [loadBinder]);

  const handleQuickAdd = async (card, e) => {
    e.stopPropagation();
    await onAdd(card.id, 1);
    await loadBinder(true);
  };

  const handleQuickDec = async (card, e) => {
    e.stopPropagation();
    if (!card.collection_item_id) return;
    await onUpdateQty(card.collection_item_id, card.owned_quantity - 1);
    await loadBinder(true);
  };

  if (loading) return html`<div class="text-center py-20 text-slate-400">Opening binder & loading cards...</div>`;
  if (!binder) return null;

  const { set: s, cards } = binder;
  const setOwnedValueEur = cards.reduce((sum, c) => {
    const unit = c.price_eur ?? c.price_eur_holo;
    return unit != null && c.owned_quantity > 0 ? sum + unit * c.owned_quantity : sum;
  }, 0);
  const vendorLinks = getSetVendorLinks(s);

  return html`
    <div>
      ${selectedCard && html`
        <${CardDetailPage}
          card=${selectedCard}
          cards=${cards}
          onSelectCard=${setSelectedCard}
          onBack=${closeCardDetail}
          onAdd=${onAdd}
          onUpdateQty=${onUpdateQty}
        />
      `}

      <div class=${selectedCard ? "hidden" : "space-y-5"}>
      <div class="bg-white rounded-2xl p-5 shadow-sm border border-slate-200/80 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-4">
            <button onClick=${onBack} class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-semibold text-slate-700">
              ← Back to Sets
            </button>
            <div class="flex items-center gap-3">
              ${s.symbol_url && html`<img src=${s.symbol_url} alt="" class="w-8 h-8 object-contain" />`}
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <${LanguageBadge} lang=${s.language} />
                  <span class="text-xs font-mono font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700">${s.code || s.tcgdex_id}</span>
                  <h2 class="text-xl font-bold text-slate-900">${s.name}</h2>
                  ${s.english_name && s.english_name.toLowerCase() !== s.name.toLowerCase() && html`
                    <span class="text-sm font-medium text-slate-500">(${s.english_name})</span>
                  `}
                </div>
                <p class="text-sm text-slate-500 mt-0.5">
                  ${s.owned_unique_count} / ${s.card_count_total} unique cards (${s.completion_pct}%) • ${s.owned_total_count} total copies
                  ${setOwnedValueEur > 0 ? html` • <span class="font-semibold text-amber-700">~€${setOwnedValueEur.toFixed(2)}</span>` : ""}
                </p>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <button
              onClick=${() => setQuickMode(!quickMode)}
              class=${`px-3.5 py-1.5 rounded-xl text-sm font-semibold transition ${
                quickMode ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-700"
              }`}
            >
              ${quickMode ? "⚡ Quick-Tap Mode: ON" : "Quick-Tap Mode: OFF"}
            </button>
          </div>
        </div>

        <div class="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <span class="text-xs font-semibold text-slate-400 uppercase tracking-wide mr-1">Shop Set Products:</span>
          ${vendorLinks.map((v) => html`
            <a
              key=${v.name}
              href=${v.url}
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-xs font-medium text-slate-700 hover:text-blue-700 transition"
            >
              <span>${v.region}</span>
              <span>${v.name}</span>
              <span class="text-slate-400">↗</span>
            </a>
          `)}
        </div>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
        ${cards.map((card) => {
          const owned = card.owned_quantity > 0;
          return html`
            <div
              key=${card.id}
              onClick=${() => openCardDetail(card)}
              class=${`card-tile cursor-pointer bg-white rounded-xl p-2.5 border transition flex flex-col justify-between ${
                owned ? "border-emerald-300 ring-1 ring-emerald-200" : "border-slate-200 missing-card"
              }`}
            >
              <div class="relative">
                ${card.image_url
                  ? html`<img src=${card.image_url} alt=${card.name} loading="lazy" class="w-full rounded-lg aspect-[5/7] object-cover bg-slate-100" />`
                  : html`<${CardImagePlaceholder} card=${card} />`}
                <span class="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[11px] font-mono font-bold">
                  #${card.local_id}
                </span>
                ${owned && html`
                  <span class="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-bold shadow">
                    ×${card.owned_quantity}
                  </span>
                `}
              </div>

              <div class="mt-2">
                <div class="flex items-center justify-between gap-1">
                  <p class="text-xs font-semibold text-slate-800 truncate" title=${card.name}>${card.name}</p>
                  ${(card.price_eur != null || card.price_eur_holo != null)
                    ? html`<span class="text-[11px] font-bold text-amber-700 shrink-0">€${(card.price_eur ?? card.price_eur_holo).toFixed(2)}</span>`
                    : card.price_usd != null && html`<span class="text-[11px] font-bold text-amber-700 shrink-0">$${card.price_usd.toFixed(2)}</span>`}
                </div>
                ${quickMode && html`
                  <div class="mt-2 flex items-center gap-1.5">
                    ${owned && html`
                      <button
                        onClick=${(e) => handleQuickDec(card, e)}
                        class="flex-1 py-1 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-700 text-xs font-bold"
                      >-1</button>
                    `}
                    <button
                      onClick=${(e) => handleQuickAdd(card, e)}
                      class="flex-1 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                    >+1</button>
                  </div>
                `}
              </div>
            </div>
          `;
        })}
      </div>
      </div>
    </div>
  `;
}

function SearchAndAdd({ onOpenSet, onAdd, onUpdateQty }) {
  const [q, setQ] = useState("");
  const [language, setLanguage] = useState("ja");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selectedCard, setSelectedCard] = useState(null);
  const savedScrollY = useRef(0);

  const openCardDetail = (card) => {
    savedScrollY.current = window.scrollY;
    setSelectedCard(card);
    window.scrollTo(0, 0);
  };

  const closeCardDetail = () => {
    setSelectedCard(null);
    requestAnimationFrame(() => window.scrollTo(0, savedScrollY.current));
  };

  const runSearch = async (e) => {
    if (e) e.preventDefault();
    if (!q.trim()) return;
    setLoading(true);
    setSearched(true);
    try {
      const data = await apiFetch(`/api/cards/search?q=${encodeURIComponent(q.trim())}&language=${language}`);
      setResults(data);
    } finally {
      setLoading(false);
    }
  };

  const handleQuickAdd = async (card, e) => {
    e.stopPropagation();
    const res = await onAdd(card.id, 1);
    setResults((prev) =>
      prev.map((c) => (c.id === card.id ? { ...c, owned_quantity: res.quantity, collection_item_id: res.id } : c))
    );
  };

  return html`
    <div>
      ${selectedCard && html`
        <${CardDetailPage}
          card=${selectedCard}
          cards=${results}
          backLabel="Back to Search"
          onOpenSet=${onOpenSet}
          onSelectCard=${setSelectedCard}
          onBack=${closeCardDetail}
          onAdd=${onAdd}
          onUpdateQty=${onUpdateQty}
        />
      `}

      <div class=${selectedCard ? "hidden" : "space-y-6"}>
      <div class="bg-white rounded-2xl p-5 shadow-sm border border-slate-200/80 space-y-4">
        <form onSubmit=${runSearch} class="flex flex-wrap gap-3">
          <select
            value=${language}
            onChange=${(e) => setLanguage(e.target.value)}
            class="rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium bg-white"
          >
            <option value="ja">🇯🇵 Japanese</option>
            <option value="en">🇬🇧 English</option>
            <option value="de">🇩🇪 German</option>
          </select>

          <input
            type="text"
            value=${q}
            onInput=${(e) => setQ(e.target.value)}
            placeholder="Search by Set + Number (e.g. SV2a 025) or Name (Pikachu / Glumanda)..."
            class="flex-1 min-w-[240px] rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          <button
            type="submit"
            disabled=${loading}
            class="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm"
          >
            ${loading ? "Searching..." : "Search"}
          </button>
        </form>

        <p class="text-xs text-slate-500">
          💡 <strong>Beginner Tip:</strong> On Japanese cards, look at the bottom-left corner for the set code and number (like <code class="bg-slate-100 px-1 rounded">SV2a 025</code>). You can also type English or German names like <em>Pikachu</em> or <em>Glumanda</em> to find Japanese cards!
        </p>
      </div>

      ${loading
        ? html`<div class="text-center py-16 text-slate-400">Searching TCGdex...</div>`
        : searched && results.length === 0
          ? html`<div class="text-center py-16 text-slate-400">No matching cards found. Try another set code or Pokémon name.</div>`
          : html`
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              ${results.map((card) => html`
                <div
                  key=${card.id}
                  onClick=${() => openCardDetail(card)}
                  class="card-tile cursor-pointer bg-white rounded-xl p-2.5 border border-slate-200 flex flex-col justify-between"
                >
                  <div class="relative">
                    ${card.image_url
                      ? html`<img src=${card.image_url} alt=${card.name} loading="lazy" class="w-full rounded-lg aspect-[5/7] object-cover bg-slate-100" />`
                      : html`<${CardImagePlaceholder} card=${card} />`}
                    ${card.owned_quantity > 0 && html`
                      <span class="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-bold shadow">
                        ×${card.owned_quantity}
                      </span>
                    `}
                  </div>
                  <div class="mt-2">
                    <p class="text-xs font-bold text-slate-900 truncate">${card.name}</p>
                    <p class="text-[11px] text-slate-500 truncate">${card.set_code || card.set_id} • #${card.local_id}</p>
                    <button
                      onClick=${(e) => handleQuickAdd(card, e)}
                      class="mt-2 w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      +1 Add
                    </button>
                  </div>
                </div>
              `)}
            </div>
          `}
      </div>
    </div>
  `;
}

function MyCollection({ onAdd, onUpdateQty }) {
  const [items, setItems] = useState([]);
  const [language, setLanguage] = useState("all");
  const [storage, setStorage] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedCard, setSelectedCard] = useState(null);
  const savedScrollY = useRef(0);

  const openCardDetail = (card) => {
    savedScrollY.current = window.scrollY;
    setSelectedCard(card);
    window.scrollTo(0, 0);
  };

  const closeCardDetail = () => {
    setSelectedCard(null);
    load();
    requestAnimationFrame(() => window.scrollTo(0, savedScrollY.current));
  };

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (language !== "all") params.set("language", language);
    if (storage !== "all") params.set("storage", storage);
    if (search.trim()) params.set("search", search.trim());
    const data = await apiFetch(`/api/collection?${params.toString()}`);
    setItems(data);
  }, [language, storage, search]);

  const [sortBy, setSortBy] = useState("recent");
  const [syncingPrices, setSyncingPrices] = useState(false);

  const handleSyncPrices = async () => {
    setSyncingPrices(true);
    try {
      await apiFetch("/api/collection/sync-prices", { method: "POST" });
      await load();
      window.dispatchEvent(new Event("refresh-stats"));
    } finally {
      setSyncingPrices(false);
    }
  };

  const sortedItems = [...items].sort((a, b) => {
    if (sortBy === "value") {
      const valA = (a.card.price_eur ?? a.card.price_eur_holo ?? -1) * a.quantity;
      const valB = (b.card.price_eur ?? b.card.price_eur_holo ?? -1) * b.quantity;
      return valB - valA;
    }
    return 0;
  });

  useEffect(() => {
    load();
  }, [load]);

  return html`
    <div>
      ${selectedCard && html`
        <${CardDetailPage}
          card=${selectedCard}
          cards=${sortedItems.map((i) => i.card)}
          onSelectCard=${setSelectedCard}
          onBack=${closeCardDetail}
          onAdd=${onAdd}
          onUpdateQty=${onUpdateQty}
        />
      `}

      <div class=${selectedCard ? "hidden" : "space-y-6"}>
      <div class="bg-white rounded-2xl p-4 shadow-sm border border-slate-200/80 flex flex-wrap items-center gap-3">
        <select value=${language} onChange=${(e) => setLanguage(e.target.value)} class="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white">
          <option value="all">All Languages</option>
          <option value="ja">🇯🇵 Japanese</option>
          <option value="en">🇬🇧 English</option>
          <option value="de">🇩🇪 German</option>
        </select>

        <select value=${storage} onChange=${(e) => setStorage(e.target.value)} class="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white">
          <option value="all">All Storage</option>
          <option value="binder">Favorites Binder</option>
          <option value="box">Box</option>
        </select>

        <select value=${sortBy} onChange=${(e) => setSortBy(e.target.value)} class="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white">
          <option value="recent">Sort: Recently Added</option>
          <option value="value">Sort: Highest Value</option>
        </select>

        <input
          type="text"
          value=${search}
          onInput=${(e) => setSearch(e.target.value)}
          placeholder="Filter owned cards by name..."
          class="flex-1 min-w-[180px] rounded-xl border border-slate-200 px-3 py-2 text-sm"
        />

        <button
          onClick=${handleSyncPrices}
          disabled=${syncingPrices}
          class="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold shadow-sm"
        >
          ${syncingPrices ? "Fetching Prices..." : "Refresh Market Prices"}
        </button>
      </div>

      ${sortedItems.length === 0
        ? html`<div class="text-center py-16 text-slate-400">Your collection is empty for this filter. Add cards via Search or a Set Binder!</div>`
        : html`
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
            ${sortedItems.map((item) => {
              const card = item.card;
              return html`
                <div
                  key=${item.id}
                  onClick=${() => openCardDetail(card)}
                  class="card-tile cursor-pointer bg-white rounded-xl p-2.5 border border-slate-200 flex flex-col justify-between"
                >
                  <div class="relative">
                    ${card.image_url
                      ? html`<img src=${card.image_url} alt=${card.name} loading="lazy" class="w-full rounded-lg aspect-[5/7] object-cover bg-slate-100" />`
                      : html`<${CardImagePlaceholder} card=${card} />`}
                    <span class="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-bold shadow">
                      ×${item.quantity}
                    </span>
                  </div>
                  <div class="mt-2 space-y-1.5">
                    <div class="flex items-center justify-between gap-1">
                      <${LanguageBadge} lang=${item.language} />
                      <span class="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-mono font-bold">${card.set_code || card.set_id}</span>
                    </div>
                    <p class="text-xs font-bold text-slate-900 truncate">${card.name}</p>
                    <div class="flex items-center justify-between gap-1">
                      <p class="text-[11px] text-slate-500 truncate">${card.set_name || card.set_id} • #${card.local_id}</p>
                      ${(card.price_eur != null || card.price_eur_holo != null) && html`
                        <span class="text-[11px] font-bold text-amber-700 shrink-0">€${(card.price_eur ?? card.price_eur_holo).toFixed(2)}</span>
                      `}
                    </div>
                    <label class="flex items-center justify-between gap-2 text-[11px] text-slate-500" onClick=${(e) => e.stopPropagation()}>Stored in
                      <select value=${item.storage} onChange=${async (e) => { e.stopPropagation(); await onUpdateQty(item.id, item.quantity, e.target.value); load(); }} class="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs font-semibold text-slate-700">
                        <option value="binder">Favorites binder</option><option value="box">Box</option>
                      </select>
                    </label>
                    <div class="flex items-center gap-1 pt-1">
                      <button
                        onClick=${async (e) => { e.stopPropagation(); await onUpdateQty(item.id, item.quantity - 1); load(); }}
                        class="flex-1 py-1 rounded bg-slate-100 hover:bg-rose-100 text-xs font-bold"
                      >-1</button>
                      <button
                        onClick=${async (e) => { e.stopPropagation(); await onAdd(card.id, 1); load(); }}
                        class="flex-1 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold"
                      >+1</button>
                    </div>
                  </div>
                </div>
              `;
            })}
          </div>
        `}
      </div>
    </div>
  `;
}

function PokedexPage({ onAdd, onUpdateQty }) {
  const [data, setData] = useState({ total_pokemon: 0, total_cards: 0, unenriched_count: 0, entries: [] });
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("dex_id");
  const [selectedPokemon, setSelectedPokemon] = useState(null);
  const [selectedCard, setSelectedCard] = useState(null);
  const savedGridScrollY = useRef(0);
  const savedPokemonScrollY = useRef(0);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch("/api/pokedex");
      setData(res);
      if (selectedPokemon) {
        const updated = res.entries.find((e) => e.dex_id === selectedPokemon.dex_id);
        if (updated) setSelectedPokemon(updated);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPokemon?.dex_id]);

  useEffect(() => {
    load();
  }, []);

  const handleSyncMissing = async () => {
    setSyncing(true);
    try {
      await apiFetch("/api/pokedex/sync", { method: "POST" });
      await load(true);
    } finally {
      setSyncing(false);
    }
  };

  const openPokemon = (entry) => {
    savedGridScrollY.current = window.scrollY;
    setSelectedPokemon(entry);
    window.scrollTo(0, 0);
  };

  const closePokemon = () => {
    setSelectedPokemon(null);
    requestAnimationFrame(() => window.scrollTo(0, savedGridScrollY.current));
  };

  const openCardDetail = (card) => {
    savedPokemonScrollY.current = window.scrollY;
    setSelectedCard(card);
    window.scrollTo(0, 0);
  };

  const closeCardDetail = () => {
    setSelectedCard(null);
    load(true);
    requestAnimationFrame(() => window.scrollTo(0, savedPokemonScrollY.current));
  };

  const filtered = data.entries
    .filter((entry) => {
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        entry.english_name.toLowerCase().includes(q) ||
        String(entry.dex_id).includes(q) ||
        entry.cards.some((c) => c.name.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      if (sortBy === "most_cards") {
        return b.total_copies - a.total_copies || b.unique_cards - a.unique_cards || a.dex_id - b.dex_id;
      }
      return a.dex_id - b.dex_id;
    });

  return html`
    <div>
      ${selectedCard && html`
        <${CardDetailPage}
          card=${selectedCard}
          cards=${selectedPokemon ? selectedPokemon.cards : []}
          onSelectCard=${setSelectedCard}
          onBack=${closeCardDetail}
          onAdd=${onAdd}
          onUpdateQty=${onUpdateQty}
        />
      `}

      ${selectedPokemon && !selectedCard && html`
        <div class="space-y-5">
          <div class="bg-white rounded-2xl p-5 shadow-sm border border-slate-200/80 flex flex-wrap items-center justify-between gap-4">
            <div class="flex items-center gap-4">
              <button onClick=${closePokemon} class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-semibold text-slate-700">
                ← Pokédex
              </button>
              <img src=${selectedPokemon.artwork_url} alt=${selectedPokemon.english_name} class="w-16 h-16 object-contain drop-shadow" />
              <div>
                <div class="flex items-center gap-2">
                  <span class="text-xs font-mono font-bold px-2 py-0.5 rounded bg-rose-50 text-rose-700">
                    #${String(selectedPokemon.dex_id).padStart(4, "0")}
                  </span>
                  <h2 class="text-2xl font-extrabold text-slate-900">${selectedPokemon.english_name}</h2>
                </div>
                <p class="text-sm text-slate-500 mt-0.5">
                  ${selectedPokemon.unique_cards} unique ${selectedPokemon.unique_cards === 1 ? "card" : "cards"} • ${selectedPokemon.total_copies} total copies
                </p>
              </div>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
            ${selectedPokemon.cards.map((card) => html`
              <div
                key=${card.id}
                onClick=${() => openCardDetail(card)}
                class="card-tile cursor-pointer bg-white rounded-xl p-2.5 border border-slate-200 flex flex-col justify-between"
              >
                <div class="relative">
                  ${card.image_url
                    ? html`<img src=${card.image_url} alt=${card.name} loading="lazy" class="w-full rounded-lg aspect-[5/7] object-cover bg-slate-100" />`
                    : html`<${CardImagePlaceholder} card=${card} />`}
                  <span class="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-bold shadow">
                    ×${card.owned_quantity}
                  </span>
                </div>
                <div class="mt-2 space-y-1">
                  <div class="flex items-center justify-between gap-1">
                    <${LanguageBadge} lang=${card.language} />
                    <span class="text-[10px] font-mono font-bold text-slate-500">${card.set_code || card.set_id} #${card.local_id}</span>
                  </div>
                  <p class="text-xs font-bold text-slate-900 truncate">${card.name}</p>
                  <p class="text-[11px] text-slate-500 truncate">${card.set_name || card.set_id}</p>
                </div>
              </div>
            `)}
          </div>
        </div>
      `}

      <div class=${selectedPokemon || selectedCard ? "hidden" : "space-y-6"}>
        <div class="bg-white rounded-2xl p-4 shadow-sm border border-slate-200/80 flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-3">
            <span class="px-3.5 py-1.5 rounded-xl bg-rose-50 text-rose-800 text-sm font-bold">
              ${data.total_pokemon} Pokémon Caught • ${data.total_cards} Cards
            </span>
            ${data.unenriched_count > 0 && html`
              <button
                onClick=${handleSyncMissing}
                disabled=${syncing}
                class="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold shadow-sm"
              >
                ${syncing ? "Syncing..." : `Sync ${data.unenriched_count} Missing Pokémon`}
              </button>
            `}
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value=${search}
              onInput=${(e) => setSearch(e.target.value)}
              placeholder="Search Pokémon name or #..."
              class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm w-56 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <select
              value=${sortBy}
              onChange=${(e) => setSortBy(e.target.value)}
              class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="dex_id">Sort: Pokédex #</option>
              <option value="most_cards">Sort: Most Cards Owned</option>
            </select>
          </div>
        </div>

        ${loading
          ? html`<div class="text-center py-16 text-slate-400">Loading Pokédex...</div>`
          : filtered.length === 0
            ? html`<div class="text-center py-16 text-slate-400">No Pokémon found in your Pokédex yet.</div>`
            : html`
              <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
                ${filtered.map((entry) => html`
                  <div
                    key=${entry.dex_id}
                    onClick=${() => openPokemon(entry)}
                    class="card-tile cursor-pointer bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-sm flex flex-col items-center text-center group"
                  >
                    <div class="w-full flex items-center justify-between text-[11px] font-mono font-bold text-slate-400 mb-1">
                      <span>#${String(entry.dex_id).padStart(4, "0")}</span>
                      <span class="px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-sans">
                        ×${entry.total_copies}
                      </span>
                    </div>
                    <img
                      src=${entry.artwork_url}
                      alt=${entry.english_name}
                      loading="lazy"
                      class="w-24 h-24 object-contain drop-shadow-sm transition group-hover:scale-110"
                    />
                    <h3 class="mt-2 font-bold text-slate-900 text-sm truncate w-full">${entry.english_name}</h3>
                    <p class="text-[11px] text-slate-500 mt-0.5">
                      ${entry.unique_cards} ${entry.unique_cards === 1 ? "card" : "cards"}
                    </p>
                  </div>
                `)}
              </div>
            `}
      </div>
    </div>
  `;
}

function PlayArea() {
  const zones = {
    active: { label: "Active Spot", description: "Your Active Pokémon attacks from here. If it’s Knocked Out, move a Pokémon from your Bench into this spot." },
    bench: { label: "Bench", description: "Keep up to five Pokémon here. You can attach Energy to them to prepare for later turns." },
    prizes: { label: "Prize Cards", description: "Start with six face-down Prize cards. When you Knock Out an opposing Pokémon, take the number of Prize cards its rules specify, usually one." },
    deck: { label: "Deck", description: "Keep your deck face down. Draw one card from the top at the start of your turn." },
    discard: { label: "Discard Pile", description: "Put used Item and Supporter cards, Knocked Out Pokémon, and their attached cards here face up." },
  };
  const [selection, setSelection] = useState({ side: "Your side", zone: "active" });

  const renderZone = (side, zone, cards) => html`
    <button
      type="button"
      class=${`play-zone play-zone-${zone}`}
      aria-label=${`${side} · ${zones[zone].label}`}
      aria-pressed=${selection.side === side && selection.zone === zone}
      onClick=${() => setSelection({ side, zone })}
    >
      <span aria-hidden="true" class="play-zone-cards">
        ${Array.from({ length: cards }, (_, index) => html`<span key=${index} class="play-zone-card"></span>`)}
      </span>
      <span>${zones[zone].label}</span>
    </button>
  `;

  return html`
    <section class="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <h3 class="text-lg font-bold text-slate-900">The play area</h3>
      <p class="mt-1 mb-4">Select a zone to see what goes there.</p>
      <div class="play-mat">
        ${["Opponent’s side", "Your side"].map((side, index) => html`
          <div key=${side} role="group" aria-label=${side} class=${`play-side ${index === 0 ? "play-side-opponent" : ""}`}>
            <p class="play-side-label">${side}</p>
            ${renderZone(side, "prizes", 6)}
            ${renderZone(side, "bench", 5)}
            ${renderZone(side, "active", 1)}
            ${renderZone(side, "deck", 1)}
            ${renderZone(side, "discard", 1)}
          </div>
        `)}
      </div>
      <div aria-live="polite" class="mt-3 rounded-xl bg-blue-50 text-blue-800 p-3">
        <h4 class="font-bold">${selection.side} · ${zones[selection.zone].label}</h4>
        <p class="mt-1">${zones[selection.zone].description}</p>
      </div>
    </section>
  `;
}

function HowToPlay() {
  const guides = [
    {
      title: "Build your first deck",
      tip: "Choose a main attacker and a backup that can use the same Energy. Add Trainer cards that help you find them. Your 60 cards must include at least one Basic Pokémon. The usual limit is four cards with the same name, even across different sets or artwork. Basic Energy is exempt.",
      url: "https://www.tcgplayer.com/content/article/How-to-Build-a-Pok%C3%A9mon-TCG-Deck/8648af7d-3107-4a77-8bcd-232afe615e37/",
    },
    {
      title: "Plan the order of your moves",
      tip: "Suppose you can draw cards and search for a Pokémon. If you need two different Pokémon, draw first. You might draw one of them and then use the search to find the other.",
      url: "https://www.tcgplayer.com/content/article/How-to-Sequence-Correctly-In-The-Pok%C3%A9mon-TCG/d5eb5c78-de9d-47b6-b5da-30b65f3b837b/",
    },
    {
      title: "Work out what’s in your Prize cards",
      tip: "When a card lets you search your whole deck, count copies of your main attacker. If you packed three, see only two in the deck and have none in your hand, in play or in the discard pile, the third is probably a Prize. Keep your Prizes face down and plan around the two available copies.",
      url: "https://www.tcgplayer.com/content/article/The-3-Principles-of-Prize-Checking/a015ad58-7ec5-41ea-ba50-56db0ee9d67f/",
    },
  ];

  const steps = [
    ["Set up the table", [
      "Each player needs a 60-card deck. Have a coin and damage counters handy. Flip the coin to decide who gets to choose which player goes first.",
      "Shuffle and draw 7 cards. If you have no Basic Pokémon, show your hand, shuffle it back and try again. Your opponent may draw an extra card for each extra mulligan you took beyond theirs.",
      "Place one Basic Pokémon face down in front of you as your Active Pokémon. You may put up to 5 more Basics face down behind it on your Bench.",
      "Put the top 6 cards of your deck face down to one side as your Prize cards. Both players turn their Pokémon face up."
    ]],
    ["Draw and prepare", [
      "Draw one card to start your turn. Then take any of the following actions in any order, or skip straight to your attack.",
      "Put Basic Pokémon on your Bench if there’s space. To evolve, place the matching next stage on top of a Pokémon. It keeps its damage and attached cards. Neither player can evolve on their first turn or evolve a Pokémon they just played or evolved this turn.",
      "Once per turn, attach one Energy card from your hand to any of your Pokémon. You can power up a Benched Pokémon while your Active Pokémon fights.",
      "Use Abilities as their text allows. You can play multiple Item cards, up to one Supporter and up to one Stadium per turn. The player going first can’t play a Supporter or attack on their first turn.",
      "Once per turn, you may retreat by discarding Energy from your Active Pokémon equal to its Retreat Cost and switching it with a Benched Pokémon."
    ]],
    ["Attack and finish your turn", [
      "Choose an attack on your Active Pokémon. Its attached Energy must cover the symbols beside the attack. A Colorless symbol accepts any Energy type. Energy stays attached unless a card says to discard it.",
      "Follow the attack text. For damage to the opposing Active Pokémon, apply its Weakness and then Resistance if they match your attacker’s type. Place one damage counter for every 10 damage.",
      "When damage reaches or exceeds a Pokémon’s HP, it’s Knocked Out. Its owner discards it and all attached cards, then promotes a Benched Pokémon if possible. The opponent usually takes one Prize card into their hand. Check the Pokémon’s rule box for extra Prizes.",
      "Attacking ends your turn. You can also pass without attacking. Between turns, resolve Special Conditions and other Pokémon Checkup effects before the next player draws."
    ]]
  ];

  return html`
    <article class="max-w-3xl mx-auto space-y-5 text-sm leading-relaxed text-slate-700">
      <div class="rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 p-6 text-white">
        <p class="text-xs font-bold uppercase tracking-wider">Pokémon Trading Card Game</p>
        <h2 class="text-3xl font-extrabold mt-1 mb-3">How to Play</h2>
        <p>Battle with one Active Pokémon at a time and prepare replacements on your Bench. You win as soon as any one of these happens.</p>
        <ul class="list-disc pl-5 mt-2">
          <li>You take your last Prize card.</li>
          <li>Your opponent has no Pokémon left in play.</li>
          <li>Your opponent can’t draw a card at the start of their turn.</li>
        </ul>
      </div>
      <${PlayArea} />
      ${steps.map(([title, actions], index) => html`
        <section key=${title} class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 class="flex items-center gap-3 text-lg font-bold text-slate-900">
            <span class="rounded-full bg-blue-50 text-blue-700 text-sm w-8 h-8 grid place-items-center">${index + 1}</span>
            ${title}
          </h3>
          <ul class="list-disc pl-5 space-y-3 mt-4">
            ${actions.map(action => html`<li key=${action}>${action}</li>`)}
          </ul>
        </section>
      `)}
      <aside class="rounded-2xl bg-blue-50 text-blue-800 p-5">
        <h3 class="font-bold mb-1">Example attack</h3>
        <p>Your Water Pokémon has one Water Energy and one Grass Energy. That covers an attack costing one Water and one Colorless. If the attack deals 30 damage and the defending Pokémon has ×2 Weakness to Water, place 6 damage counters. That’s enough to Knock Out a Pokémon with 60 HP remaining.</p>
      </aside>
      <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 class="text-lg font-bold text-slate-900">More ways to learn</h3>
        <div class="divide-y divide-slate-100">
          ${guides.map(guide => html`
            <details key=${guide.url} class="py-3">
              <summary class="cursor-pointer font-semibold text-slate-800">${guide.title}</summary>
              <p class="my-2">${guide.tip}</p>
              <a class="font-semibold text-blue-600 hover:underline" href=${guide.url} target="_blank" rel="noopener noreferrer">Read the TCGplayer guide ↗</a>
            </details>
          `)}
        </div>
        <a class="inline-block mt-2 font-semibold text-blue-600 hover:underline" href="https://www.tcgplayer.com/content/pokemon/how-to-play" target="_blank" rel="noopener noreferrer">Browse all Pokémon how-to guides on TCGplayer ↗</a>
      </section>
      <p>Card text can override these basic rules. For special cases, see the
        <a class="font-semibold text-blue-600 underline" href="https://www.pokemon.com/static-assets/content-assets/cms2/pdf/trading-card-game/rulebook/ssp_rulebook_en.pdf" target="_blank" rel="noopener noreferrer">official Pokémon TCG rulebook (PDF)</a>.
      </p>
    </article>
  `;
}

function App() {
  const [darkMode, setDarkMode] = useState(() => document.documentElement.classList.contains("dark"));

  const toggleTheme = () => {
    const next = !darkMode;
    document.documentElement.classList.toggle("dark", next);
    setDarkMode(next);
    try { localStorage.setItem("pokebinder:theme", next ? "dark" : "light"); } catch {}
  };

  const [tab, setTab] = useState(() => {
    try { return sessionStorage.getItem("pokebinder:tab") || "sets"; } catch { return "sets"; }
  });
  const [activeSetId, setActiveSetId] = useState(() => {
    try { return sessionStorage.getItem("pokebinder:active-set") || null; } catch { return null; }
  });
  const [stats, setStats] = useState({ total_cards: 0, unique_cards: 0, sets_started: 0 });

  const refreshStats = useCallback(async () => {
    try {
      const data = await apiFetch("/api/collection/stats");
      setStats(data);
    } catch {}
  }, []);

  useEffect(() => {
    refreshStats();
    window.addEventListener("refresh-stats", refreshStats);
    return () => window.removeEventListener("refresh-stats", refreshStats);
  }, [refreshStats]);

  const savedSetsScrollY = useRef(0);

  useEffect(() => {
    try {
      sessionStorage.setItem("pokebinder:tab", tab);
      if (activeSetId) sessionStorage.setItem("pokebinder:active-set", activeSetId);
      else sessionStorage.removeItem("pokebinder:active-set");
    } catch {}
  }, [tab, activeSetId]);

  const openSetBinder = (setId) => {
    savedSetsScrollY.current = tab === "sets" ? window.scrollY : 0;
    setTab("sets");
    setActiveSetId(setId);
    window.scrollTo(0, 0);
  };

  const closeSetBinder = () => {
    setActiveSetId(null);
    window.dispatchEvent(new Event("refresh-stats"));
    requestAnimationFrame(() => window.scrollTo(0, savedSetsScrollY.current));
  };

  const handleAdd = async (cardId, quantity = 1) => {
    const res = await apiFetch("/api/collection", {
      method: "POST",
      body: JSON.stringify({ card_id: cardId, quantity }),
    });
    refreshStats();
    return res;
  };

  const handleUpdateQty = async (itemId, quantity, storage = null) => {
    const res = await apiFetch(`/api/collection/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ quantity, ...(storage ? { storage } : {}) }),
    });
    refreshStats();
    return res;
  };

  return html`
    <div class="min-h-screen flex flex-col">
      <header class="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div class="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-3">
            <img src="/assets/pokebinder-icon.svg" alt="PokéBinder icon" class="w-10 h-10 shrink-0" />
            <div>
              <h1 class="text-lg font-extrabold text-slate-900 leading-tight">PokéBinder</h1>
              <p class="text-xs text-slate-500">Family Collection • 🇯🇵 🇬🇧 🇩🇪</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 bg-slate-100 p-1 rounded-xl">
            ${[
              ["sets", "Sets Overview"],
              ["pokedex", "Pokédex"],
              ["search", "Search & Add"],
              ["collection", "My Collection"],
              ["guide", "How to Play"],
            ].map(([id, label]) => html`
              <button
                key=${id}
                onClick=${() => { setTab(id); setActiveSetId(null); }}
                class=${`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition ${
                  tab === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >${label}</button>
            `)}
          </div>

          <div class="flex items-center gap-3 text-xs font-semibold">
            <span class="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-800">
              ${stats.total_cards} cards (${stats.unique_cards} unique) • ${stats.sets_started} sets${stats.estimated_value_eur > 0 ? ` • ~€${stats.estimated_value_eur.toFixed(2)}` : ""}
            </span>
            <button
              type="button"
              aria-label="Dark mode"
              aria-pressed=${darkMode}
              title=${darkMode ? "Switch to light mode" : "Switch to dark mode"}
              onClick=${toggleTheme}
              class="shrink-0 rounded-xl border border-slate-200 p-2 text-slate-700 hover:bg-slate-50"
            >
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                ${darkMode
                  ? html`<circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />`
                  : html`<path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z" />`}
              </svg>
            </button>
            <a
              href="/api/collection/export"
              class="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700"
            >
              Export CSV
            </a>
          </div>
        </div>
      </header>

      <main class="max-w-7xl w-full mx-auto px-4 py-6 flex-1">
        ${tab === "sets" && html`
          <div>
            ${activeSetId && html`
              <${SetBinder} setId=${activeSetId} onBack=${closeSetBinder} onAdd=${handleAdd} onUpdateQty=${handleUpdateQty} />
            `}
            <div class=${activeSetId ? "hidden" : ""}>
              <${SetsOverview} onOpenBinder=${openSetBinder} onRefreshStats=${refreshStats} />
            </div>
          </div>
        `}
        ${tab === "pokedex" && html`<${PokedexPage} onAdd=${handleAdd} onUpdateQty=${handleUpdateQty} />`}
        ${tab === "search" && html`<${SearchAndAdd} onOpenSet=${openSetBinder} onAdd=${handleAdd} onUpdateQty=${handleUpdateQty} />`}
        ${tab === "guide" && html`<${HowToPlay} />`}
        ${tab === "collection" && html`<${MyCollection} onAdd=${handleAdd} onUpdateQty=${handleUpdateQty} />`}
      </main>
    </div>
  `;
}

window.mountApp(App);
