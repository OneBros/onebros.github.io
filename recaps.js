(() => {
  "use strict";
  const { $, escapeHtml: esc, safeUrl, loadJson, loadCatalog, runnerPageUrl,
    initChrome, initGamesMenu, loadErrorHtml, avatarHtml, bindAvatarFallback,
    cardBackgroundStyle, runnerCard, withStaffIdentity, staffForRunner, PATHS } = window.OneBros;
  let catalog;
  let staff = [];
  let avatars = {};
  const year = $("#recap-year");
  const period = $("#period");
  const content = $("#recap");
  let match = () => null;
  const games = new Map();
  const aliases = {
    "demon’s souls": "des", "demon's souls": "des", dsr: "ds1",
    "dark souls remastered": "ds1", "dark souls 2": "ds2", "dark souls 3": "ds3",
    sekiro: "sekiro",
  };

  function rich(parts) {
    return parts.map(({ text, url }) => safeUrl(url)
      ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`
      : esc(text)).join("");
  }

  function paragraphs(items, shoutouts = false) {
    return items.map(parts => {
      const body = rich(parts);
      return `<p class="section-lead">${shoutouts
        ? body.replace(/^(Run checkers|Moderators|Developers|Nitro Boosters):/, "<strong>$1:</strong>")
        : body}</p>`;
    }).join("");
  }

  function gameFor(entry) {
    const game = entry.Game.toLowerCase();
    return games.get(aliases[game] || game);
  }

  function submission(row) {
    const runner = match(row, period.value);
    const achievement = recapAchievement(runner, row, gameFor(row)?.id);
    if (!achievement) return card(row);
    const identity = withStaffIdentity(runner, staffForRunner(staff, runner));
    return runnerCard(catalog, identity, [achievement], { background: true });
  }

  function card(entry, label = "Watch Run") {
    const runner = match(entry, period.value);
    const key = entry.Player.toLowerCase().replace(/\s+/g, "");
    const avatar = entry.proofs.flat().some(p => p.url) && avatars[period.value]?.[key];
    const identity = runner ? withStaffIdentity(runner, staffForRunner(staff, runner))
      : { name: entry.Player, avatar };
    const url = runner && runnerPageUrl(runner.id);
    const display = runner?.id === "yashaou" && key === "yashou" ? entry.Player : identity.name;
    const name = url ? `<a href="${esc(url)}">${esc(display)}</a>` : esc(display);
    const game = gameFor(entry);
    const bg = cardBackgroundStyle(game);
    const gameUrl = game && catalog.gamePageUrl(game.id);
    const title = esc(game?.title || entry.Game);
    const heading = gameUrl ? `<a href="${esc(gameUrl)}">${title}</a>` : title;
    const proofs = proofBlocks(entry.proofs, heading, label);
    return `<article class="runner-card${bg ? " has-bg" : ""}"${bg}>
      <header class="runner-head">
        ${avatarHtml(identity, url)}
        <h3 class="runner-name">${name}</h3>
      </header>
      <div class="runner-entries">${proofs}</div>
    </article>`;
  }

  // Keep the author's notes with the adjacent video, even across paragraphs.
  function proofBlocks(paragraphs, heading, label) {
    const videos = [];
    let prefix = "";
    for (const parts of paragraphs) {
      for (const { text, url, videoTitle } of parts) {
        if (safeUrl(url)) {
          videos.push({ prefix, text, url, videoTitle, notes: "" });
          prefix = "";
        } else if (text.trim()) {
          if (videos.length) videos[videos.length - 1].notes += " " + text;
          else prefix += text;
        }
      }
    }
    return videos.map(({ prefix, text, url, videoTitle, notes }, i) => {
      const fallback = videos.length > 1 ? `${label} ${i + 1}` : label;
      const caption = /^https?:\/\//i.test(text.trim()) ? videoTitle || fallback : text;
      const title = esc(caption).replaceAll("/", "/<wbr>");
      const game = !i && heading ? `<p class="runner-entry-head"><span class="runner-entry-game">${heading}</span></p>` : "";
      return `<div class="runner-entry recap-proof">
        ${game}<ul class="challenge-list"><li>${esc(prefix)}<a class="challenge-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${title}</a>${esc(notes)}</li></ul>
      </div>`;
    }).join("") || `<div class="runner-entry recap-proof">${heading} ${esc(prefix)}</div>`;
  }

  // Guides are paragraphs in the source, with an author prefix before the link.
  function guide(parts) {
    const author = parts[0]?.url ? null : parts[0]?.text.match(/^([^:]+):\s*$/);
    return card({ Player: author ? author[1] : "Guide", Game: "",
      proofs: [author ? parts.slice(1) : parts] }, "Watch Guide");
  }

  function statistics({ games, roles, date }, image) {
    const sum = values => values.reduce((a, b) => a + b, 0);
    function table(label, columns, rows) {
      const totals = columns.map((_, i) => sum(rows.map(row => row[i + 1])));
      const cells = values => values.map(n => `<td>${n}</td>`).join("");
      return `<div class="recap-table" tabindex="0" role="region" aria-label="${esc(label)}">
        <table><caption>${esc(label)}</caption>
        <thead><tr><th scope="col">Game</th>${columns.map(c => `<th scope="col">${esc(c)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map(([name, ...values]) =>
          `<tr><th scope="row">${esc(name)}</th>${cells(values)}</tr>`).join("")}</tbody>
        <tfoot><tr><th scope="row">Grand Total</th>${cells(totals)}</tr></tfoot></table></div>`;
    }
    const summary = games.map(([name, ...counts]) =>
      [name, sum(counts.slice(0, 5)), sum(counts.slice(5)), sum(counts)]);
    return `${table("Verified runs as of " + date, ["Boss Fights", "Full Hitless Runs", "Total"], summary)}
      <details class="recap-breakdown"><summary>View counts by role</summary>
        ${table("Boss fights", roles.slice(0, 5), games.map(row => row.slice(0, 6)))}
        ${table("Full hitless runs", roles.slice(5), games.map(([name, ...counts]) => [name, ...counts.slice(5)]))}
      </details>
      <a class="recap-original" href="${esc(image)}" target="_blank" rel="noopener">
        View Waves’ original table at full size ↗
        <img src="${esc(image)}" alt="Original verified run counts as of ${esc(date)}" loading="lazy">
      </a>`;
  }

  function section(s, i, title) {
    const guides = s.title === "Guides";
    const grid = guides || s.entries;
    const label = s.title.startsWith("Hitless Runs & Speed Runs") ? "Watch Run" : "Watch Kill";
    const cards = guides ? s.paragraphs.map(guide) : (s.entries || []).map(
      s.title === "Run Submissions" ? submission : row => card(row, label)
    );
    return `<section class="container${grid ? "" : " recap-story"}" id="section-${i}">
      <h3 class="section-title">${esc(s.title)}</h3>
      ${guides ? "" : paragraphs(s.paragraphs, s.title === "Community Shoutouts")}
      ${grid ? `<div class="runners-grid">${cards.join("")}</div>` : ""}
      ${s.statistics ? statistics(s.statistics, s.images[0]) :
        (s.images || []).map(src => `<img src="${esc(src)}" alt="Quiz excerpt from ${esc(title)}">`).join("")}
    </section>`;
  }

  const toolbar = $(".recap-toolbar");
  let targets = [];
  let setActive;
  let active;
  function followScroll() {
    const top = toolbar.getBoundingClientRect().bottom + 24;
    const id = targets.find(el => {
      const rect = el.getBoundingClientRect();
      return rect.top <= top && rect.bottom > top;
    })?.id;
    if (active !== id) {
      active = id;
      setActive(id);
    }
  }

  function render(issue) {
    content.innerHTML = `
      <div class="container recap-story">
        <h2 class="section-title">${esc(issue.title)}</h2>
        ${paragraphs(issue.intro)}
        ${issue.annual ? `<a class="recap-related" href="?period=${esc(issue.annual)}">Read the End of Year Recap →</a>` : ""}
      </div>
      ${issue.sections.map((s, i) => section(s, i, issue.title)).join("")}`;
    targets = [...content.querySelectorAll("section")].filter(el =>
      issue.period.length === 4 || el.querySelector(".runners-grid"));
    setActive = window.OneBros.sectionNavLinks(targets.map(el => ({
      id: el.id, nav: el.querySelector(".section-title").textContent
    })));
    active = null;
    $("#section-nav-list").scrollLeft = 0;
    updateOffset();
  }

  function updateOffset() {
    document.documentElement.style.setProperty("--recap-bar", toolbar.offsetHeight + "px");
    if (setActive) followScroll();
  }

  async function showIssue(initial = false) {
    const id = period.value;
    toolbar.setAttribute("aria-busy", "true");
    $("#section-nav").hidden = false;
    const address = new URL(location.href);
    address.searchParams.set("period", id);
    if (!initial) address.hash = "";
    history.replaceState(null, "", address);
    content.innerHTML = '<p class="loading">Loading recap…</p>';
    try {
      const issue = await loadJson(`data/recaps/${id}.json`);
      if (period.value !== id) return;
      render(issue);
      if (initial && address.hash) document.getElementById(address.hash.slice(1))?.scrollIntoView();
      if (!initial) content.scrollIntoView({ behavior: "instant" });
    } catch (error) {
      console.error(error);
      if (period.value === id) {
        targets = [];
        $("#section-nav").hidden = true;
        content.innerHTML = loadErrorHtml();
      }
    } finally {
      if (period.value === id) {
        toolbar.removeAttribute("aria-busy");
        updateOffset();
      }
    }
  }

  async function init() {
    initChrome();
    $("#recap-author").href = runnerPageUrl("waves");
    bindAvatarFallback(content);
    try {
      catalog = await loadCatalog();
      const waves = catalog.runners.find(r => r.id === "waves");
      if (waves) {
        const author = $("#recap-author");
        author.innerHTML = avatarHtml(waves) + "By " + esc(waves.name);
        bindAvatarFallback(author);
      }
      staff = (await loadJson(PATHS.staff).catch(() => null))?.staff || [];
      initGamesMenu(catalog);
      match = recapMatcher(catalog.runners);
      for (const game of catalog.games) {
        games.set(game.id, game);
        games.set(game.title.toLowerCase(), game);
      }
    } catch (error) {
      console.error(error);
    }
    avatars = await loadJson("data/recaps/avatars.json").catch(() => ({}));
    const ids = await loadJson("data/recaps/index.json");
    if (!ids.length) throw new Error("Empty recap archive");
    for (const y of new Set(ids.map(id => id.slice(0, 4)))) year.add(new Option(y, y));
    const requested = new URL(location.href).searchParams.get("period");
    if (ids.includes(requested)) year.value = requested.slice(0, 4);
    function selectYear(initial = false) {
      period.replaceChildren();
      for (const id of ids.filter(id => id.startsWith(year.value))) {
        const month = id.slice(5);
        const label = month ? new Date(2000, Number(month) - 1, 1)
          .toLocaleString("en", { month: "long" }) : "End of Year Recap";
        period.add(new Option(label, id));
      }
      if (initial && ids.includes(requested)) period.value = requested;
      showIssue(initial);
    }
    year.onchange = () => selectYear();
    period.onchange = () => showIssue();
    new ResizeObserver(updateOffset).observe(toolbar);
    window.addEventListener("scroll", followScroll, { passive: true });
    selectYear(true);
  }

  init().catch(error => {
    console.error(error);
    toolbar.hidden = true;
    toolbar.removeAttribute("aria-busy");
    updateOffset();
    content.innerHTML = loadErrorHtml();
  });
})();
