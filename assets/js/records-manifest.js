/* ==========================================================================
   Records page manifest: the ONE place record types get their label, note,
   grouping and qualifier. Edit this file directly (it used to be generated
   from WCA_Dataset_Template.xlsx; that spreadsheet was retired on
   28 Nov 2026 and is no longer read by anything).

   One entry per record-type JSON under data/records/<section>/json/. The
   data itself comes from the pipeline (gen_records.py / record_specs.yaml,
   gen_debuts.py, gen_extra_records.py); when a generator gains a new type,
   add its {file,label,...} here too - this list is not derived at runtime.
   The cap on a "top N" table is read from the note ("Top 25
   ..."), so changing that wording changes the cap.

   `qualifier` is structured, not a flat string, so the Records page can
   show only the branch that's actually relevant to the Format/Season
   currently selected in the table's own filter row, rather than dumping
   every branch at once:
     - unit: what the number counts (innings, runs, wickets, etc.)
     - seasonal: the per-season bar, a flat number, or {"List A":x,"T20":y}
     - allTime: the all-time/career bar, same shape as seasonal, or null
       if there's no separate all-time bar (the seasonal number always
       applies, e.g. single-innings records with no career variant)
     - innings: true if this is inherently a single-innings record, so the
       display always says "in the innings" rather than "per season"/"all-time"
   qualifier: null = no minimum applied, every player/team/performance
   on record is eligible. The numbers must agree with the thresholds the
   pipeline applies in record_specs.yaml.

   `grain` ("career" or "innings") is a separate, independent field, not
   derived from `qualifier.innings` above, since plenty of types with no
   qualifier at all (Fastest_50, Most_5Wickets, 50Plus_Scores, ...) are
   still clearly one grain or the other. It only exists on types where a
   section actually mixes both grains (batting/bowling/fielding/team) so
   the Records page can split the type list into "Career" and "Innings"
   groups instead of one undifferentiated wall of pills. Sections that are
   already single-grain (misc, partnerships, doubles) skip it entirely,
   since grouping a homogeneous list into one labeled group adds a heading
   with nothing to contrast it against.

   Units for the qualifier numbers: overs bowled at the season/career grain
   (e.g. Best_Economy), balls bowled at the single-innings grain (e.g.
   Best_Inns_Economy).

   `noThresholdFilter: true` opts a type out of the Records page's
   "Minimum: <column> >= value" filter even though enableThresholdFilter is
   on site-wide. Only correct for a type whose rows are each a single
   search-selected best/worst point (currently: Peak_Batting_Average,
   Best_Career_Bowling_Average) rather than a complete aggregate - raising
   the bar on a search-selected row doesn't re-run the search, it just
   hides the row once its own fixed value falls short, even when a real,
   later point in that player's career would still qualify. Most types
   don't need this: their rows stay true at any threshold.
   ========================================================================== */

