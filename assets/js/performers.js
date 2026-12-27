/**
 * performers.js - "Top performers": the cards on match.html and the season tables on seasons.html.
 * Data: data/performers/json (gen_performers.py). The points themselves are worked out there; this file only shows them.
 * Professional era only (2023/24 on): gen_performers.py makes no files for earlier seasons (its FIRST_SEASON).
 * Everything starts closed: the cards open to the calculation, the season rows to the player's matches.
 */
window.WCA_PERFORMERS = (function () {
    const esc = s => WCA.escapeHtml(s == null ? "" : String(s));
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const day = (iso, names = MON) => { const [, m, d] = iso.split("-"); return `${+d} ${names[+m - 1]}`; };
    const PRO_ERA = "23/24";      // "05/06" ... "26/27" sort as text
    const minus = n => String(n).replace("-", "\u2212");
    const ORDINAL = { 1: "1st", 2: "2nd", 3: "3rd" };

    /** Open / close the element a button controls. */
    function wireToggles(root) {
        root.querySelectorAll("button[aria-controls]").forEach(b => b.addEventListener("click", () => {
            const open = b.getAttribute("aria-expanded") !== "true";
            b.setAttribute("aria-expanded", open);
            document.getElementById(b.getAttribute("aria-controls")).hidden = !open;
        }));
    }

    // ---- match page

    function calculation(parts, points) {
        const line = ([what, pts]) => `<div class="line"><span>${esc(what)}</span><span>${minus(pts)}</span></div>`;
        return ["Batting", "Bowling", "Fielding"].map((label, i) => {
            const lines = parts[i];
            if (!lines.length) return "";
            const sum = lines.reduce((t, l) => t + l[1], 0);
            return `<div class="part"><div class="line head"><span>${label}</span><span>${minus(sum)}</span></div>${lines.map(line).join("")}</div>`;
        }).join("") + `<div class="part total"><div class="line head"><span>Total</span><span>${minus(points)}</span></div></div>`;
    }

    /** The top three of a match, under the innings. Nothing is shown for a match without them (before the professional era, not Division 1, no scorecard). */
    async function renderMatch(root, season, slug) {
        if (!season || season < PRO_ERA) return;
        const all = await WCA.fetchMatchPerformers(season);
        const top = all && all[slug];
        if (!top || !top.length) return;
        root.innerHTML = `<h2 class="wca-h2">Top performers</h2><div class="wca-perf-cards">` + top.map((r, i) => {
            const [rank, player, team, bat, bowl, field, points, parts] = r;
            const tied = top.filter(x => x[0] === rank).length > 1;
            return `<div class="wca-perf-card">
                <div class="top">
                    <div><span class="rank${rank === 1 ? " first" : ""}">${ORDINAL[rank]}${tied ? "=" : ""}</span>
                        <div>${WCA.entityLink(player, "player")}</div><div class="dim">${esc(team)}</div>
                        <div>${[bat, bowl, field].filter(Boolean).map(esc).join(", ")}</div></div>
                    <div class="pts"><b>${points}</b><span class="dim">points</span></div>
                </div>
                <button type="button" class="wca-perf-toggle" aria-expanded="false" aria-controls="calc${i}" aria-label="Calculation, ${esc(player)}">Calculation <i class="bi bi-chevron-down" aria-hidden="true"></i></button>
                <div class="calc" id="calc${i}" hidden>${calculation(parts, points)}</div>
            </div>`;
        }).join("") + `</div>`;
        wireToggles(root);
    }

    // ---- season page

    // part: which of a match's batting / bowling / fielding points count in the table, and so which figures its rows show
    const TABLES = [
        { key: "batters", label: "Batters", stats: ["Runs", "Highest", "Strike rate"], part: [0], note: "Batting points only." },
        { key: "bowlers", label: "Bowlers", stats: ["Wickets", "Best", "Economy"], part: [1], note: "Bowling points only." },
        { key: "allrounders", label: "All-rounders", stats: ["Runs", "Wickets", "Bat + bowl"], part: [0, 1],
          note: "Batting plus bowling points, with at least 30% from each." },
        { key: "fielders", label: "Fielders", stats: ["Catches", "Run-outs", "Stumpings"], part: [2],
          note: "Fielding points only. (wk) kept wicket during the season." },
        { key: "u21", label: "Under 21", stats: ["Runs", "Wickets", "Age"], part: [0, 1, 2],
          note: d => `Batting, bowling and fielding points. Players under 21 on ${day(d.u21_on, FULL)} ${d.u21_on.slice(0, 4)}, where the date of birth is known.` },
    ];
    let current = "batters";

    function table(data, fmt, t) {
        const f = data.formats[fmt], rows = f.tables[t.key];
        if (!rows.length) return `<p class="wca-empty-state">Nobody qualifies yet.</p>`;
        const FIG = ["Batting", "Bowling", "Fielding"];
        const games = name => f.games[name].map(g => `<tr>
            <td><a href="${WCA.matchUrl(g[1])}">${day(g[0])} v ${esc(g[2])}</a></td>
            ${t.part.map(i => `<td>${esc(g[3 + i] || "-")}</td>`).join("")}
            <td class="num"><b>${minus(t.part.reduce((s, i) => s + g[6 + i], 0))}</b></td></tr>`).join("");
        const body = rows.map((r, n) => {
            const [rank, name, team, m, a, b, c, points, wk] = r;
            const tied = rows.filter(x => x[0] === rank).length > 1;
            return `<tr>
                <td class="num"><span class="rank${rank === 1 ? " first" : ""}">${rank}${tied ? "=" : ""}</span></td>
                <td>${WCA.entityLink(name, "player")}${t.key === "fielders" && wk ? ' <span class="dim">(wk)</span>' : ""}
                    <span class="sub">${esc(team)}, ${m} ${m === 1 ? "match" : "matches"}</span></td>
                <td class="hide-sm">${WCA.entityLink(team, "team")}</td><td class="num hide-sm">${m}</td>
                <td class="num">${esc(a)}</td><td class="num">${esc(b)}</td><td class="num hide-sm">${esc(c)}</td>
                <td class="num hide-sm">${Math.round(points / m)}</td>
                <td class="num"><button type="button" class="wca-perf-toggle" aria-expanded="false" aria-controls="perf${n}" aria-label="${esc(name)}, ${points} points, match by match">${points} <i class="bi bi-chevron-down" aria-hidden="true"></i></button></td>
            </tr>
            <tr id="perf${n}" class="games" hidden><td colspan="9"><table class="wca-plain-table">
                <thead><tr><th>Match</th>${t.part.map(i => `<th>${FIG[i]}</th>`).join("")}<th class="num">Points</th></tr></thead>
                <tbody>${games(name)}</tbody></table></td></tr>`;
        }).join("");
        return `<table class="wca-plain-table wca-perf-table"><thead><tr><th class="num">#</th><th>Player</th><th class="hide-sm">Team</th><th class="num hide-sm">M</th>
            <th class="num">${t.stats[0]}</th><th class="num">${t.stats[1]}</th><th class="num hide-sm">${t.stats[2]}</th>
            <th class="num hide-sm">Per match</th><th class="num">Points</th></tr></thead><tbody>${body}</tbody></table>
            <p class="wca-rec-note wca-perf-note">${esc(typeof t.note === "function" ? t.note(data) : t.note)}</p>`;
    }

    /** The season tables, under the matches: Division 1 of the professional era; anything else hides the section. */
    async function renderSeason(root, season, fmt, division) {
        root.hidden = true;
        const want = root.dataset.want = [season, fmt, division].join("|");
        if (division !== "Division 1" || season < PRO_ERA) return;
        const data = await WCA.fetchSeasonPerformers(season);
        if (root.dataset.want !== want) return;                      // another choice was made while this loaded
        if (!data || !data.formats[fmt]) return;
        root.innerHTML = `<h2 class="wca-h2">Top performers</h2>
            <p class="wca-perf-intro">Points for runs, wickets and fielding${data.latest ? `, up to ${day(data.formats[fmt].as_of, FULL)}` : ""}. Select a points total to see it match by match.</p>
            <div class="wca-perf-tabs" role="group" aria-label="Top performers table">${TABLES.map(t => `<button type="button" data-key="${t.key}">${t.label}</button>`).join("")}</div>
            <div class="wca-perf-body"></div>`;
        const body = root.querySelector(".wca-perf-body");
        const show = key => {
            current = key;
            root.querySelectorAll(".wca-perf-tabs button").forEach(b => { b.classList.toggle("active", b.dataset.key === key); b.setAttribute("aria-pressed", b.dataset.key === key); });
            body.innerHTML = table(data, fmt, TABLES.find(t => t.key === key));
            wireToggles(body);
        };
        root.querySelectorAll(".wca-perf-tabs button").forEach(b => b.addEventListener("click", () => show(b.dataset.key)));
        show(current);
        root.hidden = false;
    }

    return { renderMatch, renderSeason };
})();
