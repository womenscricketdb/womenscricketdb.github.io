/* ==========================================================================
   Shared header + nav, injected into <div id="wca-header-root">.
   Call WCA_NAV.render("archive") on each page, passing the key of the item
   that should show as active (or omit for none).
   ========================================================================== */

const WCA_NAV = (() => {

    // Cloudflare Web Analytics — loaded here once, rather than pasted into
    // every page, since every page already includes this script.
    (function loadCloudflareBeacon() {
        const beacon = document.createElement('script');
        beacon.type = 'module';
        beacon.src = 'https://static.cloudflareinsights.com/beacon.min.js';
        beacon.setAttribute('data-cf-beacon', '{"token": "25cbfdd432e047e5b6e622d14ec72bba"}');
        document.head.appendChild(beacon);
    })();

    const ITEMS = [
        { key: "archive", label: "Archive Viewer", href: "archive.html" },
        { key: "players", label: "Players", href: "players.html" },
        { key: "teams", label: "Teams", href: "teams.html" },
        { key: "venues", label: "Venues", href: "venues.html" },
        { key: "records", label: "Records", href: "records.html" },
        { key: "seasons", label: "Seasons", href: "seasons.html" },
        { key: "keepers", label: "Keepers", href: "keepers.html" },
        { key: "about", label: "About", href: "about.html" },
    ];

    function render(activeKey) {
        const root = document.getElementById("wca-header-root");
        if (!root) return;

        const links = ITEMS.map(item => {
            const cls = item.key === activeKey ? "active" : "";
            return `<a href="${item.href}" class="${cls}">${item.label}</a>`;
        }).join("");

        root.innerHTML = `
        <header class="wca-header">
            <div class="wca-header-pattern" id="wcaHeaderPattern" aria-hidden="true"></div>
            <div class="container d-flex align-items-center justify-content-between wca-header-row">
                <a href="index.html" class="wca-brand text-decoration-none">
                    <img src="assets/images/logo.svg" alt="Women's Provincial Cricket Database" class="wca-logo">
                </a>
                <nav class="wca-nav" id="wcaNav">${links}</nav>
                <button class="wca-nav-toggle" id="wcaNavToggle" type="button" aria-expanded="false" aria-controls="wcaNav">
                    <i class="bi bi-list"></i> Menu
                </button>
            </div>
        </header>`;

        paintHeaderPattern();

        const toggle = document.getElementById("wcaNavToggle");
        const nav = document.getElementById("wcaNav");
        if (toggle && nav) {
            toggle.addEventListener("click", () => {
                const open = nav.classList.toggle("wca-nav-open");
                toggle.setAttribute("aria-expanded", open ? "true" : "false");
            });
        }
    }

    // Deterministic PRNG (mulberry32) seeded from today's date, so the
    // mosaic is identical across every page/visitor for a given day, but
    // redraws itself the next. Avoids Math.random(), which would make the
    // header visibly "jump" between different triangle patterns as
    // someone clicks between pages on this multi-page site.
    function mulberry32(seed) {
        return function () {
            seed |= 0;
            seed = (seed + 0x6D2B79F5) | 0;
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function seedFromDateString(str) {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            hash = (Math.imul(31, hash) + str.charCodeAt(i)) | 0;
        }
        return hash;
    }

    function hexToRgb(hex) {
        hex = hex.replace("#", "").trim();
        if (hex.length === 3) hex = hex.split("").map(ch => ch + ch).join("");
        const num = parseInt(hex, 16);
        return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
    }

    // Quarter-circle arc pattern behind the header, redrawn once per
    // calendar day (local time). Each tile holds two opposite quarter discs
    // in a randomly chosen orientation, so the pattern is all curves and
    // never repeats the same way twice. Tone-on-tone (translucent white and
    // black over the header colour) with the odd mustard arc, read from the
    // --wca-highlight token, so a palette change in site.css is picked up
    // without touching this file.
    function paintHeaderPattern() {
        const layer = document.getElementById("wcaHeaderPattern");
        if (!layer) return;

        const todayKey = new Date().toDateString(); // e.g. "Thu Aug 20 2026"
        const rand = mulberry32(seedFromDateString(todayKey));

        const NS = "http://www.w3.org/2000/svg";
        const TILE = 26;
        const GRID = 7;
        const R = TILE / 2;
        const size = TILE * GRID;
        const HIGHLIGHT_CHANCE = 0.02;

        const hlVar = getComputedStyle(document.documentElement)
            .getPropertyValue("--wca-highlight").trim() || "#E5B853";
        const hl = hexToRgb(hlVar);
        const highlight = `rgba(${hl.r},${hl.g},${hl.b},0.30)`;

        const shades = [
            "rgba(255,255,255,0.03)",
            "rgba(255,255,255,0.05)",
            "rgba(255,255,255,0.07)",
            "rgba(255,255,255,0.10)",
            "rgba(0,0,0,0.14)",
            "rgba(0,0,0,0.22)",
            "rgba(0,0,0,0.08)",
        ];
        const pick = () => rand() < HIGHLIGHT_CHANCE ? highlight : shades[Math.floor(rand() * shades.length)];

        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("xmlns", NS);
        svg.setAttribute("width", size);
        svg.setAttribute("height", size);
        svg.setAttribute("viewBox", `0 0 ${size} ${size}`);

        const sector = (d, fill) => {
            const path = document.createElementNS(NS, "path");
            path.setAttribute("d", d);
            path.setAttribute("fill", fill);
            svg.appendChild(path);
        };

        for (let r = 0; r < GRID; r++) {
            for (let c = 0; c < GRID; c++) {
                const x = c * TILE, y = r * TILE;
                const a = pick(), b = pick();
                if (rand() < 0.5) {
                    // top-left and bottom-right corners
                    sector(`M${x},${y} L${x + R},${y} A${R},${R} 0 0 1 ${x},${y + R} Z`, a);
                    sector(`M${x + TILE},${y + TILE} L${x + TILE - R},${y + TILE} A${R},${R} 0 0 1 ${x + TILE},${y + TILE - R} Z`, b);
                } else {
                    // top-right and bottom-left corners
                    sector(`M${x + TILE},${y} L${x + TILE - R},${y} A${R},${R} 0 0 0 ${x + TILE},${y + R} Z`, a);
                    sector(`M${x},${y + TILE} L${x + R},${y + TILE} A${R},${R} 0 0 0 ${x},${y + TILE - R} Z`, b);
                }
            }
        }

        const serialised = new XMLSerializer().serializeToString(svg);
        layer.style.backgroundImage = `url("data:image/svg+xml;utf8,${encodeURIComponent(serialised)}")`;
        layer.style.backgroundSize = size + "px " + size + "px";
    }

    function renderFooter() {
        const root = document.getElementById("wca-footer-root");
        if (!root) return;
        const year = new Date().getFullYear();
        root.innerHTML = `<footer class="wca-footer"><div class="container">© ${year} Women's Provincial Cricket Database</div></footer>`;

        // "Data correct as of" - a manual QlikView export, not a live feed,
        // so this matters for anyone wondering how current the numbers
        // are. Fetched after the initial footer render (rather than
        // blocking it) so a slow/failed fetch never delays or breaks the
        // copyright line every page already depends on.
        fetch("data/metadata/site_meta.json")
            .then(r => r.ok ? r.json() : null)
            .then(meta => {
                if (!meta || !meta.last_match_date) return;
                const container = root.querySelector(".container");
                if (!container) return;
                const note = document.createElement("div");
                note.className = "wca-footer-note";
                note.textContent = `Data correct as of ${meta.last_match_date}`;
                container.appendChild(note);
            })
            .catch(() => {}); // silent - a missing/broken metadata file shouldn't break every page's footer
    }

    return { render, renderFooter };
})();