const WCA_RECORD_SECTIONS = {
    batting: {
        label: "Batting",
        icon: "bi-bar-chart-fill",
        types: [
            { file: "Most_Runs", grain: "career", label: "Most Runs", sortCol: "Runs", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Runs_Milestones", grain: "career", label: "Fastest to Run Milestones", sortCol: "Innings", lowerIsBetter: true,
              qualifier: null,
              note: "Showing every player to reach the selected runs milestone, fewest innings first. Milestones step every 1000 runs in List A and Overall, every 500 runs in T20." },
            { file: "Shortest_Runs_Span", grain: "career", label: "Fastest Run Streak", sortCol: "Innings", lowerIsBetter: true,
              qualifier: null,
              note: "Fewest consecutive innings to reach 1000 runs (500 in T20), starting anywhere in a career. Showing each player's single best streak." },
            { file: "Batting_Average", grain: "career", label: "Batting Average", sortCol: "Batting Average",
              qualifier: { unit: "innings", seasonal: { "List A": 5, "T20": 3 }, allTime: 20 },
              note: "Top 25 for the selected filters." },
            { file: "Peak_Batting_Average", grain: "career", label: "Peak Batting Average", sortCol: "Batting Average",
              qualifier: null,
              // Each row is the ONE cumulative-average point a player's
              // career ever peaked at - not a complete aggregate like its
              // neighbours on this page. A "Minimum: Innings >= X" filter
              // can't safely narrow this the way it can for e.g. Most_Runs:
              // raising X doesn't re-run the peak-search with that floor,
              // it just checks the single already-selected row against X
              // and hides her if her peak happened before reaching it -
              // even when a real, later, still-qualifying peak exists in
              // her career that was simply never written to this file.
              // trim_to_necessary_rows (consolidate.py) doesn't fix this
              // either, since it trims complete aggregates, not searches -
              // there's nothing here to safely trim TO. Needs pre-computed
              // floor variants (a discrete pick, not a free-value filter)
              // before this can turn on; don't flip it on without that.
              noThresholdFilter: true,
              note: "Showing each player's single best peak at the selected Minimum Innings floor." },
            { file: "Highest_Score", grain: "innings", label: "Highest Individual Score",
              qualifier: { unit: "runs", seasonal: { "List A": 100, "T20": 50 }, allTime: { "List A": 150, "T20": 50 }, innings: true },
              note: "Top 25 for the selected filters." },
            { file: "Most_NotOuts", grain: "career", label: "Most Unbeaten Innings", sortCol: "Not Outs", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Batting_StrikeRate", grain: "career", label: "Batting Strike-rate", sortCol: "Batting Strike-rate",
              qualifier: { unit: "balls faced", seasonal: { "List A": 100, "T20": 50 }, allTime: 250 },
              note: "Top 25 for the selected filters." },
            { file: "50Plus_Scores", grain: "career", label: "50+ Scores", sortCol: "50+ Scores", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "100Plus_Scores", grain: "career", label: "100+ Scores", sortCol: "100+ Scores", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "200Plus_Scores", grain: "career", label: "200+ Scores", sortCol: "200+ Scores", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_Fours", grain: "career", label: "Most Fours", sortCol: "Fours", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_Sixes", grain: "career", label: "Most Sixes", sortCol: "Sixes", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_Ducks", grain: "career", label: "Most Ducks", sortCol: "Ducks", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_GoldenDucks", grain: "career", label: "Most Golden Ducks", sortCol: "Golden Ducks", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Consecutive_50s", grain: "career", label: "Most Consecutive 50s", sortCol: "Innings", qualifier: null,
              note: "Top 25 for the selected filters. Innings of 50 or more in a row; a match where she did not bat does not break the run. Overall counts both formats together, in date order." },
            { file: "Consecutive_Ducks", grain: "career", label: "Most Consecutive Ducks", sortCol: "Innings", qualifier: null,
              note: "Top 25 for the selected filters. Dismissals for 0 in a row; a match where she did not bat does not break the run. Overall counts both formats together, in date order." },
            { file: "Best_BoundaryCareer", grain: "career", label: "Best Batting Boundary %", sortCol: "Boundary %",
              qualifier: { unit: "runs", seasonal: { "List A": 100, "T20": 50 }, allTime: 250 },
              note: "Top 25 for the selected filters." },
            { file: "Innings_Bat_SR", grain: "innings", label: "Highest Innings Strike-Rate",
              qualifier: { unit: "runs", seasonal: { "List A": 30, "T20": 20 }, allTime: null, innings: true },
              note: "Top 25 for the selected filters, where balls-faced data is recorded." },
            { file: "Innings_Boundary", grain: "innings", label: "Best Innings Boundary Percentage",
              qualifier: { unit: "runs", seasonal: { "List A": 30, "T20": 20 }, allTime: null, innings: true },
              note: "Top 25 for the selected filters." },
            { file: "Highest_PercentTotal", grain: "innings", label: "Highest % of Team Total",
              qualifier: { unit: "runs", seasonal: { "List A": 30, "T20": 20 }, allTime: null, innings: true },
              note: "Top 25 for the selected filters. Only innings where the batting team was bowled out or faced its full quota of overs - a short winning run-chase doesn't produce a genuine team total to measure against." },
            { file: "Fastest_50", grain: "innings", label: "Fastest 50", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Fastest_100", grain: "innings", label: "Fastest 100", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Fastest_150", grain: "innings", label: "Fastest 150", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Fastest_200", grain: "innings", label: "Fastest 200", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Debut_Batting", grain: "innings", label: "Best Batting on Debut", qualifier: null,
              note: "Top 25 for the selected filters. A debut is a player's first match in that format; Debut: Div 1 is her first match in a Division 1 competition (cross-division matches and 2020/21 do not count). Players whose first match was in 2005/06 are left out, as the archive starts that season." },
            { file: "Highest_Score_By_Position", grain: "innings", label: "Highest Score by Batting Position", qualifier: null,
              note: "Top 25 for the selected filters. Choose the batting position with the Batting Position filter." },
            { file: "Carried_Bat", grain: "innings", label: "Carrying the Bat", qualifier: null,
              note: "Showing every instance: an opener (No. 1 or 2) not out when her side was bowled out." },
        ],
    },
    bowling: {
        label: "Bowling",
        icon: "bi-dpad",
        types: [
            { file: "Most_Wickets", grain: "career", label: "Most Wickets", sortCol: "Wickets", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Wickets_Milestones", grain: "career", label: "Fastest to Wicket Milestones", sortCol: "Innings", lowerIsBetter: true,
              qualifier: null,
              note: "Showing every player to reach the selected wickets milestone, fewest innings first. Milestones step every 50 wickets, all formats." },
            { file: "Shortest_Wickets_Span", grain: "career", label: "Fastest Wicket Streak", sortCol: "Innings", lowerIsBetter: true,
              qualifier: null,
              note: "Fewest consecutive innings to take 50 wickets, starting anywhere in a career. Showing each player's single best streak." },
            { file: "Best_Bowl_Average", grain: "career", label: "Best Bowling Average", sortCol: "Bowling Average", lowerIsBetter: true,
              qualifier: { unit: "wickets", seasonal: { "List A": 10, "T20": 5 }, allTime: 40 },
              note: "Top 25 for the selected filters." },
            { file: "Best_Career_Bowling_Average", grain: "career", label: "Peak Bowling Average", sortCol: "Bowling Average", lowerIsBetter: true,
              qualifier: null,
              // Inverse of Peak_Batting_Average above - same reason, same
              // fix needed before this can safely turn on. See that entry.
              noThresholdFilter: true,
              note: "Showing each player's single best trough at the selected Minimum Innings floor." },
            { file: "Best_Economy", grain: "career", label: "Best Bowling Economy", sortCol: "Bowling Economy", lowerIsBetter: true,
              qualifier: { unit: "overs bowled", seasonal: { "List A": 30, "T20": 12 }, allTime: 50 },
              note: "Top 25 for the selected filters." },
            { file: "Best_Inns_Economy", grain: "innings", label: "Most Economic Spell",
              qualifier: { unit: "balls bowled", seasonal: { "List A": 30, "T20": 18 }, allTime: null, innings: true },
              note: "Top 25 for the selected filters." },
            { file: "Most_5Wickets", grain: "career", label: "Most 5+ Wickets", sortCol: "5-for's", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_4Wickets", grain: "career", label: "Most 4+ Wickets", sortCol: "4-for's", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Best_Bowl_Performance", grain: "innings", label: "Best Bowling Performance",
              qualifier: { unit: "wickets", seasonal: { "List A": 5, "T20": 4 }, allTime: { "List A": 7, "T20": 5 }, innings: true },
              note: "Showing every qualifying performance." },
            { file: "Debut_Bowling", grain: "innings", label: "Best Bowling on Debut", qualifier: null,
              note: "Top 25 for the selected filters. A debut is a player's first match in that format; Debut: Div 1 is her first match in a Division 1 competition (cross-division matches and 2020/21 do not count). Players whose first match was in 2005/06 are left out, as the archive starts that season." },
            { file: "Hattricks", grain: "innings", label: "Hat-tricks", qualifier: null,
              note: "Showing every hat-trick on record." },
            { file: "Best_Bowl_StrikeRate", grain: "career", label: "Best Bowling Strike-rate", sortCol: "Bowling Strike-rate", lowerIsBetter: true,
              qualifier: { unit: "wickets", seasonal: { "List A": 10, "T20": 5 }, allTime: 40 },
              note: "Top 25 for the selected filters." },
            { file: "Most_NoBalls", grain: "career", label: "Most No-Balls Bowled", sortCol: "No Balls", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_Wides", grain: "career", label: "Most Wides Bowled", sortCol: "Wides", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_Maidens", grain: "career", label: "Most Maidens", sortCol: "Maidens", qualifier: null, note: "Top 25 for the selected filters." },
        ],
    },
    fielding: {
        label: "Fielding",
        icon: "bi-hand-index-thumb-fill",
        types: [
            { file: "Most_D_RunOut", grain: "career", label: "Most Direct Run-Outs", sortCol: "Direct Run Outs", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_A_RunOut", grain: "career", label: "Most Assisted Run-Outs", sortCol: "Assisted Run Outs", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "WK_Dismissals", grain: "career", label: "Wicketkeeping Dismissals", sortCol: "Wicketkeeping Dismissals", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "WK_Stumpings", grain: "career", label: "Wicketkeeping Stumpings", sortCol: "Stumpings", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "WK_Catches", grain: "career", label: "Wicketkeeping Catches", sortCol: "Wicketkeeping Catches", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Field_Catches", grain: "career", label: "Fielder Catches", sortCol: "Catches (Field)", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Inns_Field_Catches", grain: "innings", label: "Most Innings Catches", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Inns_WK_Dismissals", grain: "innings", label: "Most Innings WK Dismissals", qualifier: null, note: "Top 25 for the selected filters." },
        ],
    },
    misc: {
        label: "Other",
        icon: "bi-stars",
        types: [
            { file: "Most_Matches", grain: "career", label: "Most Matches", sortCol: "Matches", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Matches_Captained", grain: "career", label: "Matches Captained", sortCol: "Matches Captained", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_Matches_1Team", grain: "career", label: "Most Matches for a Team", sortCol: "Matches", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_TeamsPlayedFor", grain: "career", label: "Most Teams Played For", sortCol: "Team Count", qualifier: null, note: "Top 25 for the selected filters." },
            // Player-grain: how many Division 1 titles a given player has
            // been part of. Shares a file name with team's Most_Titles
            // below (different folder, different data - a team's title
            // count, not a player's) - not a duplicate, don't merge.
            { file: "Most_Titles", grain: "career", label: "Most Division 1 Titles", sortCol: "Titles", qualifier: null, note: "Top 25 for the selected filters. Division 1 only - Division 2 is promotion-based, not a title." },
        ],
    },
    partnerships: {
        label: "Partnerships",
        icon: "bi-people-fill",
        types: [
            { file: "Highest_Partnership", grain: "innings", label: "Highest Partnership", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_Partnership_Runs", grain: "career", label: "Most Partnership Runs", sortCol: "Runs", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Partnership_By_Wicket", grain: "innings", label: "Highest Partnership by Wicket", qualifier: null, note: "Showing the best partnership for each wicket." },
        ],
    },
    team: {
        label: "Team",
        icon: "bi-shield-fill",
        types: [
            { file: "Most_Wins", grain: "career", label: "Most Wins", sortCol: "Wins", qualifier: null, note: "Showing all teams." },
            { file: "Longest_Winning_Run", grain: "career", label: "Longest Winning Run", sortCol: "Wins", qualifier: null,
              note: "Top 25 for the selected filters. Consecutive wins in date order; no-results and abandoned matches are skipped, a tie or a loss ends the run. Overall counts both formats together." },
            // Team-grain counterpart to misc's Most_Titles above - see
            // that entry's comment.
            { file: "Most_Titles", grain: "career", label: "Most Division 1 Titles", sortCol: "Titles", qualifier: null, note: "Showing every team with at least one Division 1 title. Division 2 is promotion-based, not a title." },
            { file: "Highest_Total", grain: "innings", label: "Highest Total", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Lowest_Total", grain: "innings", label: "Lowest Total", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Highest_Successful_Chase", grain: "innings", label: "Highest Successful Chase", qualifier: null,
              note: "Top 25 for the selected filters. Matches decided by DLS are left out, since the target was not the first innings total." },
            { file: "Lowest_Total_Defended", grain: "innings", label: "Lowest Total Defended", qualifier: null,
              note: "Top 25 for the selected filters. Matches decided by DLS are left out. Shortened matches count, so check the overs." },
            { file: "Highest_Agg_Runs", grain: "innings", label: "Highest Aggregate Runs", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Lowest_Agg_Runs", grain: "innings", label: "Lowest Aggregate Runs", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Win_By_Runs", grain: "innings", label: "Win by Runs", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Win_By_Wickets", grain: "innings", label: "Win by Wickets Remaining", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Win_By_Balls", grain: "innings", label: "Win by Balls Remaining", qualifier: null, note: "Top 25 for the selected filters." },
            { file: "Most_Extras_Team", grain: "career", label: "Most Extras Bowled", sortCol: "Total Extras", qualifier: null, note: "Top 25 for the selected filters." },
        ],
    },
    doubles: {
        label: "All-round",
        icon: "bi-trophy-fill",
        types: [
            // One record, built on the page from the ten D_<runs>_<wickets> files (each holds the matches in its
            // own band, no overlap). The files stay as they are: player pages read them for "All-round matches".
            { file: "All_Round", label: "All-round matches", qualifier: null,
              sources: ["D_50_3", "D_50_4", "D_50_5", "D_100_3", "D_100_4", "D_100_5", "D_150_3", "D_150_4", "D_150_5", "D_200_3"],
              noThresholdFilter: true,
              bands: [{ key: "Runs", label: "Runs", values: [50, 100, 150, 200] },
                      { key: "Wickets_FilterOnly", label: "Wickets", values: [3, 4, 5] }],
              note: "Every match with 50+ runs and 3+ wickets in the same match." },
        ],
    },
};
