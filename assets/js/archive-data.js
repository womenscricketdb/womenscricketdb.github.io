/**
 * archive-data.js - adds up the Archive Viewer's figures for any run of seasons, in the browser.
 *
 * Data: data/archive/json/<Type>_<List_A|T20>.json (gen_archive.py), one entry per player, season and opposition tier.
 * Counts are added, bests are compared, and averages, strike rates and economy are worked out again from the totals:
 * an average of averages would be wrong. The rules are the ones the career figures elsewhere on the site use.
 */
window.WCA_ARCHIVE = (function () {
    const BUBBLE = "20/21";            // no divisions that season (bio-bubbles)
    const ALL = "OVERALL", DIV1 = "Div 1", DIV2 = "Div 2", NO_DIV = "No Division (Bio-Bubble)";
    // stored tier codes that hold each choice (see gen_archive.py)
    const CODES = { [ALL]: [0, 3, 4], [DIV1]: [1, 3], [DIV2]: [2, 4], [NO_DIV]: [2, 4] };
    const BEST = new Set(["hs", "bb"]);

    /** Two decimals, halves up on the number as it prints: the same way (and the same last digit) as the player and record pages. */
    function two(x) {
        const [whole, dec = ""] = String(x).includes("e") ? ["0", "00"] : String(x).split(".");
        const n = Number(whole) * 100 + Number(dec.padEnd(2, "0").slice(0, 2)) + (dec[2] >= "5" ? 1 : 0);
        return `${Math.floor(n / 100).toLocaleString("en-US")}.${String(n % 100).padStart(2, "0")}`;
    }
    const ratio = (num, den, times = 1) => den > 0 ? two(num / den * times) : "-";
    const score = v => v == null ? "" : `${v >> 1}${v & 1 ? "*" : ""}`;
    const figures = v => { if (v == null) return ""; const w = Math.ceil(v / 10000); return `${w}/${w * 10000 - v}`; };
    const s = String;

    // columns: the page's headers, in order. tie: order of players level on the lead figure.
    const TYPES = {
        Batting: {
            row: (n, x, teams) => ({ Player: n, Matches: s(x.m), Innings: s(x.inn), "Not Out": s(x.no), Runs: s(x.r), "Highest Score": score(x.hs),
                Average: x.pos - x.no <= 0 ? "-" : ratio(x.r, x.ina - x.no), "Strike-Rate": ratio(x.rb, x.b, 100),
                "100s": s(x.c), "50s": s(x.f), "0s": s(x.d), "4s": s(x.x4), "6s": s(x.x6), Teams: teams }),
            tie: (a, b) => b.r - a.r,
        },
        Bowling: {
            row: (n, x, teams) => ({ Player: n, Teams: teams, Matches: s(x.m), Innings: s(x.inn), Overs: `${Math.floor(x.b / 6)}.${x.b % 6}`,
                Maidens: s(x.md), Runs: s(x.r), Wickets: s(x.w), BBI: figures(x.bb), Average: ratio(x.r, x.w), Economy: ratio(6 * x.r, x.b),
                "Strike-Rate": ratio(x.b, x.w), "4 Wickets": s(x.w4), "5 Wickets": s(x.w5) }),
            tie: (a, b) => b.w - a.w || a.b - b.b,
        },
        Fielding: {
            row: (n, x, teams) => ({ Player: n, Teams: teams, Matches: s(x.m), "WK DIsmissals": s(x.wc + x.st), "WK Catches": s(x.wc),
                Stumpings: s(x.st), "Fielder Catches": s(x.ct), "Run-Outs": s(x.ro) }),
            tie: (a, b) => b.m - a.m,
        },
        Misc: {
            row: (n, x, teams) => ({ Player: n, Teams: teams, Matches: s(x.m), Captained: s(x.cap), Wicketkeeper: s(x.wk) }),
            tie: (a, b) => b.m - a.m || b.cap - a.cap,
        },
        Partnerships: {
            row: (n, x) => ({ Pair: n, Runs: s(x.r), Innings: s(x.inn), "Highest Score": score(x.hs), Average: ratio(x.r, x.out) }),
            tie: (a, b) => b.r - a.r || (b.out ? b.r / b.out : 0) - (a.out ? a.r / a.out : 0) || b.hs - a.hs,
        },
    };

    const seasonOrder = x => (parseInt(x, 10) + 50) % 100;

    /** Every season in the files, oldest first. */
    function seasons(files) {
        return Array.from(new Set(files.flatMap(f => f.seasons))).sort((a, b) => seasonOrder(a) - seasonOrder(b));
    }

    /** The opposition choices a run of seasons has: 2020/21 on its own had no divisions. */
    function tiers(from, to) {
        return from === BUBBLE && to === BUBBLE ? [ALL, NO_DIV] : [ALL, DIV1, DIV2];
    }

    /** One row per player (or pair) for the seasons from..to, against the chosen opposition. files: one per format. */
    function rows(type, files, from, to, tier) {
        const spec = TYPES[type], lo = seasonOrder(from), hi = seasonOrder(to);
        const codes = new Set(CODES[tier]), people = new Map();
        files.forEach(f => {
            const c = f.cols, keys = Object.keys(c).filter(k => !["n", "s", "t", "tm"].includes(k));
            const inRange = f.seasons.map(x => seasonOrder(x) >= lo && seasonOrder(x) <= hi);
            for (let i = 0; i < c.n.length; i++) {
                if (!inRange[c.s[i]] || !codes.has(c.t[i])) continue;
                const name = f.names[c.n[i]];
                let p = people.get(name);
                if (!p) {
                    p = { teams: new Set() };
                    keys.forEach(k => { p[k] = BEST.has(k) ? null : 0; });
                    people.set(name, p);
                }
                for (const k of keys) {
                    const v = c[k][i];
                    if (!BEST.has(k)) p[k] += v;
                    else if (v !== null && (p[k] === null || v > p[k])) p[k] = v;
                }
                if (f.teams) f.teams[c.tm[i]].forEach(t => p.teams.add(t));
            }
        });
        const az = new Intl.Collator("en", { sensitivity: "base" });
        return Array.from(people.entries())
            .sort(([an, a], [bn, b]) => spec.tie(a, b) || az.compare(an, bn))
            .map(([name, x]) => spec.row(name, x, Array.from(x.teams).sort().join(" / ")));
    }

    return { seasons, tiers, rows, TYPES: Object.keys(TYPES), ALL };
})();
