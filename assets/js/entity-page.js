/**
 * entity-page.js - shared pieces of the team and venue pages: the List A / T20 choice, text options, tiles,
 * record cards and career-leader cards. Reads the "page" key gen_entity_pages.py writes into each team / venue JSON,
 * plus the records / playerRecords / careerRecords rows the files already carry.
 */
window.WCA_ENTITY = (function () {
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const esc = s => WCA.escapeHtml(s == null ? "" : String(s));

    /** "2018/02/10" -> "10 Feb 2018" */
    function niceDate(d) {
        const m = /^(\d{4})[\/-](\d{2})[\/-](\d{2})/.exec(d || "");
        return m ? `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}` : (d || "");
    }

    /** A row of plain text options (the site's toggle style); onPick(value). Returns the element. */
    function textOptions(values, selected, onPick, opts = {}) {
        const wrap = document.createElement("div");
        wrap.className = "wca-format-toggle wca-text-options" + (opts.wrap ? " wrap" : "");
        wrap.setAttribute("role", "group");
        if (opts.label) wrap.setAttribute("aria-label", opts.label);
        values.forEach(v => {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = opts.labelOf ? opts.labelOf(v) : v;
            b.className = v === selected ? "active" : "";
            b.setAttribute("aria-pressed", v === selected);
            b.addEventListener("click", () => {
                wrap.querySelectorAll("button").forEach(x => { x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", x === b); });
                onPick(v);
            });
            wrap.appendChild(b);
        });
        return wrap;
    }

    /** [[label, value], ...] -> six tiles */
    function tiles(list) {      // [label, value, small]: small = a long value such as a date
        return `<div class="wca-tiles">${list.map(([label, value, small]) =>
            `<div class="wca-tile"><div class="label">${esc(label)}</div><div class="value${small ? " sm" : ""}">${value == null || value === "" ? "-" : esc(value)}</div></div>`).join("")}</div>`;
    }

    const TEAM_RECORDS = [
        ["Highest Total", "Highest total", ""],
        ["Largest Win by Runs", "Biggest win by runs", " runs"],
        ["Largest Win by Wickets", "Biggest win by wickets", " wickets"],
        ["Biggest Win by Balls Remaining", "Biggest win by balls remaining", " balls to spare"],
    ];
    const PLAYER_RECORDS = [
        ["Highest Score", "Highest score"],
        ["Best Bowling Figures", "Best bowling"],
        ["Best Strike Rate", "Best strike rate (innings)"],
        ["Best Economy", "Best economy (innings)"],
    ];

    /** Team record cards; a record set more than once (10-wicket wins) shows how often and the latest. withTeam: venue rows carry Team. */
    function teamRecordCards(rows, fmt, withTeam) {
        const cards = TEAM_RECORDS.map(([key, label, unit]) => {
            const rs = (rows || []).filter(r => r.Format === fmt && r.Record === key).sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
            if (!rs.length) return "";
            const r = rs[0];
            const who = withTeam ? `${WCA.entityLink(r.Team, "team")} v ${WCA.entityLink(r.Opposition, "team")}` : `v ${WCA.entityLink(r.Opposition, "team")}`;
            const where = !withTeam && r.Venue ? `, ${WCA.entityLink(r.Venue, "venue")}` : "";
            const sub = rs.length > 1
                ? `${rs.length} times; latest ${who}, ${esc(niceDate(r.Date))}`
                : `${who}${where}, ${esc(niceDate(r.Date))}`;
            return `<div class="wca-rec-card"><div class="what">${esc(label)}</div><div class="val">${esc(r.Value + unit)}</div><div class="sub">${sub}</div></div>`;
        }).join("");
        return cards ? `<div class="wca-rec-cards">${cards}</div>` : `<p class="wca-rec-note">No team records for this format yet.</p>`;
    }

    function playerRecordCards(rows, fmt) {
        const cards = PLAYER_RECORDS.map(([key, label]) => {
            const r = (rows || []).find(x => x.Format === fmt && x.Record === key);
            if (!r) return "";
            return `<div class="wca-rec-card"><div class="what">${esc(label)}</div><div class="val">${esc(r.Value)}</div>`
                + (r.Detail ? `<div class="sub dim">${esc(r.Detail)}</div>` : "")
                + `<div class="sub">${WCA.entityLink(r.Player, "player")}</div>`
                + `<div class="sub">v ${WCA.entityLink(r.Opposition, "team")}, ${esc(niceDate(r.Date))}</div></div>`;
        }).join("");
        return cards ? `<div class="wca-rec-cards">${cards}</div>` : `<p class="wca-rec-note">No individual records for this format yet.</p>`;
    }

    /** Career leaders, Matches / Runs / Wickets / Catches; typeKey: "Type" (team files) or "Record" (venue files). */
    function leaderCards(rows, fmt, typeKey) {
        const order = ["Most Matches", "Most Runs", "Most Wickets", "Most Catches"];
        const cards = order.map(t => {
            const rs = (rows || []).filter(r => r.Format === fmt && r[typeKey] === t).sort((a, b) => (+a.Rank) - (+b.Rank));
            if (!rs.length) return "";
            return `<div class="wca-rec-card wca-leaders"><div class="title">${esc(t.replace("Most ", ""))}</div>`
                + rs.map(r => `<div class="row1"><span class="rk">${esc(r.Rank)}</span><span class="nm">${WCA.entityLink(r.Player, "player")}`
                    + ` <span class="span">${esc(String(r["Career Span"] || "").replace(" - ", "–"))}</span></span><span class="v">${esc(/^\d{4,}$/.test(String(r.Value)) ? Number(r.Value).toLocaleString("en-GB") : r.Value)}</span></div>`).join("")
                + `</div>`;
        }).join("");
        return cards ? `<div class="wca-rec-cards">${cards}</div>` : `<p class="wca-rec-note">No leaders for this format yet.</p>`;
    }

    /** "Won by 9 wickets" from one team's side; null side = neutral ("Knights won by 9 wickets"). */
    function resultText(m, side) {
        let t;
        if (!m.winner) t = m.outcome || "Result not recorded";
        else if (!side) t = WCA.resultLabel(m.winner, m.margin, m.type, m.outcome);
        else {
            const full = WCA.resultLabel(m.winner, m.margin, m.type, m.outcome);
            const rest = full.slice(m.winner.length).trim();                    // "won by 9 wickets"
            t = m.type === "Walk-over" ? (m.winner === side ? "Won by a walk-over" : "Conceded a walk-over")
                : (m.winner === side ? "Won" : "Lost") + rest.replace(/^won/, "");
        }
        return t + (m.no_scorecard ? " (scorecard not available)" : "");
    }

    return { niceDate, textOptions, tiles, teamRecordCards, playerRecordCards, leaderCards, resultText, esc };
})();
