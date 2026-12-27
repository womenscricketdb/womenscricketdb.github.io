/* ==========================================================================
   WCA Archive, shared table renderer
   Renders a rows-array (flat JSON array of objects) into a DataTable with:
     - columns inferred from the first row's keys, in their original order
     - entity-linked cells (Player/Team/Venue/Pair) via WCA.renderCell
     - Format / Season / *_Tier filter dropdowns, only shown when that
       column actually exists on this data (never assumed), those columns
       are filterable but hidden from the table itself, same as the old
       Archive Viewer's STAMPED_COLS behaviour
     - correct sorting for cricket-specific formats: "3/24" bowling figures,
       "78*" not-out scores, thousands separators
   Any page with a rows array can call WCA_TABLE.render(el, rows, opts), the table itself is rebuilt fresh each call, so callers don't need to
   manage DataTables destroy/init lifecycle themselves.
   ========================================================================== */

const WCA_TABLE = (() => {

    let seq = 0; // unique id suffix, so multiple tables can exist on one page
    const containerTables = new WeakMap(); // container element -> its current DataTable instance

    // Display order for Format toggle buttons. Without this, both toggle
    // builders below fell back to Set-insertion order - i.e. whichever
    // format happened to appear first among a given rows array - which
    // depends on which format that player's *first* match happened to be
    // in each individual dataset. Batting and bowling rows can genuinely
    // disagree on that per player, so the same page showed the same
    // three formats in a different left-to-right order between its
    // batting and bowling sections. A fixed order removes the
    // inconsistency regardless of row order in the underlying data.
    // Formats not listed here (none currently exist) sort after all of
    // these, in whatever relative order they already had.
    const FORMAT_ORDER = ["T20", "List A", "Overall"];
    function sortFormats(formats) {
        return [...formats].sort((a, b) => {
            const ai = FORMAT_ORDER.indexOf(a), bi = FORMAT_ORDER.indexOf(b);
            if (ai === -1 && bi === -1) return 0;
            if (ai === -1) return 1;
            if (bi === -1) return -1;
            return ai - bi;
        });
    }

    // ------------------------------------------------------------------
    // Numeric sorting with blanks ALWAYS last.
    // A blank stat ("-": an average with no wickets, a strike rate with no
    // balls faced) used to be sorted as the smallest value by DataTables'
    // built-in "num" type. That's harmless when the best value is the
    // biggest, but on a lower-is-better column (Bowling Average, Economy,
    // Strike Rate - ascending is the first click) it put every blank row
    // ABOVE the real best values: on the default T20 bowling view, ten full
    // pages of dashes came before the first genuine average.
    //
    // A single sort key can't put blanks last in both directions (the
    // descending sort just negates the comparison), so this uses
    // DataTables' orderDataType hook: it's re-run on every sort and can see
    // which direction the column is being sorted in, so blanks are keyed to
    // +Infinity when ascending and -Infinity when descending - last either
    // way. (A custom "-asc"/"-desc" comparator pair would NOT work here:
    // DataTables only calls those when a type has no "-pre" formatter, and
    // every numeric type does.)
    // ------------------------------------------------------------------
    function isBlankSortValue(v) {
        return v === null || v === undefined || v === "" || (typeof v === "number" && isNaN(v));
    }

    let sortTypesRegistered = false;
    // Registered lazily (first render) rather than at load, so this file
    // doesn't depend on whether it was included before or after DataTables.
    function ensureSortTypes() {
        if (sortTypesRegistered) return;
        $.fn.dataTable.ext.order["wca-blanks-last"] = function (settings, colIdx) {
            const spec = settings.aaSorting.find(s => s[0] === colIdx);
            const blank = (spec && spec[1] === "desc") ? -Infinity : Infinity;
            const api = new $.fn.dataTable.Api(settings);
            return api.cells(null, colIdx, { order: "index", search: "none" })
                .render("sort").toArray()
                .map(v => (isBlankSortValue(v) ? blank : Number(v)));
        };
        sortTypesRegistered = true;
    }

    // True when every non-blank sort value of this column is a number - the
    // same columns DataTables' own type detection used to classify as "num".
    function hasNumericSortData(key, rows) {
        let numeric = 0;
        for (const row of rows) {
            const v = sortValue(key, row[key]);
            if (v === null) continue;
            if (typeof v !== "number") return false;
            numeric += 1;
        }
        return numeric > 0;
    }

    // Display-only thousands separators for whole numbers of four or more
    // digits ("6400" -> "6,400"; "1204*" -> "1,204*"), and the hanging
    // not-out marker. Sorting, searching and
    // the Minimum filter all read the raw value, so none of them see the
    // commas. Columns that could hold a year-like value are left alone; in
    // today's data only Runs, Balls and Balls Bowled reach four digits.
    const NO_GROUPING = /year|season|date|span/i;
    function groupThousands(key, data) {
        const s = String(data);
        // A trailing "*" (not out) hangs in the cell padding rather than
        // taking up room in the digit column, so "203*" and "136" still end
        // on the same digit when right-aligned.
        const m = /^(\d+)(\*?)$/.exec(s);
        if (!m || NO_GROUPING.test(key)) return WCA.escapeHtml(s);
        const digits = m[1].length >= 4 ? m[1].replace(/\B(?=(\d{3})+(?!\d))/g, ",") : m[1];
        return m[2] ? `${digits}<span class="wca-hang">*</span>` : digits;
    }

    const LINK_KEYS = {
        Player: 1, Team: 1, Teams: 1, Team_Home: 1, Team_Away: 1,
        "Bowling Team": 1, "Batting Team": 1,
        Pair: 1, Venue: 1, Opposition: 1, Opponent: 1,
    };

    // Single-match record files carry a Date column (or, in one file so
    // far, Match_Date) alongside an Opposition-like column (or, in one
    // file so far, Opponent), never hardcode which literal name is
    // present, detect it per-file the same way detectStampColumns does
    // for Format/Season/*_Tier. Only files with BOTH present are eligible
    // for the Date -> match link (opts.linkMatchDate must also be true;
    // this is opt-in per table, not automatic, since it's scoped to a
    // known-clean subset of record files for now).
    const DATE_KEY_CANDIDATES = ["Date", "Match_Date"];
    const PAIR_KEY_CANDIDATES = ["Opposition", "Opponent"];

    function detectMatchDateLink(rows, opts) {
        if (!opts.linkMatchDate || !rows || !rows.length) return null;
        const keys = Object.keys(rows[0]);
        const dateKey = DATE_KEY_CANDIDATES.find(k => keys.includes(k));
        const pairKey = PAIR_KEY_CANDIDATES.find(k => keys.includes(k));
        if (!dateKey || !pairKey) return null; // e.g. Teams-based aggregate records, on ice, no link
        return { dateKey, pairKey };
    }

    function columnsFromRows(rows, stamp, opts) {
        if (!rows || !rows.length) return [];
        const hiddenKeys = new Set();
        // Always hidden, regardless of showStampColumns - these aren't a
        // real stat, just a clean number consolidate.py derived from a
        // combined display string purely so the threshold filter has
        // something genuine to work with (see FRIENDLY_LABELS in
        // data-loader.js for what shows in the filter dropdown instead).
        for (const key of Object.keys(rows[0])) {
            if (key.endsWith("_FilterOnly")) hiddenKeys.add(key);
        }
        if (!opts.showStampColumns) {
            if (stamp.hasFormat) hiddenKeys.add("Format");
            // In seasonLeaderboard mode, Season is the whole point of the
            // view (which season each ranked row belongs to) - never
            // hidden there, regardless of showStampColumns.
            if (stamp.hasSeason && !opts.seasonLeaderboard) hiddenKeys.add("Season");
            if (stamp.tierKey) hiddenKeys.add(stamp.tierKey);
            if (stamp.milestoneKey) hiddenKeys.add(stamp.milestoneKey);
            if (stamp.floorKey) hiddenKeys.add(stamp.floorKey);
        }
        // "Career Span" is a real, correct column in Career Totals mode
        // (a player's whole first-to-last-match range), but in
        // seasonLeaderboard mode each row is only ONE season - the value
        // becomes that season's own calendar-year bounds (e.g. "2022 -
        // 2023" for 22/23), a redundant, differently-formatted restatement
        // of the Season column sitting right next to it, and actively
        // mislabelled ("Career Span" implying a multi-season range that
        // isn't there). Hidden here rather than relabelled, since Season
        // already conveys the same fact more precisely.
        if (opts.seasonLeaderboard) hiddenKeys.add("Career Span");
        const keys = Object.keys(rows[0]).filter(key => !hiddenKeys.has(key));
        // Rank always leads, wherever it happens to sit in the source data.
        const rankIdx = keys.indexOf("Rank");
        if (rankIdx > 0) keys.unshift(keys.splice(rankIdx, 1)[0]);
        const dateLink = detectMatchDateLink(rows, opts);
        return keys.map(key => ({
            key,
            label: WCA.friendlyLabel(key),
            isLinked: !!LINK_KEYS[key],
            isDateLink: !!(dateLink && key === dateLink.dateKey),
            pairKey: dateLink ? dateLink.pairKey : null,
        }));
    }

    // Filter choices: numbers in number order, words ("Open", "OVERALL") ahead of them, everything else as text
    // ("2005/06" before "2006/07"). So batting position reads Open, 3, 4 ... 11 rather than 10, 11, 3 ... Open.
    function filterValueOrder(a, b) {
        const na = a !== "" && !isNaN(Number(a)), nb = b !== "" && !isNaN(Number(b));
        if (na && nb) return Number(a) - Number(b);
        if (na !== nb) return na ? 1 : -1;
        return a < b ? -1 : a > b ? 1 : 0;
    }

    /**
     * Mouse drag-to-scroll on a table's scroll box: press anywhere that isn't a link or control and drag to move the
     * table sideways and up / down (the box first; what it can't take scrolls the page). Touch screens already pan
     * natively, so only the mouse is handled. A drag of a few pixels or less is still a click (sorting, links), and a
     * real drag never sorts a column by accident.
     */
    function enableDragScroll(box) {
        let start = null, dragged = false;
        box.classList.add("wca-draggable");
        box.addEventListener("mousedown", e => {
            if (e.button !== 0 || e.target.closest("a, button, input, select, textarea, label")) return;
            start = { x: e.clientX, y: e.clientY, left: box.scrollLeft, top: box.scrollTop, pageY: window.scrollY };
            dragged = false;
        });
        window.addEventListener("mousemove", e => {
            if (!start) return;
            const dx = e.clientX - start.x, dy = e.clientY - start.y;
            if (!dragged && Math.abs(dx) + Math.abs(dy) < 6) return;
            if (!dragged) { dragged = true; box.classList.add("dragging"); }
            e.preventDefault();
            box.scrollLeft = start.left - dx;
            const wantTop = start.top - dy;
            box.scrollTop = wantTop;
            const rest = wantTop - box.scrollTop;            // beyond the box's own top / bottom: move the page
            window.scrollTo(window.scrollX, start.pageY + rest);
        });
        window.addEventListener("mouseup", () => {
            if (!start) return;
            start = null;
            box.classList.remove("dragging");
        });
        box.addEventListener("click", e => {                 // the click that ends a drag must not sort or follow
            if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; }
        }, true);
    }

    /** Parse a raw cell value into a value DataTables can sort numerically. */
    // Dates are stored "2018/02/10" (sorting and the date -> match lookup use that); tables show "10 Feb 2018".
    const DATE_RE = /^(\d{4})\/(\d{2})\/(\d{2})$/;
    const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    function niceDate(v) {
        const m = DATE_RE.exec(String(v || "").trim());
        return m ? `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` : v;
    }

    function sortValue(key, raw) {
        if (raw === null || raw === undefined) return null;
        const val = String(raw).trim();
        // "–" is how the player Matches tab writes "did not bat / bowl". Left as text, a single one turned the
        // whole column into a text sort (0, 1, 11, 115, 12 ...).
        if (val === "" || val === "-" || val === "–") return null;

        // Full dates ("2012/10/14") sort as one yyyymmdd number. Without this
        // they fell through to parseFloat() below, which reads only the
        // leading "2012" - so any Date column that wasn't a match link (e.g.
        // the Seasons match list) sorted by YEAR alone and left everything
        // inside a year in its original order, which is visibly wrong when
        // sorting a season's matches newest-first.
        const dm = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(val);
        if (dm) return Number(dm[1]) * 10000 + Number(dm[2]) * 100 + Number(dm[3]);

        // Bowling figures like "3/24", sort by wickets first, runs second.
        if (/^BBI$|Best.?Bowl|Figures|^Bowling$/i.test(key) && val.includes("/")) {
            const parts = val.split("/");
            if (parts.length === 2) {
                const w = parseInt(parts[0], 10), r = parseInt(parts[1], 10);
                if (!isNaN(w) && !isNaN(r)) return (w * 10000) - r;
            }
        }

        // Fielding like "2 ct, 1 st", sort by total dismissals.
        if (key === "Fielding" && /^\d+ (ct|st)(, \d+ (ct|st))*$/.test(val)) {
            return val.match(/\d+/g).reduce((sum, n) => sum + Number(n), 0);
        }

        // Not-out scores like "78*", sort fractionally above the plain score.
        if (val.includes("*")) {
            const num = parseFloat(val.replace("*", "").replace(/,/g, ""));
            if (!isNaN(num)) return num + 0.001;
        }

        const parsed = parseFloat(val.replace(/,/g, ""));
        return isNaN(parsed) ? val : parsed;
    }

    // Deliberately stricter than sortValue() below - sortValue reads a
    // leading run of digits off a string (parseFloat-style), which is
    // fine for clicking a column header to sort "23/24" or "2007 - 2026"
    // roughly chronologically, but wrong for deciding whether a column
    // is a genuine candidate for the "Minimum: X >= value" filter.
    // sortValue("Season", "23/24") = 23, so a lenient check would offer
    // Season as a filter column entirely by accident - "Minimum: Season
    // >= 10" doesn't mean anything close to what it looks like, and every
    // OVERALL-combined row would silently vanish (it can't be parsed at
    // all). Same failure hits Date, Career Span, and any "8-2"/"1ct, 4st"
    // -style combined-figure column not explicitly special-cased below.
    // Requiring the ENTIRE cleaned value to match, not just a prefix,
    // excludes all of those while still passing every genuine number
    // (including not-out asterisks, comma thousands-separators, and BBI
    // bowling figures, which are complete, self-contained transforms with
    // nothing left over afterward).
    function isFullyNumericValue(key, raw) {
        const val = String(raw).trim();
        if (val === "" || val === "-") return false;
        if (/(^BBI$|Best.?Bowl)/i.test(key) && val.includes("/")) {
            const parts = val.split("/");
            if (parts.length === 2 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) return true;
        }
        if (val.includes("*")) {
            return /^[+-]?\d+(\.\d+)?$/.test(val.replace(/\*/g, "").replace(/,/g, ""));
        }
        return /^[+-]?\d+(\.\d+)?$/.test(val.replace(/,/g, ""));
    }

    function isNumericColumn(key, rows) {
        if (LINK_KEYS[key]) return false;
        let numeric = 0, total = 0;
        for (const row of rows) {
            const v = row[key];
            if (v === null || v === undefined || v === "" || v === "-") continue;
            total += 1;
            if (isFullyNumericValue(key, v)) numeric += 1;
        }
        return total > 0 && numeric / total > 0.6;
    }

    /**
     * @param {HTMLElement} container - element to render into (its contents are replaced)
     * @param {Array<Object>} rows - flat array of row objects
     * @param {Object} [opts]
     * @param {string}  [opts.emptyMessage]        shown when rows is empty
     * @param {number}  [opts.pageLength=25]
     * @param {boolean} [opts.showStampColumns]     show Format/Season/Tier as visible columns (default false, filter-only)
     * @param {{col:string,dir:'asc'|'desc'}} [opts.defaultSort]
     * @param {string[]} [opts.lowerIsBetterCols]   columns where ascending is the "best first" direction (e.g. bowling Economy)
     * @param {boolean} [opts.enableThresholdFilter] adds a "column >= value" numeric filter control
     * @param {Array}   [opts.bandFilters]         [{key, label, values:[50,100,...]}]: milestone buttons, row passes if key >= the chosen value
     * @param {boolean} [opts.compact]              hide DataTables paging/search/info chrome, for short fixed tables
     * @param {boolean} [opts.noFilters]             suppress the filter line entirely (use when Format/Season/Tier
     *                                                is shown as a normal visible column instead, e.g. a table
     *                                                that's deliberately one row per format, where filtering to
     *                                                one row at a time would remove the point of the table)
     * @param {boolean} [opts.compact2col]            hide the header row, for genuine 2-column key/value tables
     *                                                (e.g. Metric/Value) where the header is pure decoration,
     *                                                since one column already names itself. Not for anything
     *                                                with 3+ meaningfully different columns.
     * @param {number}  [opts.topN]                  hard cap for "top N" leaderboards whose exported data is only
     *                                                guaranteed complete up to rank N per filter combination
     *                                                (records.html derives N from the manifest note, e.g. "Showing
     *                                                the top 25 for the selected filters."). When set, the table
     *                                                shows ONLY the first N rows that pass the active filters, ranked
     *                                                in file order (or by opts.defaultSort in seasonLeaderboard mode,
     *                                                where one file order can't rank across seasons), with no pager,
     *                                                page-length control or entry count. See refreshAllowed() below.
     */
    function render(container, rows, opts = {}) {
        ensureSortTypes();
        seq += 1;
        const tableId = `wcaTable${seq}`;

        // Tear down any previous table bound to this container properly
        // (fires DataTables' 'destroy' event, which cleans up the custom
        // search function below) before wiping its DOM.
        const prevDt = containerTables.get(container);
        if (prevDt) {
            try { prevDt.destroy(); } catch (e) { /* table DOM already gone */ }
            containerTables.delete(container);
        }
        container.innerHTML = "";

        // "By Season" mode: compare every individual player-season row
        // against every other, rather than the default "one row per
        // player, whole career" view. OVERALL rows are the career
        // aggregate, not a real season, so they'd misleadingly dominate
        // a stat-sorted list alongside genuine single-season figures -
        // excluded here, before the empty-rows check below, so a type
        // with no real per-season rows correctly falls to the empty
        // state rather than silently showing career totals unlabelled.
        if (opts.seasonLeaderboard && rows && rows.length) {
            rows = rows.filter(r => String(r.Season).toUpperCase() !== "OVERALL");
        }

        if (!rows || !rows.length) {
            const div = document.createElement("div");
            div.className = "wca-empty-state";
            div.textContent = opts.emptyMessage || "No data available for this selection.";
            container.appendChild(div);
            return null;
        }

        const stamp = WCA.detectStampColumns(rows);
        const cols = columnsFromRows(rows, stamp, opts);
        const lowerIsBetter = new Set(opts.lowerIsBetterCols || []);
        cols.forEach(c => {
            c.numericSort = !c.isLinked && !c.isDateLink && hasNumericSortData(c.key, rows);
            // Right-aligned only when every value is a plain quantity ("160",
            // "6,400", "53.33", "203*", or a "3/24" bowling figure). A date, a
            // "2007 - 2026" span or a "23/24" season sorts numerically too but
            // is a label, so it stays left-aligned like any other text.
            c.alignEnd = c.numericSort && !NO_GROUPING.test(c.key) &&
                rows.every(r => {
                    const v = r[c.key];
                    return v === null || v === undefined || v === "" || v === "-" || /^[+-]?[\d,.]+\*?$|^\d+\/\d+$/.test(String(v));
                });
        });

        // --- filter line: labeled Format / Season / Opposition Tier selects,
        // plus an optional "Minimum: <column> >= <value>" threshold filter.
        // Each segment is a real <select>, just styled to sit inline rather
        // than as a row of boxes, still fully functional/keyboard-accessible.
        const filterDefs = [];
        if (!opts.noFilters) {
            if (stamp.hasFormat) filterDefs.push({ key: "Format", label: "Format" });
            // Not offered in seasonLeaderboard mode - filtering to one
            // season would defeat the point of comparing every season
            // against every other at once.
            if (stamp.hasSeason && !opts.seasonLeaderboard) filterDefs.push({ key: "Season", label: "Season" });
            if (stamp.tierKey) {
                const tierLabel = WCA.friendlyLabel(stamp.tierKey);
                filterDefs.push({ key: stamp.tierKey, label: tierLabel });
            }
            if (stamp.milestoneKey) filterDefs.push({ key: stamp.milestoneKey, label: "Milestone" });
            if (stamp.floorKey) filterDefs.push({ key: stamp.floorKey, label: "Minimum Innings" });
        }

        // Excludes the column the table is already ranked by (see
        // records.html's thresholdExcludeCol) - offering "Minimum: X >=
        // value" on that same column is redundant when higher is better
        // and actively backwards when lower is better (it would surface
        // worse-and-worse entries as the bar is raised).
        // *_FilterOnly columns are never shown, but exist only to be filtered on (e.g. Wickets_FilterOnly
        // next to a "4/21" figures column), so they belong in the Minimum choices too.
        const filterOnlyCols = rows.length ? Object.keys(rows[0]).filter(k => k.endsWith("_FilterOnly"))
            .map(k => ({ key: k, label: WCA.friendlyLabel(k) })) : [];
        const numericCols = (opts.enableThresholdFilter && !opts.noFilters)
            ? cols.concat(filterOnlyCols).filter(c => c.key !== opts.thresholdExcludeCol && isNumericColumn(c.key, rows))
            : [];

        // A filterDef's column can exist in the schema (detectStampColumns
        // only checks the key is present) while every value for THIS
        // particular row set is blank (e.g. a short-career player whose
        // opposition breakdown has no Opposition Tier data for the
        // seasons/opponents involved) - drop those here, before building
        // any HTML, so filterDefs and the <select> elements that actually
        // end up in the DOM stay in lockstep. Previously this was only
        // checked when building the segment HTML (silently skipping via
        // `return null`), while the listener-wiring loop further down
        // still iterated the original, larger filterDefs - looking for a
        // <select> that was never created and throwing on .addEventListener,
        // which aborted every render() call still queued after this one.
        const filterValues = new Map();
        filterDefs.forEach(f => {
            const values = Array.from(new Set(rows.map(r => r[f.key]).filter(v => v !== undefined && v !== null && v !== "")));
            // Format/Season/Tier values are strings that happen to already
            // sort correctly as text ("2005/06" before "2006/07", etc.).
            // Milestone values ("500", "1000", "1500"...) don't - plain
            // string sort puts "1000" before "500" - so any filter column
            // whose values are ALL numeric sorts numerically instead.
            values.sort(filterValueOrder);
            filterValues.set(f.key, values);
        });
        const activeFilterDefs = filterDefs.filter(f => filterValues.get(f.key).length > 0);
        filterDefs.length = 0;
        filterDefs.push(...activeFilterDefs);

        // Each select's default is picked to actually agree with the ones
        // decided before it (Format, then Season, then Tier, then
        // Milestone) instead of independently defaulting to its own
        // globally-first value. Two independent "first values" can easily
        // describe a combination that matches zero rows - e.g. Format
        // defaults to OVERALL and Milestone's global-smallest value is 500,
        // but 500 only ever occurs on T20 rows, never OVERALL ones, so that
        // pairing opened on an empty table. Narrowing the candidate rows as
        // we go keeps every default combination non-empty by construction.
        const filterDefaults = new Map();
        let defaultScopeRows = rows;
        filterDefs.forEach(f => {
            const inScope = Array.from(new Set(defaultScopeRows.map(r => r[f.key]).filter(v => v !== undefined && v !== null && v !== "")));
            inScope.sort(filterValueOrder);
            const fallback = filterValues.get(f.key);
            const scoped = inScope.length ? inScope : fallback;
            const defaultVal = (f.key === "Format" && opts.defaultFormat && scoped.includes(opts.defaultFormat))
                ? opts.defaultFormat
                : (scoped.includes("OVERALL") ? "OVERALL" : scoped[0]);
            filterDefaults.set(f.key, defaultVal);
            defaultScopeRows = defaultScopeRows.filter(r => r[f.key] === defaultVal);
        });

        let filterLineHtml = "";
        const bands = (Array.isArray(opts.bandFilters) && !opts.noFilters) ? opts.bandFilters : [];
        const bandMin = new Map(bands.map(b => [b.key, b.values[0]]));
        if (filterDefs.length || numericCols.length || bands.length) {
            const segments = filterDefs.map(f => {
                const values = filterValues.get(f.key);
                // No blank "All X" option any more - OVERALL already exists
                // as a real, always-present value serving that same role,
                // so every filter always has a concrete value selected from
                // first render rather than an unfiltered/blank state.
                const defaultVal = filterDefaults.get(f.key);
                const options = values.map(v => `<option value="${WCA.escapeHtml(v)}" ${v === defaultVal ? "selected" : ""}>${WCA.escapeHtml(WCA.displayValue(v))}</option>`).join("");
                // The Opposition Tier filter gets an info icon explaining
                // "proxy" tiers (seasons with no official division use a
                // standings-based stand-in), every *_Opposition_Tier
                // column means the same thing, so this applies whenever
                // f.key is a tier column, not just one specific file.
                const isTier = /_Opposition_Tier$/.test(f.key);
                const tooltip = isTier
                    ? ` <i class="bi bi-info-circle-fill wca-info-icon" data-bs-toggle="tooltip" data-bs-placement="top"
                           title="For some seasons, official divisions did not exist. Selecting Div 1 or Div 2 applies a &#39;Proxy Opposition Tier&#39; based on end-of-season standings. This can be used to distinguish the standard of opposition rather than the official competition structure. See the About page for more information."></i>`
                    : "";
                // opts.filterButtons: a filter with at most four choices (Format, Opposition Tier) shows as a row of
                // buttons; the <select> stays (hidden) and remains the one source of truth, so everything that
                // reads or listens to it works unchanged.
                if (opts.filterButtons && values.length <= 4) {
                    const order = v => f.key === "Format" ? ["List A", "T20", "OVERALL"].indexOf(v) : (v === "OVERALL" ? -1 : 0);
                    const shown = values.slice().sort((a, b) => order(a) - order(b));
                    const label = v => v === "OVERALL" ? (f.key === "Format" ? "Both" : "All") : (/bio-bubble/i.test(v) ? "No division" : v);
                    const buttons = shown.map(v => `<button type="button" class="wca-seg-btn${v === defaultVal ? " active" : ""}" data-col-key="${f.key}" data-value="${WCA.escapeHtml(v)}" aria-pressed="${v === defaultVal}" title="${WCA.escapeHtml(WCA.displayValue(v))}">${WCA.escapeHtml(label(v))}</button>`).join("");
                    return `<span class="wca-filter-label">${WCA.escapeHtml(f.label)}${tooltip}:</span>
                        <span class="wca-seg" role="group" aria-label="${WCA.escapeHtml(f.label)}">${buttons}</span>
                        <select class="wca-filter-select" data-col-key="${f.key}" aria-hidden="true" tabindex="-1" hidden>${options}</select>`;
                }
                return `<span class="wca-filter-label">${WCA.escapeHtml(f.label)}${tooltip}:</span>
                    <select class="wca-inline-select wca-filter-select" data-col-key="${f.key}" aria-label="${WCA.escapeHtml(f.label)}">
                        ${options}
                    </select>`;
            }).filter(Boolean);

            // opts.bandFilters: milestone choices such as Runs 50+ / 100+ / 150+ / 200+, each a ">= value" filter
            bands.forEach(b => {
                const buttons = b.values.map((v, i) => `<button type="button" class="wca-seg-btn wca-band-btn${i === 0 ? " active" : ""}" data-band-key="${b.key}" data-min="${v}" aria-pressed="${i === 0}">${v}+</button>`).join("");
                segments.push(`<span class="wca-filter-label">${WCA.escapeHtml(b.label)}:</span>
                    <span class="wca-seg" role="group" aria-label="${WCA.escapeHtml(b.label)}">${buttons}</span>`);
            });

            if (numericCols.length) {
                segments.push(`<span class="wca-filter-label">Minimum:</span>
                    <select class="wca-inline-select" id="${tableId}ThresholdCol" aria-label="Filter column">
                    <option value="">None</option>
                    ${numericCols.map(c => `<option value="${c.key}">${WCA.escapeHtml(c.label)}</option>`).join("")}
                </select>
                <span class="wca-filter-line-op">&ge;</span>
                <input type="number" class="wca-inline-number" id="${tableId}ThresholdVal" placeholder="value" aria-label="Minimum value">`);
            }

            // each label stays on one line with its control, so a wrap never splits "Opposition Tier" from its choices
            filterLineHtml = `<p class="wca-filter-line">${segments.map(x => `<span class="wca-filter-item">${x}</span>`).join(" <span class=\"wca-filter-line-sep\">·</span> ")}</p>`;
        }

        // Records tables backed by trim_to_necessary_rows (consolidate.py)
        // are only PROVEN correct up to rank N (25) of whatever filter
        // combination is active - rows beyond that are a gap-riddled
        // leftover kept for OTHER filter combinations, not a real rank N+1
        // leaderboard. Such tables opt in with opts.topN, which does two
        // things together, in one place, so one can't be switched on without
        // the other:
        //   1. the pager, "Show N" length control and "Showing x of y
        //      entries" count are removed (the count would be a number of
        //      leftover rows, not of real qualifying records), and
        //   2. the rows themselves are capped to the first N that pass the
        //      active filters (refreshAllowed() below) BEFORE any user
        //      sorting - capping only what is shown on page 1 would still let
        //      a click on another column header pull leftover rows into view.
        // This used to be a boolean (hardCapTopN) that nothing ever passed,
        // so every Records table showed a pager and a page 2 of wrong ranks.
        // It is a separate, explicit opt (not inferred from
        // enableThresholdFilter) because Archive also uses the threshold
        // filter but its data is uncapped and safe to page through in full.
        const topN = (Number.isInteger(opts.topN) && opts.topN > 0 && !opts.noFilters) ? opts.topN : null;

        const dtDom = opts.compact
            ? "t"
            : topN
                ? "<'d-flex flex-wrap justify-content-between align-items-center mb-3'f>rt"
                : "<'d-flex flex-wrap justify-content-between align-items-center mb-3'lf>rt<'d-flex flex-wrap justify-content-between align-items-center mt-2'ip>";

        // A long table that is also wider than the page scrolls inside its own box on desktop, with the header kept
        // in view, so the sideways scroll bar sits at the bottom of the screen instead of 50 rows down.
        const tallTable = !opts.compact && (topN ? topN > 15 : (opts.pageLength || 25) > 15);
        container.innerHTML = `
        <div class="wca-table-container">
            ${filterLineHtml}
            <div class="wca-scroll-wrap${tallTable ? " wca-scroll-tall" : ""}">
            <div class="table-responsive">
                <table id="${tableId}" class="table table-striped table-hover wca-datatable ${opts.compact2col ? "wca-no-header" : ""}" style="width:100%">
                    <thead>
                        <tr>${cols.map(c => `<th>${WCA.escapeHtml(c.label)}</th>`).join("")}</tr>
                    </thead>
                </table>
            </div>
            <div class="wca-scroll-fade" aria-hidden="true"></div>
            </div>
        </div>`;

        // Only the Opposition Tier filter carries a tooltip icon, but this
        // stays generic, bootstrap.bundle.min.js isn't loaded on every
        // page that calls WCA_TABLE.render, so guard rather than assume.
        if (typeof bootstrap !== "undefined" && bootstrap.Tooltip) {
            container.querySelectorAll('[data-bs-toggle="tooltip"]').forEach(el => new bootstrap.Tooltip(el));
        }

        const pageLength = topN ? topN : (opts.pageLength || (opts.compact ? rows.length : 25));

        // Speed: DataTables only gets the rows of the view on screen (the default filters' rows here, the chosen ones in
        // applyCustomFilter below), not every season and tier at once: the archive files hold 15,000 to 48,000 rows for the
        // 2,000 or so one view needs. Not for topN tables, whose cap works on row indexes in the whole file.
        const viewOnly = !topN && filterDefs.length > 0;
        const dt = $(`#${tableId}`).DataTable({
            data: viewOnly
                ? defaultScopeRows.filter(r => [...bandMin].every(([k, min]) => { const v = sortValue(k, r[k]); return typeof v === "number" && v >= min; }))
                : rows,
            deferRender: true,   // build a row's HTML when its page is first shown, not for every row up front
            columns: cols.map(c => ({
                // DataTables treats an unescaped "." in a data path as a
                // nested-property separator (row["a"]["b"] for "a.b"), not
                // a literal character - a key like "No-Results/Aban." would
                // otherwise throw "Requested unknown parameter". Escaping
                // protects any current or future column name containing a
                // literal dot, not just this one.
                data: c.key.replace(/\./g, "\\."),
                // Numeric columns sort via the blanks-last hook registered in
                // ensureSortTypes(); everything else keeps DataTables' own
                // type detection (string, etc.).
                type: c.numericSort ? "num" : undefined,
                orderDataType: c.numericSort ? "wca-blanks-last" : undefined,
                // Quantities right-aligned so digits line up (with tabular
                // figures, see .wca-datatable in site.css). Labels that merely
                // sort numerically (a "2007 - 2026" span, a "23/24" season)
                // read as text, so they stay left-aligned like other text.
                // dates ("10 Feb 2018") are short and never wrap, so they don't get the 150px wrap-text minimum
                className: c.isDateLink ? "text-nowrap" : c.isLinked ? "wrap-text" : (c.alignEnd ? "text-end" : ""),
                orderSequence: (c.isLinked || c.isDateLink) ? ["asc", "desc"] : (lowerIsBetter.has(c.key) ? ["asc", "desc"] : ["desc", "asc"]),
                // Full row (3rd arg) is needed for isDateLink, the link
                // target depends on this row's Opposition/Opponent value
                // alongside this cell's own Date value, not the cell alone.
                render: function (data, dtType, row) {
                    if (dtType === "display") {
                        if (c.isDateLink) {
                            const slug = opts.matchDateLink && opts.matchDateLink.index
                                ? opts.matchDateLink.index[`${data}|${row[c.pairKey]}`]
                                : null;
                            if (data === null || data === undefined || data === "") return "-";
                            // the lookup uses the stored "2018/02/10"; only what's shown changes
                            return slug
                                ? `<a class="wca-entity-link" href="${WCA.matchUrl(slug)}">${WCA.escapeHtml(niceDate(data))}</a>`
                                : WCA.escapeHtml(niceDate(data)); // miss, plain text, never a dead link
                        }
                        if (c.isLinked) return WCA.renderCell(c.key, data);
                        if (data === null || data === undefined || data === "") return "-";
                        if (DATE_RE.test(String(data))) return WCA.escapeHtml(niceDate(data));
                        return c.numericSort ? groupThousands(c.key, data) : WCA.escapeHtml(data);
                    }
                    if (dtType === "sort" || dtType === "type") {
                        return (c.isLinked || c.isDateLink) ? String(data || "") : sortValue(c.key, data);
                    }
                    return data;
                },
            })),
            paging: !opts.compact,
            ordering: !opts.compact2col,
            searching: true, // must stay on even in compact mode, it gates the whole
                              // custom-filter pipeline (Format/Season/threshold), not just
                              // the visible search box, which is hidden via the dom string instead
            info: !opts.compact && !topN,
            pageLength: pageLength,
            lengthMenu: topN ? undefined : [25, 50, 100, 500],
            order: (() => {
                if (!opts.defaultSort) return [];
                const idx = cols.findIndex(c => c.key === opts.defaultSort.col);
                return idx === -1 ? [] : [[idx, opts.defaultSort.dir || "desc"]];
            })(),
            dom: dtDom,
            language: {
                // Default DataTables behaviour appends "(filtered from N
                // total entries)" whenever a filter reduces the row count;
                // that's an internal detail (how big the raw dataset is
                // before filtering), not something a visitor needs to know.
                infoFiltered: "",
                // a viewOnly table is simply empty when nothing passes the filters: same words as a filtered one
                emptyTable: "No matching records found",
            },
        });

        // Only show pagination controls once there's genuinely more than one
        // page of DISPLAYED data - not raw dataset size (a "top 25 per
        // Format/Season/Tier" record file can easily total more than 25 rows
        // across every combination stacked together, even though the default
        // OVERALL filter only ever shows <=25 at once). Recalculated on
        // every draw, so switching to a filter combination that genuinely
        // has more rows (or fewer) correctly shows/hides pagination to match
        // what's actually on screen, not what's sitting in memory.
        function updatePaginationVisibility() {
            const info = dt.page.info();
            const wrapper = container.querySelector(".dataTables_paginate");
            if (wrapper) wrapper.style.display = info.recordsDisplay > info.length ? "" : "none";
        }
        dt.on("draw", updatePaginationVisibility);
        updatePaginationVisibility(); // reflect the constructor's own initial draw, which happened before this listener existed

        // wire Format/Season/Tier dropdowns to DataTables' column search (against the
        // underlying row data, even though the column itself may be hidden)
        filterDefs.forEach(f => {
            const select = container.querySelector(`.wca-filter-select[data-col-key="${f.key}"]`);
            select.addEventListener("change", applyCustomFilter);
        });
        container.querySelectorAll(".wca-band-btn").forEach(btn => btn.addEventListener("click", () => {
            const key = btn.dataset.bandKey;
            bandMin.set(key, parseFloat(btn.dataset.min));
            container.querySelectorAll(`.wca-band-btn[data-band-key="${key}"]`).forEach(b => {
                const on = b === btn;
                b.classList.toggle("active", on);
                b.setAttribute("aria-pressed", on);
            });
            applyCustomFilter();
        }));
        container.querySelectorAll(".wca-seg-btn[data-col-key]").forEach(btn => btn.addEventListener("click", () => {
            const key = btn.dataset.colKey;
            const select = container.querySelector(`.wca-filter-select[data-col-key="${key}"]`);
            if (!select || select.value === btn.dataset.value) return;
            select.value = btn.dataset.value;
            container.querySelectorAll(`.wca-seg-btn[data-col-key="${key}"]`).forEach(b => {
                const on = b === btn;
                b.classList.toggle("active", on);
                b.setAttribute("aria-pressed", on);
            });
            select.dispatchEvent(new Event("change"));
        }));

        // numeric threshold filter, plugged into DataTables' custom search API
        const thresholdColSel = document.getElementById(`${tableId}ThresholdCol`);
        const thresholdValInput = document.getElementById(`${tableId}ThresholdVal`);
        if (thresholdColSel) thresholdColSel.addEventListener("change", applyCustomFilter);
        if (thresholdValInput) thresholdValInput.addEventListener("keyup", applyCustomFilter);

        // Does this row satisfy the Format/Season/Tier selects and the
        // Minimum filter? (Pure predicate - no cap applied here.)
        function rowPasses(rowData) {
            for (const f of filterDefs) {
                const select = container.querySelector(`.wca-filter-select[data-col-key="${f.key}"]`);
                if (select && select.value && rowData[f.key] !== select.value) return false;
            }
            for (const [key, min] of bandMin) {
                const val = sortValue(key, rowData[key]);
                if (typeof val !== "number" || val < min) return false;
            }
            if (thresholdColSel && thresholdColSel.value && thresholdValInput.value !== "") {
                const min = parseFloat(thresholdValInput.value);
                const raw = rowData[thresholdColSel.value];
                const val = sortValue(thresholdColSel.value, raw);
                if (typeof val !== "number" || isNaN(min) || val < min) return false;
            }
            return true;
        }

        // topN tables only: the DataTables row indexes allowed to show. Built
        // from the ORIGINAL rows (index i === rows[i], the order they were
        // handed to DataTables), never from DataTables' own pass order, which
        // follows the current sort and would make "the first N" depend on
        // whichever column was last clicked.
        //   - Normal case: the first N passing rows in file order - the file
        //     is already ranked within each Format/Season/Tier combination
        //     (verified for every capped Records type).
        //   - seasonLeaderboard: the file holds one ranked block PER SEASON,
        //     so file order can't rank across seasons - rank by the caller's
        //     defaultSort column instead (blanks last, ties keep file order).
        let allowed = null;
        // opts.previewRows (topN tables only): show the first few, with a "Show all N" button under the table
        const previewRows = (topN && Number.isInteger(opts.previewRows) && opts.previewRows < topN) ? opts.previewRows : null;
        let expanded = false;
        let moreBtn = null;
        if (previewRows) {
            moreBtn = document.createElement("button");
            moreBtn.type = "button";
            moreBtn.className = "wca-show-all";
            container.appendChild(moreBtn);
            moreBtn.addEventListener("click", () => { expanded = true; applyCustomFilter(); });
        }
        const rankCol = (opts.seasonLeaderboard && opts.defaultSort) ? opts.defaultSort.col : null;
        const rankAsc = !!(opts.defaultSort && opts.defaultSort.dir === "asc");
        if (topN && opts.seasonLeaderboard && !rankCol) {
            console.warn("WCA_TABLE: topN + seasonLeaderboard needs opts.defaultSort to rank across seasons");
        }
        function refreshAllowed() {
            if (!topN) return;
            let idx = [];
            for (let i = 0; i < rows.length; i++) if (rowPasses(rows[i])) idx.push(i);
            if (rankCol) {
                const val = i => sortValue(rankCol, rows[i][rankCol]);
                idx = idx.map(i => ({ i, v: val(i) })).sort((a, b) => {
                    const aBlank = typeof a.v !== "number", bBlank = typeof b.v !== "number";
                    if (aBlank || bBlank) return aBlank && bBlank ? 0 : (aBlank ? 1 : -1);
                    return rankAsc ? a.v - b.v : b.v - a.v;
                }).map(o => o.i);
            }
            const cap = (previewRows && !expanded) ? Math.min(previewRows, topN) : topN;
            allowed = new Set(idx.slice(0, cap));
            if (moreBtn) {
                const total = Math.min(idx.length, topN);
                moreBtn.hidden = expanded || total <= cap;
                moreBtn.textContent = `Show all ${total}`;
            }
        }

        const customFilterFn = function (settings, searchData, dataIndex, rowData) {
            if (settings.nTable !== dt.table().node()) return true; // don't affect other tables on the page
            if (viewOnly) return true; // it only holds rows that pass already
            return allowed ? allowed.has(dataIndex) : rowPasses(rowData);
        };
        $.fn.dataTable.ext.search.push(customFilterFn);

        // The initial draw during $().DataTable() above ran BEFORE this
        // search function existed, so it always showed every row regardless
        // of any pre-selected filter default (e.g. OVERALL). Redraw
        // once now that the search function is actually registered.
        if (!viewOnly) {
            refreshAllowed();
            dt.draw();
        }

        function applyCustomFilter() {
            if (viewOnly) {
                dt.clear();
                dt.rows.add(rows.filter(rowPasses));
                dt.columns.adjust();
            } else {
                refreshAllowed();
            }
            dt.draw();
        }

        // clean up this table's custom search function when the container is
        // re-rendered (caller calls render() again), otherwise filters from
        // stale tables silently keep affecting new ones.
        dt.on("destroy", () => {
            const i = $.fn.dataTable.ext.search.indexOf(customFilterFn);
            if (i !== -1) $.fn.dataTable.ext.search.splice(i, 1);
        });

        // A table wider than the screen scrolls sideways (first column pinned, see site.css); a fade on the
        // right edge shows there is more, and goes once the last column is in view.
        const scroller = container.querySelector(".table-responsive");
        const fade = container.querySelector(".wca-scroll-fade");
        if (scroller && fade) {
            const updateFade = () => {
                const more = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 4;
                fade.classList.toggle("on", more);
            };
            scroller.addEventListener("scroll", updateFade, { passive: true });
            window.addEventListener("resize", updateFade);
            dt.on("draw", updateFade);
            updateFade();
        }
        if (scroller) enableDragScroll(scroller);

        containerTables.set(container, dt);

        return dt;
    }

    /** Strip a key from every row, used to drop a redundant Format column once a table's already been filtered/split by format. */
    function omitKey(rows, key) {
        return rows.map(r => {
            const copy = { ...r };
            delete copy[key];
            return copy;
        });
    }

    /**
     * A table that defaults to showing only Format: "List A" rows, with a
     * small toggle to switch format if more than one is present in the
     * data, used anywhere a table would otherwise be cluttered by showing
     * every format's rows interleaved (opposition/venue breakdowns, team
     * leaderboards). For tables with few enough rows that seeing every
     * format side-by-side is actually useful (e.g. a 2-row "career span"
     * table), render with { showStampColumns: true, noFilters: true }
     * instead, this helper is for the "too many rows to interleave" case.
     *
     * @param {HTMLElement} container
     * @param {string|null} title - subtable heading, or null for none
     * @param {Array<Object>} rows - must include a "Format" key
     * @param {Object} [tableOpts] - forwarded to render() for the inner table (e.g. compact)
     */
    function renderFormatToggleTable(container, title, rows, tableOpts = {}) {
        if (!rows || !rows.length) return;
        const formats = sortFormats(Array.from(new Set(rows.map(r => r.Format).filter(Boolean))));

        if (title) {
            const heading = document.createElement("div");
            heading.className = "wca-subtable-title";
            heading.textContent = title;
            container.appendChild(heading);
        }

        if (formats.length <= 1) {
            const tableRoot = document.createElement("div");
            container.appendChild(tableRoot);
            render(tableRoot, formats.length ? omitKey(rows, "Format") : rows, tableOpts);
            return;
        }

        let current = formats.includes("List A") ? "List A" : formats[0];

        const toggle = document.createElement("div");
        toggle.className = "wca-format-toggle";
        formats.forEach(fmt => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = fmt;
            btn.className = fmt === current ? "active" : "";
            btn.addEventListener("click", () => {
                current = fmt;
                [...toggle.children].forEach(b => b.classList.toggle("active", b === btn));
                draw();
            });
            toggle.appendChild(btn);
        });
        container.appendChild(toggle);

        const tableRoot = document.createElement("div");
        container.appendChild(tableRoot);

        function draw() {
            render(tableRoot, omitKey(rows.filter(r => r.Format === current), "Format"), tableOpts);
        }
        draw();
    }

    /**
     * Like renderFormatToggleTable, but each format's view also gets a
     * Table / Chart switch. This file stays chart-library-agnostic - it
     * doesn't draw the chart itself, it just calls chartOpts.render(el,
     * rows) with the same filtered/Format-stripped rows the table would
     * have gotten, and lets the caller (player.html, in Chart.js or
     * whatever) decide what a "correct" chart looks like for that data.
     * That decision (which metric is the Y axis, bar vs line, etc.) is
     * inherently page-specific in a way column-inference isn't, so it
     * doesn't belong in this generic renderer.
     *
     * Falls back to table-only (no switch shown at all) when chartOpts is
     * omitted, or when a given format's row count is below chartOpts.minRows
     * - a switch offering a "chart" of one point isn't a real option, and
     * silently hiding it beats showing a button that leads nowhere useful.
     *
     * @param {HTMLElement} container
     * @param {string|null} title - subtable heading, or null for none
     * @param {Array<Object>} rows - must include a "Format" key
     * @param {Object} [tableOpts] - forwarded to render() for the table view
     * @param {Object} [chartOpts]
     * @param {(container: HTMLElement, rows: Array<Object>) => void} chartOpts.render
     *        Draws a chart into `container` for the given (already
     *        Format-filtered, Format-key-stripped) rows. Called fresh on
     *        every format switch and every switch into Chart view - not
     *        expected to manage its own destroy/init lifecycle across
     *        calls, same as WCA_TABLE.render's own contract.
     * @param {number} [chartOpts.minRows=2] - below this many rows for the
     *        currently selected format, Chart view isn't offered for it.
     * @param {string} [chartOpts.defaultView='table'] - which view opens
     *        first, before the person has touched the Table/Chart switch.
     *        Pass 'chart' for any trend-across-rows table (career-by-season,
     *        career-by-innings, etc.) where the shape of the trend is the
     *        actual point and the row-by-row table is the secondary,
     *        look-something-up view - draw() below still falls back to
     *        'table' regardless of this if canChart() says no (too few
     *        rows, or chartOpts omitted entirely), same as a manual
     *        switch-into-Chart would.
     */
    function renderChartableTable(container, title, rows, tableOpts = {}, chartOpts = null) {
        if (!rows || !rows.length) return;
        const formats = sortFormats(Array.from(new Set(rows.map(r => r.Format).filter(Boolean))));

        if (title) {
            const heading = document.createElement("div");
            heading.className = "wca-subtable-title";
            heading.textContent = title;
            container.appendChild(heading);
        }

        const toggleRow = document.createElement("div");
        toggleRow.className = "wca-toggle-row";

        let currentFormat = formats.includes("List A") ? "List A" : (formats[0] || null);
        const formatToggle = document.createElement("div");
        if (formats.length > 1) {
            formatToggle.className = "wca-format-toggle";
            formats.forEach(fmt => {
                const btn = document.createElement("button");
                btn.type = "button";
                // displayValue turns the literal "OVERALL" data value into
                // "Overall" for display, same convention the Records page's
                // own Format filter already uses (see table-render.js's
                // main render() options builder) - shown here as raw fmt
                // previously, which would've rendered an all-caps "OVERALL"
                // button next to naturally-cased "List A"/"T20" ones.
                btn.textContent = WCA.displayValue(fmt);
                btn.className = fmt === currentFormat ? "active" : "";
                btn.addEventListener("click", () => {
                    currentFormat = fmt;
                    [...formatToggle.children].forEach(b => b.classList.toggle("active", b === btn));
                    draw(); // format switch can change whether Chart is even offered - see canChart()
                });
                formatToggle.appendChild(btn);
            });
            toggleRow.appendChild(formatToggle);
        }

        const minRows = (chartOpts && chartOpts.minRows) || 2;
        const viewToggle = document.createElement("div");
        viewToggle.className = "wca-format-toggle wca-view-toggle";
        let currentView = (chartOpts && chartOpts.defaultView) || "table";
        toggleRow.appendChild(viewToggle);
        container.appendChild(toggleRow);

        const contentRoot = document.createElement("div");
        container.appendChild(contentRoot);

        function currentRows() {
            const subset = currentFormat ? rows.filter(r => r.Format === currentFormat) : rows;
            return omitKey(subset, "Format");
        }

        function canChart() {
            return !!(chartOpts && chartOpts.render) && currentRows().length >= minRows;
        }

        function buildViewToggle() {
            viewToggle.innerHTML = "";
            if (!canChart()) return; // no real chart option for this format - don't show a switch that leads nowhere
            ["Table", "Chart"].forEach(label => {
                const view = label.toLowerCase();
                const btn = document.createElement("button");
                btn.type = "button";
                btn.textContent = label;
                btn.className = currentView === view ? "active" : "";
                btn.addEventListener("click", () => {
                    currentView = view;
                    [...viewToggle.children].forEach(b => b.classList.toggle("active", b === btn));
                    drawContent();
                });
                viewToggle.appendChild(btn);
            });
        }

        function drawContent() {
            contentRoot.innerHTML = "";
            const rowsNow = currentRows();
            if (currentView === "chart" && canChart()) {
                chartOpts.render(contentRoot, rowsNow);
            } else {
                render(contentRoot, rowsNow, tableOpts);
            }
        }

        function draw() {
            if (!canChart()) currentView = "table"; // e.g. switched to a format with too few seasons to chart
            buildViewToggle();
            drawContent();
        }

        draw();
    }

    /**
     * Splits rows into one table per distinct value of splitKey (e.g. "Most
     * Runs" / "Most Wickets" / "Most Catches" all interleaved under one
     * "Type" or "Record" column), each resulting table also gets the
     * List-A-default format toggle via renderFormatToggleTable, since a
     * record type can still span multiple formats within its own group.
     * Use this for any section where a column names WHICH record a row
     * belongs to, rather than every row being the same kind of thing.
     *
     * @param {HTMLElement} container
     * @param {Array<Object>} rows
     * @param {string} splitKey - column name identifying which record type a row is (e.g. "Record", "Type")
     * @param {Object} [tableOpts] - forwarded to the inner table render (e.g. compact)
     */
    // Preferred lead-in order for record-type groups, batting, bowling,
    // fielding, general, roughly. Anything not in this list falls back to
    // alphabetical, after the prioritized ones.
    const GROUP_PRIORITY = ["Most Runs", "Most Wickets", "Most Catches", "Most Matches"];

    function renderRecordGroups(container, rows, splitKey, tableOpts = {}) {
        if (!rows || !rows.length) return;
        const groups = Array.from(new Set(rows.map(r => r[splitKey]).filter(Boolean)));
        groups.sort((a, b) => {
            const ia = GROUP_PRIORITY.indexOf(a);
            const ib = GROUP_PRIORITY.indexOf(b);
            if (ia !== -1 || ib !== -1) {
                if (ia === -1) return 1;
                if (ib === -1) return -1;
                return ia - ib;
            }
            return a.localeCompare(b);
        });
        groups.forEach(groupVal => {
            const subset = omitKey(rows.filter(r => r[splitKey] === groupVal), splitKey);
            renderFormatToggleTable(container, groupVal, subset, tableOpts);
        });
    }

    return { render, columnsFromRows, sortValue, omitKey, renderFormatToggleTable, renderChartableTable, renderRecordGroups };
})();
