/* The two maps on the Home page ("On the map" section).
 *
 * Approved exception (Dec 2026): Leaflet (self-hosted in vendor/leaflet/)
 * with OpenStreetMap tiles. Nothing loads until a map is about to scroll
 * into view (work map) or its tab is opened (travel map), so a visitor who
 * never reaches the section sends no request to OpenStreetMap.
 *
 * Both maps read their places from the lists in index.html (data-lat and
 * data-lng on each li), so the lists work without JavaScript, and the work
 * map keeps its drawn SVG (tools/workmap/) as the fallback. All text is
 * copied with textContent, never innerHTML.
 */
(() => {
  const base = new URL("vendor/leaflet/", document.currentScript.src).href;
  let leaflet = null;

  function addStylesheet(href) {
    return new Promise((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.onload = link.onerror = resolve;
      document.head.append(link);
    });
  }

  function addScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }

  function loadLeaflet() {
    if (!leaflet) {
      leaflet = Promise.all([addStylesheet(base + "leaflet.css"), addScript(base + "leaflet.js")])
        .then(() => window.L);
    }
    return leaflet;
  }

  // A Leaflet map on `el` with OpenStreetMap tiles and the required credit.
  function makeMap(L, el, view) {
    el.classList.add("map-live");
    const map = L.map(el, {
      worldCopyJump: true,
      zoomSnap: 0.5,              // lets the starting view fit the places snugly
      minZoom: 2,
      maxZoom: 17,
      scrollWheelZoom: false,     // so the page still scrolls past the map
      attributionControl: false,
    }).setView(view.center, view.zoom);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      referrerPolicy: "strict-origin-when-cross-origin",
    }).addTo(map);
    // Static attribution text (required by the OpenStreetMap tile policy).
    L.control.attribution({ prefix: false })
      .addAttribution('© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors')
      .addTo(map);
    // Wheel zoom only after the visitor chooses the map.
    map.on("click focus", () => map.scrollWheelZoom.enable());
    el.addEventListener("mouseleave", () => map.scrollWheelZoom.disable());
    return map;
  }

  // A round pin; the inner dot is what grows when highlighted.
  function pin(L, kind) {
    const dot = document.createElement("span");
    dot.className = "mapdot__dot";
    return L.divIcon({
      className: "mapdot" + (kind ? " mapdot--" + kind : ""),
      html: dot,
      iconSize: kind === "now" ? [28, 28] : [22, 22],
      iconAnchor: kind === "now" ? [14, 14] : [11, 11],
      popupAnchor: [0, -10],
      tooltipAnchor: [0, -12],
    });
  }

  // Home: a small house. As a badge it sits to the left of the pin at the
  // same place, joined to it by a short dashed line (part of the icon, so
  // the gap is the same at every zoom).
  function homeIcon(L, badge) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("width", "24");
    rect.setAttribute("height", "24");
    rect.setAttribute("rx", "6");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M5.5 11.6 12 6.2l6.5 5.4V18a.8.8 0 0 1-.8.8h-3.5v-4.6h-4.4v4.6H6.3a.8.8 0 0 1-.8-.8z");
    svg.append(rect, path);
    if (!badge) {
      return L.divIcon({ className: "maphome", html: svg, iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -12] });
    }
    const wrap = document.createElement("span");
    wrap.className = "maphome__badge";
    const line = document.createElement("span");
    line.className = "maphome__line";
    wrap.append(svg, line);
    return L.divIcon({
      className: "maphome maphome--badge",
      html: wrap,
      iconSize: [66, 24],
      iconAnchor: [66, 12],          // right end of the line at the pin
      tooltipAnchor: [-54, -12],     // tooltip over the house
    });
  }

  function text(tag, className, value) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = value;
    return node;
  }

  function placesFrom(selector) {
    return [...document.querySelectorAll(selector)]
      .map((li) => ({ li, lat: Number(li.dataset.lat), lng: Number(li.dataset.lng) }))
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  }

  function fit(L, map, markers, maxZoom) {
    if (markers.length > 1) map.fitBounds(L.featureGroup(markers).getBounds().pad(0.08), { maxZoom });
    else if (markers.length === 1) map.setView(markers[0].getLatLng(), 4);
  }

  // One curved, coloured leg from a to b with direction arrows. The curve is
  // a quadratic Bezier worked out in projected (pixel) space, so its shape
  // and the arrow angles hold at every zoom level.
  function drawLeg(L, map, a, b, job, bend = 0.18) {
    const Z = 6;
    const p = map.project(a, Z);
    const q = map.project(b, Z);
    const c = L.point((p.x + q.x) / 2 + (q.y - p.y) * bend, (p.y + q.y) / 2 - (q.x - p.x) * bend);
    const point = (t) => L.point(
      (1 - t) * (1 - t) * p.x + 2 * (1 - t) * t * c.x + t * t * q.x,
      (1 - t) * (1 - t) * p.y + 2 * (1 - t) * t * c.y + t * t * q.y);
    const pts = [];
    for (let i = 0; i <= 32; i++) pts.push(map.unproject(point(i / 32), Z));
    L.polyline(pts, { className: "map-route map-route--" + job, interactive: false }).addTo(map);

    const km = map.distance(a, b) / 1000;
    const stops = km < 700 ? [0.5] : km < 2000 ? [0.35, 0.68] : [0.25, 0.5, 0.75];
    for (const t of stops) {
      const dx = 2 * (1 - t) * (c.x - p.x) + 2 * t * (q.x - c.x);
      const dy = 2 * (1 - t) * (c.y - p.y) + 2 * t * (q.y - c.y);
      const head = document.createElement("span");
      head.className = "maparrow__head";
      head.style.setProperty("--angle", (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1) + "deg");
      L.marker(map.unproject(point(t), Z), {
        icon: L.divIcon({ className: "maparrow maparrow--" + job, html: head, iconSize: [12, 12], iconAnchor: [6, 6] }),
        interactive: false,
        keyboard: false,
        zIndexOffset: -1000,
      }).addTo(map);
    }
  }

  // ---- Where I've worked ------------------------------------------------
  async function buildWorkMap(box) {
    const L = await loadLeaflet();
    const el = document.createElement("div");
    el.className = "workmap__live";
    box.prepend(el);
    box.classList.add("is-live");          // hides the drawn SVG fallback
    const map = makeMap(L, el, { center: [55, -100], zoom: 3 });

    const places = placesFrom(".workmap__place");
    const markers = places.map((p) => {
      const where = p.li.querySelector(".workmap__where")?.textContent.trim() ?? "";
      const pop = document.createElement("div");
      pop.append(text("p", "map-pop__name", where));
      for (const a of p.li.querySelectorAll(".workmap__role")) {
        const link = document.createElement("a");
        link.className = "map-pop__link map-pop__link--" + a.dataset.job;
        link.href = a.getAttribute("href");
        link.textContent = a.firstChild.textContent.trim();
        const org = a.querySelector(".workmap__org");
        pop.append(link);
        if (org) pop.append(text("p", "map-pop__note", org.textContent.trim()));
      }
      const m = L.marker([p.lat, p.lng], { icon: pin(L, "now" in p.li.dataset ? "now" : "home" in p.li.dataset ? "home" : ""), title: where })
        .bindTooltip(where, { direction: "top" })
        .bindPopup(pop)
        .addTo(map);
      // Pin colour: the job's colour, or split in two for a place with two jobs.
      const jobs = [...p.li.querySelectorAll(".workmap__role")].map((a) => a.dataset.job);
      const dot = m.getElement();
      if (dot && jobs[0]) {
        dot.style.setProperty("--c1", `var(--job-${jobs[0]})`);
        if (jobs[1]) dot.style.setProperty("--c2", `var(--job-${jobs[1]})`);
      }

      // List and pin light each other up.
      const on = () => { m.getElement()?.classList.add("is-on"); p.li.classList.add("is-on"); m.openTooltip(); };
      const off = () => { m.getElement()?.classList.remove("is-on"); p.li.classList.remove("is-on"); m.closeTooltip(); };
      p.li.addEventListener("mouseenter", on);
      p.li.addEventListener("mouseleave", off);
      p.li.addEventListener("focusin", on);
      p.li.addEventListener("focusout", off);
      m.on("mouseover", on);
      m.on("mouseout", off);
      return m;
    });

    // The route: one leg per move between jobs, in date order (data-route on
    // the map box lists the jobs). Each leg takes the colour of the job it
    // leads to, bows slightly to its left so there-and-back legs stay apart,
    // and carries small arrows pointing the way.
    const at = {};
    for (const p of places) {
      for (const a of p.li.querySelectorAll(".workmap__role")) at[a.dataset.job] = L.latLng(p.lat, p.lng);
    }
    // Each stop is "job" or "job:bend": the bend of the leg arriving there
    // (default 0.18 bows left of the direction of travel; negative bows right).
    const route = (box.dataset.route || "").split(/\s+/)
      .map((t) => { const [job, bend] = t.split(":"); return { job, bend: bend === undefined ? undefined : Number(bend) }; })
      .filter((r) => at[r.job]);
    for (let i = 1; i < route.length; i++) {
      drawLeg(L, map, at[route[i - 1].job], at[route[i].job], route[i].job, route[i].bend);
    }
    // Home badge beside the place marked data-home in the list
    for (const p of places.filter((x) => "home" in x.li.dataset)) {
      L.marker([p.lat, p.lng], { icon: homeIcon(L, true), title: "Home", interactive: true, keyboard: false })
        .bindTooltip("Home", { direction: "top" })
        .addTo(map);
    }
    fit(L, map, markers, 5);
  }

  // ---- Where I've been --------------------------------------------------
  async function buildTravelMap(el) {
    const L = await loadLeaflet();
    el.textContent = "";
    const map = makeMap(L, el, { center: [35, -40], zoom: 2 });
    const places = placesFrom(".travel__place");
    const markers = places.map((p) => {
      const name = p.li.querySelector(".travel__name")?.textContent.trim() ?? "";
      const note = p.li.querySelector(".travel__note")?.textContent.trim() ?? "";
      const pop = document.createElement("div");
      pop.append(text("p", "map-pop__name", name));
      if (note) pop.append(text("p", "map-pop__note", note));
      p.marker = L.marker([p.lat, p.lng], { icon: "home" in p.li.dataset ? homeIcon(L, false) : pin(L, ""), title: name }).bindPopup(pop).addTo(map);
      return p.marker;
    });
    fit(L, map, markers, 5);
    return { map, places };
  }

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }

  ready(() => {
    // Work map: build when it is about to scroll into view.
    const workBox = document.getElementById("work-map");
    if (workBox && "IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          buildWorkMap(workBox).catch(() => {});   // the SVG stays if it fails
        }
      }, { rootMargin: "300px" });
      io.observe(workBox);
    }

    // Travel map: build when its tab is opened.
    const tab = document.getElementById("maptab-travel");
    const travelEl = document.getElementById("travel-map");
    if (!tab || !travelEl) return;
    let travel = null;
    const startTravel = () => {
      if (!travel) travel = buildTravelMap(travelEl).catch(() => {
        const status = travelEl.querySelector(".travel__status");
        if (status) status.textContent = "The map couldn't load. The places are listed here.";
        return null;
      });
      return travel;
    };
    for (const li of document.querySelectorAll(".travel__place")) {
      li.querySelector(".travel__go")?.addEventListener("click", async () => {
        const t = await startTravel();
        const p = t?.places.find((x) => x.li === li);
        if (!p) return;
        t.map.flyTo(p.marker.getLatLng(), Math.max(t.map.getZoom(), 8));
        p.marker.openPopup();
      });
    }
    tab.addEventListener("change", () => { if (tab.checked) startTravel(); });
    if (tab.checked) startTravel();
  });
})();
